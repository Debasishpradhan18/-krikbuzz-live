import { prisma, withDbRetry } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { chatRateLimiter } from '../../middleware/rateLimit.js';
import { moderateChatMessage } from '../ai/moderationService.js';

const chatCache = new Map<string, { data: FormattedChatMessage[]; expiresAt: number }>();
const chatInFlight = new Map<string, Promise<FormattedChatMessage[]>>();

export interface FormattedChatMessage {
  id: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export async function postChatMessage(params: {
  userId: string;
  matchId: string;
  text: string;
}): Promise<FormattedChatMessage> {
  const match = await prisma.match.findUnique({
    where: { id: params.matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${params.matchId}' not found`);
  }

  // Enforce rolling 10s rate limit before invoking LLM moderation
  chatRateLimiter.consume(params.userId);

  const moderation = await moderateChatMessage(params.text);
  if (!moderation.allowed) {
    throw new AppError(
      422,
      moderation.reason || 'Message rejected by chat moderation policy',
      'MODERATION_REJECTED',
      { category: moderation.category },
    );
  }

  const saved = await prisma.chatMessage.create({
    data: {
      userId: params.userId,
      matchId: params.matchId,
      text: params.text,
      moderationStatus: 'APPROVED',
    },
    include: {
      user: {
        select: {
          name: true,
        },
      },
    },
  });

  const formatted = {
    id: saved.id,
    userId: saved.userId,
    userName: saved.user.name,
    text: saved.text,
    createdAt: saved.createdAt.toISOString(),
  };
  chatCache.clear();
  return formatted;
}

export async function getRecentChatMessages(
  matchId: string,
  limit = 50,
): Promise<FormattedChatMessage[]> {
  const canCache = env.NODE_ENV !== 'test';
  const cacheKey = `${matchId}:${limit}`;
  if (canCache) {
    const c = chatCache.get(cacheKey);
    if (c && c.expiresAt > Date.now()) return c.data;
    const f = chatInFlight.get(cacheKey);
    if (f) return f;
  }

  const run = async (): Promise<FormattedChatMessage[]> => {
    const match = await withDbRetry(
      () => prisma.match.findUnique({ where: { id: matchId }, select: { id: true } }),
      { label: 'chatMatchLookup' },
    );

    if (!match) {
      throw new AppError(404, `Match '${matchId}' not found`);
    }

    const safeLimit = Math.max(1, Math.min(100, limit));
    const rows = await withDbRetry(
      () =>
        prisma.chatMessage.findMany({
          where: {
            matchId,
            moderationStatus: 'APPROVED',
          },
          orderBy: { createdAt: 'desc' },
          take: safeLimit,
          include: {
            user: {
              select: {
                name: true,
              },
            },
          },
        }),
      { label: 'chatHistoryRows' },
    );

    const res = rows.reverse().map((row) => ({
      id: row.id,
      userId: row.userId,
      userName: row.user.name,
      text: row.text,
      createdAt: row.createdAt.toISOString(),
    }));
    if (canCache) {
      chatCache.set(cacheKey, { data: res, expiresAt: Date.now() + 8_000 });
    }
    return res;
  };

  if (!canCache) return run();
  const p = run().finally(() => {
    if (chatInFlight.get(cacheKey) === p) chatInFlight.delete(cacheKey);
  });
  chatInFlight.set(cacheKey, p);
  return p;
}
