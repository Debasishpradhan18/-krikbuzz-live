import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  users: new Map<string, any>(),
  matches: new Map<string, any>(),
  cycles: new Map<string, any>(),
  innings: new Map<string, any>(),
  players: new Map<string, any>(),
  playerStats: new Map<string, any>(),
  balls: [] as any[],
  predictions: [] as any[],
  idSeq: 1,
}));

function nextId(prefix: string): string {
  return `${prefix}_${state.idSeq++}`;
}

function makeTx() {
  const tx: any = {
    $queryRaw: vi.fn(async (_strings: TemplateStringsArray, matchId: string) => {
      const m = state.matches.get(matchId);
      return m ? [{ id: m.id }] : [];
    }),
    match: {
      findUnique: vi.fn(async ({ where }: any) => {
        const m = state.matches.get(where.id);
        return m ? { ...m } : null;
      }),
      findUniqueOrThrow: vi.fn(async ({ where }: any) => {
        const m = state.matches.get(where.id);
        if (!m) throw new Error('Match not found');
        return { ...m };
      }),
      create: vi.fn(async ({ data }: any) => {
        const m = { ...data, createdAt: new Date(), updatedAt: new Date() };
        state.matches.set(m.id, m);
        return { ...m };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const m = state.matches.get(where.id);
        const updated = { ...m, ...data, updatedAt: new Date() };
        state.matches.set(where.id, updated);
        return { ...updated };
      }),
    },
    matchCycle: {
      findUnique: vi.fn(async ({ where }: any) => {
        const c = state.cycles.get(where.id);
        return c ? { ...c } : null;
      }),
      findFirst: vi.fn(async ({ where, orderBy }: any) => {
        let items = Array.from(state.cycles.values()).filter((c) => c.matchId === where.matchId);
        if (orderBy?.cycleNumber === 'desc') {
          items = items.sort((a, b) => b.cycleNumber - a.cycleNumber);
        }
        return items[0] ? { ...items[0] } : null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const c = { id: nextId('cycle'), startedAt: new Date(), completedAt: null, resultText: null, ...data };
        state.cycles.set(c.id, c);
        return { ...c };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const c = state.cycles.get(where.id);
        const updated = { ...c, ...data };
        state.cycles.set(where.id, updated);
        return { ...updated };
      }),
    },
    innings: {
      findFirst: vi.fn(async ({ where }: any) => {
        const item = Array.from(state.innings.values()).find(
          (i) =>
            i.matchCycleId === where.matchCycleId &&
            (where.inningsNumber === undefined || i.inningsNumber === where.inningsNumber) &&
            (where.status === undefined || i.status === where.status),
        );
        return item ? { ...item } : null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const inn = {
          id: nextId('inn'),
          totalRuns: 0,
          totalWickets: 0,
          legalBalls: 0,
          aiSummary: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.innings.set(inn.id, inn);
        return { ...inn };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const inn = state.innings.get(where.id);
        const updated = { ...inn, ...data, updatedAt: new Date() };
        state.innings.set(where.id, updated);
        return { ...updated };
      }),
    },
    player: {
      createMany: vi.fn(async ({ data }: any) => {
        for (const row of data) {
          const key = `${row.team}:${row.name}`;
          if (!state.players.has(key)) {
            state.players.set(key, { id: nextId('player'), ...row });
          }
        }
        return { count: data.length };
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.team_name.team}:${where.team_name.name}`;
        const existing = state.players.get(key);
        if (existing) {
          const updated = { ...existing, ...update };
          state.players.set(key, updated);
          return { ...updated };
        }
        const p = { id: nextId('player'), ...create };
        state.players.set(key, p);
        return { ...p };
      }),
      findMany: vi.fn(async ({ where }: any) =>
        Array.from(state.players.values())
          .filter((p) => !where?.team || p.team === where.team)
          .sort((a, b) => a.battingOrder - b.battingOrder),
      ),
    },
    playerInningsStat: {
      createMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(async () => ({})),
    },
    ball: {
      create: vi.fn(async ({ data }: any) => {
        const b = { id: nextId('ball'), createdAt: new Date(), ...data };
        state.balls.push(b);
        return { ...b };
      }),
      findMany: vi.fn(async ({ where }: any) =>
        state.balls.filter((b) => {
          if (where?.matchId && b.matchId !== where.matchId) return false;
          if (where?.matchCycleId && b.matchCycleId !== where.matchCycleId) return false;
          if (where?.innings !== undefined && b.innings !== where.innings) return false;
          if (where?.over !== undefined && b.over !== where.over) return false;
          return true;
        }),
      ),
      count: vi.fn(async ({ where }: any) =>
        state.balls.filter(
          (b) =>
            (!where.matchCycleId || b.matchCycleId === where.matchCycleId) &&
            (where.innings === undefined || b.innings === where.innings) &&
            (where.over === undefined || b.over === where.over),
        ).length,
      ),
    },
    prediction: {
      findUnique: vi.fn(async ({ where }: any) => {
        const k = where.userId_matchCycleId_innings_over;
        const found = state.predictions.find(
          (p) =>
            p.userId === k.userId &&
            p.matchCycleId === k.matchCycleId &&
            p.innings === k.innings &&
            p.over === k.over,
        );
        return found ? { ...found } : null;
      }),
      findMany: vi.fn(async ({ where }: any) => {
        const filtered = state.predictions.filter((p) => {
          if (where?.matchId && p.matchId !== where.matchId) return false;
          if (where?.matchCycleId && p.matchCycleId !== where.matchCycleId) return false;
          if (where?.userId && p.userId !== where.userId) return false;
          if (where?.innings !== undefined && p.innings !== where.innings) return false;
          if (where?.over !== undefined && p.over !== where.over) return false;
          if (where?.status && p.status !== where.status) return false;
          return true;
        });
        return filtered.map((p) => ({
          ...p,
          user: state.users.get(p.userId) ?? { name: 'Unknown Fan' },
        }));
      }),
      create: vi.fn(async ({ data }: any) => {
        const dup = state.predictions.find(
          (p) =>
            p.userId === data.userId &&
            p.matchCycleId === data.matchCycleId &&
            p.innings === data.innings &&
            p.over === data.over,
        );
        if (dup) {
          const err = new Error('Duplicate') as Error & { code: string };
          err.code = 'P2002';
          throw err;
        }
        const row = {
          id: nextId('pred'),
          actualBucket: null,
          points: 0,
          status: 'PENDING',
          createdAt: new Date(),
          settledAt: null,
          ...data,
        };
        state.predictions.push(row);
        return { ...row };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const p of state.predictions) {
          const match =
            (!where.id || p.id === where.id) &&
            (!where.matchCycleId || p.matchCycleId === where.matchCycleId) &&
            (where.innings === undefined || p.innings === where.innings) &&
            (!where.status || p.status === where.status);
          if (match) {
            Object.assign(p, data);
            count++;
          }
        }
        return { count };
      }),
    },
  };
  tx.$transaction = async (fnOrOps: any) =>
    Array.isArray(fnOrOps) ? Promise.all(fnOrOps) : fnOrOps(tx);
  return tx;
}

vi.mock('../src/config/db.js', () => ({
  prisma: makeTx(),
  withDbRetry: async <T>(op: () => Promise<T>) => op(),
  probeDbHealth: async () => ({
    status: 'connected' as const,
    latencyMs: 1,
    retryCount: 0,
    totalFailures: 0,
    lastHealthyAt: null,
    lastErrorAt: null,
  }),
}));

import { createApp } from '../src/app.js';
import { signAuthToken } from '../src/services/auth/authService.js';
import { ensureDemoMatchExists } from '../src/services/simulator/matchBootstrap.js';
import { simulateNextBall } from '../src/services/simulator/matchEngine.js';

describe('M4 — Predictions & Leaderboard', () => {
  let fan1Token: string;
  let fan2Token: string;
  let fan3Token: string;

  beforeEach(async () => {
    state.users.clear();
    state.matches.clear();
    state.cycles.clear();
    state.innings.clear();
    state.players.clear();
    state.playerStats.clear();
    state.balls = [];
    state.predictions = [];
    state.idSeq = 1;

    state.users.set('u1', { id: 'u1', name: 'Alice', email: 'a@example.com', role: 'fan' });
    state.users.set('u2', { id: 'u2', name: 'Bob', email: 'b@example.com', role: 'fan' });
    state.users.set('u3', { id: 'u3', name: 'Charlie', email: 'c@example.com', role: 'fan' });

    fan1Token = signAuthToken(state.users.get('u1'));
    fan2Token = signAuthToken(state.users.get('u2'));
    fan3Token = signAuthToken(state.users.get('u3'));

    await ensureDemoMatchExists();
  });

  it('validates buckets, rejects duplicates, and locks predictions once target over begins', async () => {
    const app = createApp();

    // Valid prediction for over 0 before ball 1
    const okRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    expect(okRes.status).toBe(201);
    expect(okRes.body.prediction.bucket).toBe('6-10');

    // Invalid bucket rejected
    const badBucket = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 1, bucket: '15-20' });
    expect(badBucket.status).toBe(400);

    // Duplicate prediction rejected with 409
    const dupRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '0-5' });
    expect(dupRes.status).toBe(409);

    // Bowl 1 ball in over 0 -> over 0 is now locked for fan2
    await simulateNextBall('demo', {
      runs: 1,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });

    const lockedRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 0, bucket: '0-5' });
    expect(lockedRes.status).toBe(400);

    // Next unstarted over (over 1) is still open
    const nextOverRes = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 1, bucket: '11+' });
    expect(nextOverRes.status).toBe(201);
  });

  it('settles predictions (10 / 3 / 0 points), updates leaderboard, and voids unstarted overs on innings end', async () => {
    const app = createApp();

    // All three predict over 0 before it starts:
    // Alice: 6-10, Bob: 0-5, Charlie: 11+
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 0, bucket: '6-10' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 0, bucket: '0-5' });
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan3Token}`)
      .send({ innings: 1, over: 0, bucket: '11+' });

    // Alice also predicts over 18, which will never begin if 10 wickets fall earlier
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 18, bucket: '0-5' });

    // Bowl over 0 with 8 total runs (including 1 wide extra + 7 bat runs = bucket 6-10)
    await simulateNextBall('demo', {
      runs: 0,
      extras: 1,
      extraType: 'WIDE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: false,
    });
    const overRuns = [4, 2, 1, 0, 0, 0];
    for (const r of overRuns) {
      await simulateNextBall('demo', {
        runs: r,
        extras: 0,
        extraType: 'NONE',
        isWicket: false,
        wicketType: 'NONE',
        isLegal: true,
      });
    }

    const lbRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard).toEqual([
      {
        rank: 1,
        userId: 'u1',
        name: 'Alice',
        totalPoints: 10,
        totalPredictions: 1,
        correctPredictions: 1,
        accuracy: 100,
      },
      {
        rank: 2,
        userId: 'u2',
        name: 'Bob',
        totalPoints: 3,
        totalPredictions: 1,
        correctPredictions: 0,
        accuracy: 0,
      },
      {
        rank: 3,
        userId: 'u3',
        name: 'Charlie',
        totalPoints: 3,
        totalPredictions: 1,
        correctPredictions: 0,
        accuracy: 0,
      },
    ]);

    // Check 12+ runs non-adjacent scenario in over 1: Bob predicts 0-5, actual is 12 -> 0 points
    await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });

    for (let i = 0; i < 6; i++) {
      await simulateNextBall('demo', {
        runs: 2,
        extras: 0,
        extraType: 'NONE',
        isWicket: false,
        wicketType: 'NONE',
        isLegal: true,
      });
    }

    // Now simulate 10 wickets to end innings 1 early -> Alice's over 18 prediction becomes VOID
    for (let w = 0; w < 10; w++) {
      await simulateNextBall('demo', {
        runs: 0,
        extras: 0,
        extraType: 'NONE',
        isWicket: true,
        wicketType: 'BOWLED',
        isLegal: true,
      });
    }

    const voidPred = state.predictions.find((p) => p.over === 18);
    expect(voidPred.status).toBe('VOID');
    expect(voidPred.points).toBe(0);

    const lbAfter = await request(app).get('/api/matches/demo/leaderboard');
    const bobEntry = lbAfter.body.leaderboard.find((e: any) => e.userId === 'u2');
    expect(bobEntry.totalPoints).toBe(3); // 3 from over 0 + 0 from over 1
    expect(bobEntry.totalPredictions).toBe(2);

    // Cycle 1 vs Cycle 2: Alice's over 18 void doesn't block accuracy or future cycle predictions
    const aliceEntry = lbAfter.body.leaderboard.find((e: any) => e.userId === 'u1');
    expect(aliceEntry.accuracy).toBe(100);
  });
});
