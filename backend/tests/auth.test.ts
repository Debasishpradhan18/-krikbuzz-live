import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface MockUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'fan' | 'admin';
  createdAt: Date;
  updatedAt: Date;
}

const mockUsers = new Map<string, MockUser>();
let idCounter = 1;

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
    user: {
      findUnique: vi.fn(async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.email) {
          for (const u of mockUsers.values()) {
            if (u.email === where.email) return { ...u };
          }
          return null;
        }
        if (where.id) {
          const u = mockUsers.get(where.id);
          return u ? { ...u } : null;
        }
        return null;
      }),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { name: string; email: string; passwordHash: string; role: 'fan' | 'admin' };
        }) => {
          for (const u of mockUsers.values()) {
            if (u.email === data.email) {
              const err = new Error('Unique constraint') as Error & { code: string };
              err.code = 'P2002';
              throw err;
            }
          }
          const now = new Date();
          const user: MockUser = {
            id: `user_${idCounter++}`,
            name: data.name,
            email: data.email,
            passwordHash: data.passwordHash,
            role: data.role,
            createdAt: now,
            updatedAt: now,
          };
          mockUsers.set(user.id, user);
          return { ...user };
        },
      ),
    },
  },
}));

import { createApp } from '../src/app.js';
import { authenticateJWT, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { signAuthToken } from '../src/services/auth/authService.js';

describe('M1 — Authentication & RBAC', () => {
  beforeEach(() => {
    mockUsers.clear();
    idCounter = 1;
  });

  it('POST /api/auth/signup creates a fan user, returns JWT, and omits passwordHash', async () => {
    const app = createApp();
    const res = await request(app).post('/api/auth/signup').send({
      email: 'Fan@Example.com',
      password: 'ExamplePassword123',
      name: 'Cricket Fan',
      role: 'admin', // Attempted privilege escalation must be ignored
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toEqual({
      id: 'user_1',
      name: 'Cricket Fan',
      email: 'fan@example.com',
      role: 'fan',
    });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('POST /api/auth/signup rejects duplicate email with 409', async () => {
    const app = createApp();
    await request(app).post('/api/auth/signup').send({
      email: 'dup@example.com',
      password: 'ExamplePassword123',
      name: 'First Fan',
    });

    const dup = await request(app).post('/api/auth/signup').send({
      email: 'DUP@example.com',
      password: 'ExamplePassword123',
      name: 'Second Fan',
    });

    expect(dup.status).toBe(409);
    expect(dup.body).toHaveProperty('error');
  });

  it('POST /api/auth/login succeeds with valid credentials and fails with invalid password', async () => {
    const app = createApp();
    await request(app).post('/api/auth/signup').send({
      email: 'login@example.com',
      password: 'ExamplePassword123',
      name: 'Login Fan',
    });

    const ok = await request(app).post('/api/auth/login').send({
      email: 'login@example.com',
      password: 'ExamplePassword123',
    });

    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTypeOf('string');
    expect(ok.body.user.role).toBe('fan');
    expect(ok.body.user.passwordHash).toBeUndefined();

    const bad = await request(app).post('/api/auth/login').send({
      email: 'login@example.com',
      password: 'WrongPassword',
    });
    expect(bad.status).toBe(401);
  });

  it('Protected routes reject missing or invalid tokens with 401', async () => {
    const app = createApp();
    const missing = await request(app).get('/api/auth/me');
    expect(missing.status).toBe(401);

    const malformed = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-valid-jwt');
    expect(malformed.status).toBe(401);
  });

  it('Admin-protected route rejects fan with 403 and allows admin with 200', async () => {
    const app = express();
    app.use(express.json());
    app.post('/admin-only', authenticateJWT, requireRole('admin'), (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    const fanToken = signAuthToken({
      id: 'u_fan',
      email: 'fan@example.com',
      name: 'Fan',
      role: 'fan',
    });
    const adminToken = signAuthToken({
      id: 'u_admin',
      email: 'admin@example.com',
      name: 'Admin',
      role: 'admin',
    });

    const unauthRes = await request(app).post('/admin-only');
    expect(unauthRes.status).toBe(401);

    const fanRes = await request(app)
      .post('/admin-only')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanRes.status).toBe(403);

    const adminRes = await request(app)
      .post('/admin-only')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body).toEqual({ ok: true });
  });
});
