import { prisma, withDbRetry } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';

const lbCache = new Map<string, { data: LeaderboardEntry[]; expiresAt: number }>();
const lbInFlight = new Map<string, Promise<LeaderboardEntry[]>>();

export function invalidateLeaderboardCache(): void {
  lbCache.clear();
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  totalPredictions: number;
  correctPredictions: number;
  accuracy: number;
}

const TEST_ACCOUNT_EXACT_NAMES = new Set([
  'smoke fan',
  'e2e fan',
  'timing fan',
  'ratelimit fan',
  'live auditor',
]);

export function isAutomatedTestAccount(name: string, email?: string | null): boolean {
  const lowerName = (name || '').trim().toLowerCase();
  if (TEST_ACCOUNT_EXACT_NAMES.has(lowerName)) return true;

  const lowerEmail = (email || '').trim().toLowerCase();
  if (lowerEmail.endsWith('@example.com')) {
    const local = lowerEmail.split('@')[0] ?? '';
    if (/^(smoke|e2e|rl_fan|ratelimit|live_a|t_\d+)/i.test(local)) {
      return true;
    }
  }
  return false;
}

function aggregateLeaderboardRows(
  settledRows: Array<{
    userId: string;
    points: number;
    bucket: string;
    actualBucket: string | null;
    user: { name: string; email?: string | null };
  }>,
  limit: number = 50,
): LeaderboardEntry[] {
  const byUser = new Map<
    string,
    {
      userId: string;
      name: string;
      totalPoints: number;
      totalPredictions: number;
      correctPredictions: number;
    }
  >();

  for (const row of settledRows) {
    if (isAutomatedTestAccount(row.user.name, row.user.email)) {
      continue;
    }
    let agg = byUser.get(row.userId);
    if (!agg) {
      agg = {
        userId: row.userId,
        name: row.user.name,
        totalPoints: 0,
        totalPredictions: 0,
        correctPredictions: 0,
      };
      byUser.set(row.userId, agg);
    }

    agg.totalPoints += row.points;
    agg.totalPredictions += 1;
    if (row.actualBucket && row.bucket === row.actualBucket) {
      agg.correctPredictions += 1;
    }
  }

  return Array.from(byUser.values())
    .sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.correctPredictions !== a.correctPredictions) {
        return b.correctPredictions - a.correctPredictions;
      }
      if (a.totalPredictions !== b.totalPredictions) {
        return a.totalPredictions - b.totalPredictions;
      }
      return a.name.localeCompare(b.name);
    })
    .slice(0, limit)
    .map((entry, idx) => ({
      rank: idx + 1,
      userId: entry.userId,
      name: entry.name,
      totalPoints: entry.totalPoints,
      totalPredictions: entry.totalPredictions,
      correctPredictions: entry.correctPredictions,
      accuracy:
        entry.totalPredictions > 0
          ? Number(((entry.correctPredictions / entry.totalPredictions) * 100).toFixed(1))
          : 0,
    }));
}

export async function getMatchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const canCache = env.NODE_ENV !== 'test';
  const cacheKey = `match:${matchId}`;
  if (canCache) {
    const c = lbCache.get(cacheKey);
    if (c && c.expiresAt > Date.now()) return c.data;
    const f = lbInFlight.get(cacheKey);
    if (f) return f;
  }

  const run = async (): Promise<LeaderboardEntry[]> => {
    const match = await withDbRetry(
      () => prisma.match.findUnique({ where: { id: matchId }, select: { id: true } }),
      { label: 'lbMatchLookup' },
    );
    if (!match) {
      throw new AppError(404, `Match '${matchId}' not found`);
    }

    const settledRows = await withDbRetry(
      () =>
        prisma.prediction.findMany({
          where: {
            matchId,
            status: 'SETTLED',
          },
          select: {
            userId: true,
            points: true,
            bucket: true,
            actualBucket: true,
            user: {
              select: {
                name: true,
                email: true,
              },
            },
          },
        }),
      { label: 'lbMatchRows' },
    );

    const result = aggregateLeaderboardRows(settledRows, 50);
    if (canCache) {
      lbCache.set(cacheKey, { data: result, expiresAt: Date.now() + 10_000 });
    }
    return result;
  };

  if (!canCache) return run();
  const p = run().finally(() => {
    if (lbInFlight.get(cacheKey) === p) lbInFlight.delete(cacheKey);
  });
  lbInFlight.set(cacheKey, p);
  return p;
}

export async function getGlobalLeaderboard(
  limit = 50,
  scope: 'all' | 'real' | 'demo' = 'all',
): Promise<LeaderboardEntry[]> {
  const canCache = env.NODE_ENV !== 'test';
  const cacheKey = `global:${scope}:${limit}`;
  if (canCache) {
    const c = lbCache.get(cacheKey);
    if (c && c.expiresAt > Date.now()) return c.data;
    const f = lbInFlight.get(cacheKey);
    if (f) return f;
  }

  const run = async (): Promise<LeaderboardEntry[]> => {
    const settledRows = await withDbRetry(
      () =>
        prisma.prediction.findMany({
          where: {
            status: 'SETTLED',
            ...(scope === 'real'
              ? { match: { source: 'LIVE_API' } }
              : scope === 'demo'
                ? { match: { source: 'DEMO' } }
                : {}),
          },
          select: {
            userId: true,
            points: true,
            bucket: true,
            actualBucket: true,
            user: { select: { name: true, email: true } },
          },
        }),
      { label: 'lbGlobalRows' },
    );

    const result = aggregateLeaderboardRows(settledRows, limit);
    if (canCache) {
      lbCache.set(cacheKey, { data: result, expiresAt: Date.now() + 10_000 });
    }
    return result;
  };

  if (!canCache) return run();
  const p = run().finally(() => {
    if (lbInFlight.get(cacheKey) === p) lbInFlight.delete(cacheKey);
  });
  lbInFlight.set(cacheKey, p);
  return p;
}
