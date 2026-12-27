import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/config/db.js';

describe('Health Check Contract', () => {
  it('GET /api/health returns 200 with { status: "ok" }', async () => {
    const app = createApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /api/health/ready returns 200 when DB responds and 503 when DB fails', async () => {
    const app = createApp();
    const spy = vi.spyOn(prisma, '$queryRaw').mockResolvedValueOnce([{ ok: 1 }]);
    const okRes = await request(app).get('/api/health/ready');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ready');
    expect(okRes.body.database).toBe('connected');
    expect(okRes.body).toHaveProperty('cricket');
    expect(okRes.body).toHaveProperty('ai');

    spy.mockRejectedValueOnce(new Error('DB offline'));
    const failRes = await request(app).get('/api/health/ready');
    expect(failRes.status).toBe(503);
    expect(failRes.body.status).toBe('degraded');
    spy.mockRestore();
  });

  it('returns 404 JSON for unknown /api routes', async () => {
    const app = createApp();
    const res = await request(app).get('/api/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });
});
