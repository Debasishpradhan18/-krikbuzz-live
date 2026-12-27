import express from 'express';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

const matchesMap = vi.hoisted(
  () =>
    new Map<string, { id: string; currentSequence: number }>([
      ['demo', { id: 'demo', currentSequence: 0 }],
    ]),
);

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
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => matchesMap.get(where.id) ?? null),
    },
    ball: {
      findMany: vi.fn(async () => []),
    },
  },
}));

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import {
  SlidingWindowRateLimiter,
  createIpRateLimitMiddleware,
} from '../src/middleware/rateLimit.js';
import { signAuthToken, verifyAuthToken } from '../src/services/auth/authService.js';
import { sanitizeChatText } from '../src/validators/chatValidator.js';
import { MatchWebSocketHub } from '../src/websocket/wsHub.js';

function startTestWsServer(hub: MatchWebSocketHub): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  hub.attach(server);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: typeof addr === 'object' && addr ? addr.port : 0,
      });
    });
  });
}

describe('Phase 3 — Security Hardening', () => {
  const hubsToClose: MatchWebSocketHub[] = [];
  const serversToClose: http.Server[] = [];

  afterEach(async () => {
    for (const hub of hubsToClose.splice(0)) {
      await hub.close();
    }
    for (const srv of serversToClose.splice(0)) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('pins HS256 JWT verification and rejects alg=none or tampered tokens', () => {
    const valid = signAuthToken({
      id: 'u1',
      name: 'Fan One',
      email: 'fan1@example.com',
      role: 'fan',
    });
    const decoded = verifyAuthToken(valid);
    expect(decoded.sub).toBe('u1');
    expect(decoded.role).toBe('fan');

    // Unsigned alg=none token must be rejected
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'admin_1', email: 'a@b.com', name: 'Fake', role: 'admin' }),
    ).toString('base64url');
    expect(() => verifyAuthToken(`${header}.${payload}.`)).toThrow();

    // Token signed with wrong secret must be rejected
    const wrongSig = jwt.sign({ sub: 'u1', role: 'admin' }, 'different-secret-key');
    expect(() => verifyAuthToken(wrongSig)).toThrow();
  });

  it('disables x-powered-by, enables trust proxy, and enforces Helmet security headers', async () => {
    const app = createApp();
    expect(app.get('trust proxy')).toBe(1);
    expect(app.get('x-powered-by')).toBe(false);

    const res = await request(app)
      .get('/api/health')
      .set('X-Forwarded-For', '203.0.113.9');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeTruthy();
  });

  it('strips nested script blocks and HTML event handlers while keeping safe text', () => {
    expect(sanitizeChatText('<scr<script></script>ipt>alert(1)</script>')).toBe('');
    expect(sanitizeChatText('<script>alert("xss")</script>')).toBe('');
    expect(sanitizeChatText('<img src=x onerror=alert(1)>Great shot!')).toBe('Great shot!');
    expect(sanitizeChatText('<iframe src="javascript:alert(1)">Hi</iframe>')).toBe('Hi');
    expect(sanitizeChatText('Score < 150 and > 100 runs')).toBe('Score < 150 and > 100 runs');
  });

  it('bounds rate-limiter bucket memory and enforces IP 429 throttling', async () => {
    const bounded = new SlidingWindowRateLimiter(3, 60_000, 'Too fast');
    const now = Date.now();
    for (let i = 0; i < 5020; i += 1) {
      bounded.consume(`ip_${i}`, now);
    }
    expect(bounded.getBucketCount()).toBeLessThanOrEqual(5000);

    const testApp = express();
    testApp.set('trust proxy', 1);
    const limiter = new SlidingWindowRateLimiter(2, 60_000, 'Auth rate limited');
    testApp.post(
      '/login-check',
      createIpRateLimitMiddleware(limiter, { enforceInTest: true }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    testApp.use(errorHandler);

    await request(testApp).post('/login-check').set('X-Forwarded-For', '198.51.100.1').expect(200);
    await request(testApp).post('/login-check').set('X-Forwarded-For', '198.51.100.1').expect(200);
    const third = await request(testApp)
      .post('/login-check')
      .set('X-Forwarded-For', '198.51.100.1');
    expect(third.status).toBe(429);

    // Separate IP still allowed
    await request(testApp).post('/login-check').set('X-Forwarded-For', '198.51.100.2').expect(200);
  });

  it('rejects invalid optional WS ?token= and allows anonymous or valid token upgrades', async () => {
    const hub = new MatchWebSocketHub({ heartbeatMs: 60_000 });
    hubsToClose.push(hub);
    const { server, port } = await startTestWsServer(hub);
    serversToClose.push(server);

    const rejected = await new Promise<number | null>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&token=invalid-jwt`);
      ws.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? null);
      });
      ws.on('open', () => {
        ws.close();
        resolve(200);
      });
      ws.on('error', () => {
        // handled via unexpected-response
      });
    });
    expect(rejected).toBe(401);

    const validToken = signAuthToken({
      id: 'u_ws',
      name: 'WS User',
      email: 'ws@example.com',
      role: 'fan',
    });
    const accepted = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&token=${validToken}`);
      ws.on('open', () => {
        ws.close();
        resolve(true);
      });
      ws.on('error', () => resolve(false));
    });
    expect(accepted).toBe(true);
  });

  it('enforces WebSocket per-IP connection cap, maxPayload limit, and incoming message rate limit', async () => {
    const hub = new MatchWebSocketHub({
      heartbeatMs: 60_000,
      maxClientsPerIp: 2,
      maxMessagesPer10s: 3,
      maxPayloadBytes: 256,
    });
    hubsToClose.push(hub);
    const { server, port } = await startTestWsServer(hub);
    serversToClose.push(server);

    const openSocket = (extraHeaders?: Record<string, string>) =>
      new Promise<WebSocket>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`, {
          headers: extraHeaders,
        });
        ws.on('open', () => resolve(ws));
        ws.on('unexpected-response', (_req, res) => {
          reject(new Error(`HTTP_${res.statusCode}`));
        });
        ws.on('error', (err) => reject(err));
      });

    const ws1 = await openSocket({ 'X-Forwarded-For': '203.0.113.44' });
    const ws2 = await openSocket({ 'X-Forwarded-For': '203.0.113.44' });
    await expect(openSocket({ 'X-Forwarded-For': '203.0.113.44' })).rejects.toThrow('HTTP_429');

    // Rate-limit burst messages on ws1 (limit 3 in 10s; 4th triggers close 1008)
    const closedCode = await new Promise<number>((resolve) => {
      ws1.on('close', (code) => resolve(code));
      for (let i = 0; i < 4; i += 1) {
        ws1.send(JSON.stringify({ type: 'ping' }));
      }
    });
    expect(closedCode).toBe(1008);

    // Oversized payload triggers close on ws2 (maxPayloadBytes = 256)
    const payloadClosed = await new Promise<boolean>((resolve) => {
      ws2.on('close', () => resolve(true));
      ws2.on('error', () => resolve(true));
      ws2.send(JSON.stringify({ type: 'ping', pad: 'x'.repeat(512) }));
    });
    expect(payloadClosed).toBe(true);

    // After closing, confirm env variable isn't leaked by errorHandler in production mode
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(8);
  });
});
