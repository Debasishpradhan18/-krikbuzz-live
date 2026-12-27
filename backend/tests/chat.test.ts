import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  matches: new Map<string, any>([['demo', { id: 'demo', teamA: 'India', teamB: 'Australia' }]]),
  users: new Map<string, any>([
    ['u1', { id: 'u1', name: 'Virat Fan', email: 'fan1@example.com', role: 'fan' }],
    ['u2', { id: 'u2', name: 'Rohit Fan', email: 'fan2@example.com', role: 'fan' }],
  ]),
  messages: [] as any[],
  broadcasts: [] as any[],
  idSeq: 1,
}));

vi.mock('../src/config/db.js', () => ({
  withDbRetry: async <T>(op: () => Promise<T>) => op(),
  probeDbHealth: async () => ({
    status: 'connected' as const,
    latencyMs: 1,
    retryCount: 0,
    totalFailures: 0,
    lastHealthyAt: null,
    lastErrorAt: null,
  }),
  prisma: {
    match: {
      findUnique: vi.fn(async ({ where }: any) => state.matches.get(where.id) ?? null),
    },
    chatMessage: {
      create: vi.fn(async ({ data }: any) => {
        const msg = {
          id: `chat_${state.idSeq++}`,
          ...data,
          createdAt: new Date(),
          user: state.users.get(data.userId) ?? { name: 'Fan' },
        };
        state.messages.push(msg);
        return msg;
      }),
      findMany: vi.fn(async ({ where, take }: any) =>
        state.messages
          .filter((m) => m.matchId === where.matchId && m.moderationStatus === 'APPROVED')
          .slice(-take)
          .reverse(),
      ),
    },
  },
}));

const mockGenerateJson = vi.hoisted(() => vi.fn());
const mockIsAiConfigured = vi.hoisted(() => vi.fn(() => true));

vi.mock('../src/services/ai/geminiClient.js', () => ({
  isAiConfigured: mockIsAiConfigured,
  generateGeminiJson: mockGenerateJson,
  generateGeminiText: vi.fn(),
}));

import { createApp } from '../src/app.js';
import { chatRateLimiter } from '../src/middleware/rateLimit.js';
import { signAuthToken } from '../src/services/auth/authService.js';
import { wsHub } from '../src/websocket/wsHub.js';

describe('M5 — Fan Chat, Rate Limiting & AI Moderation', () => {
  let fanToken: string;
  let fan2Token: string;

  beforeEach(() => {
    state.messages = [];
    state.broadcasts = [];
    state.idSeq = 1;
    chatRateLimiter.reset();
    mockIsAiConfigured.mockReturnValue(true);
    mockGenerateJson.mockReset();

    vi.spyOn(wsHub, 'broadcastToMatch').mockImplementation((matchId, event) => {
      state.broadcasts.push({ matchId, event });
    });

    fanToken = signAuthToken(state.users.get('u1'));
    fan2Token = signAuthToken(state.users.get('u2'));
  });

  it('rejects unauthenticated messages with 401 and empty/script-only messages with 400', async () => {
    const app = createApp();

    const unauth = await request(app).post('/api/matches/demo/chat').send({ text: 'Go India!' });
    expect(unauth.status).toBe(401);

    const empty = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: '   ' });
    expect(empty.status).toBe(400);

    const scriptOnly = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: '<script>alert("xss")</script>' });
    expect(scriptOnly.status).toBe(400);
  });

  it('accepts safe messages, strips HTML, stores in DB, and broadcasts over WebSocket', async () => {
    const app = createApp();
    mockGenerateJson.mockResolvedValueOnce({
      allowed: true,
      reason: 'Clean cricket commentary banter',
      category: 'safe',
    });

    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: '<b>Great</b> batting today!' });

    expect(res.status).toBe(201);
    expect(res.body.message.text).toBe('Great batting today!');
    expect(res.body.message.userName).toBe('Virat Fan');
    expect(state.messages).toHaveLength(1);
    expect(state.broadcasts).toHaveLength(1);
    expect(state.broadcasts[0].event.type).toBe('chat');
  });

  it('rejects abusive messages with HTTP 422 without storing or broadcasting', async () => {
    const app = createApp();
    mockGenerateJson.mockResolvedValueOnce({
      allowed: false,
      reason: 'Abusive language and harassment detected',
      category: 'abuse',
    });

    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'You are terrible and deserve harm' });

    expect(res.status).toBe(422);
    expect(state.messages).toHaveLength(0);
    expect(state.broadcasts).toHaveLength(0);
  });

  it('enforces rolling 10s rate limit of 5 attempts and returns 429 on 6th', async () => {
    const app = createApp();
    mockGenerateJson.mockResolvedValue({
      allowed: true,
      reason: 'Safe',
      category: 'safe',
    });

    for (let i = 1; i <= 5; i++) {
      const ok = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Message ${i}` });
      expect(ok.status).toBe(201);
    }

    const sixth = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Message 6' });
    expect(sixth.status).toBe(429);

    // Different user has independent limit
    const otherUser = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ text: 'Hello from fan 2' });
    expect(otherUser.status).toBe(201);
  });

  it('fails closed with HTTP 503 when AI moderation is unavailable', async () => {
    const app = createApp();
    mockIsAiConfigured.mockReturnValue(false);

    const res = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'Great match!' });

    expect(res.status).toBe(503);
    expect(state.messages).toHaveLength(0);
    expect(state.broadcasts).toHaveLength(0);
  });
});
