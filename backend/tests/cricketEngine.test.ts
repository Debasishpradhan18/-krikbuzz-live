import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculateOversString,
  calculatePredictionPoints,
  calculateRequiredRunRate,
  calculateRunRate,
  classifyPredictionBucket,
  isInningsComplete,
} from '../src/services/simulator/cricketRules.js';

// Stateful in-memory DB mock supporting $transaction & $queryRaw for matchEngine tests
const state = vi.hoisted(() => ({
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
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const matchId = values[0] as string;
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
      findMany: vi.fn(async () => Array.from(state.matches.values()).map((m) => ({ ...m }))),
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
      findUnique: vi.fn(async ({ where, include }: any) => {
        const c = state.cycles.get(where.id);
        if (!c) return null;
        const result = { ...c };
        if (include?.innings) {
          result.innings = Array.from(state.innings.values())
            .filter((i) => i.matchCycleId === c.id)
            .sort((a, b) => a.inningsNumber - b.inningsNumber);
        }
        return result;
      }),
      findFirst: vi.fn(async ({ where, orderBy }: any) => {
        let items = Array.from(state.cycles.values()).filter(
          (c) =>
            (!where.matchId || c.matchId === where.matchId) &&
            (!where.status || c.status === where.status),
        );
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
      findMany: vi.fn(async ({ where }: any) => {
        return Array.from(state.players.values())
          .filter((p) => !where?.team || p.team === where.team)
          .sort((a, b) => a.battingOrder - b.battingOrder);
      }),
    },
    playerInningsStat: {
      createMany: vi.fn(async ({ data }: any) => {
        for (const row of data) {
          const key = `${row.inningsId}:${row.playerId}`;
          if (!state.playerStats.has(key)) {
            state.playerStats.set(key, {
              id: nextId('stat'),
              runsScored: 0,
              ballsFaced: 0,
              fours: 0,
              sixes: 0,
              isOut: false,
              dismissalText: null,
              ballsBowled: 0,
              runsConceded: 0,
              wicketsTaken: 0,
              widesBowled: 0,
              noBallsBowled: 0,
              ...row,
            });
          }
        }
        return { count: data.length };
      }),
      upsert: vi.fn(async ({ where, update, create }: any) => {
        const key = `${where.inningsId_playerId.inningsId}:${where.inningsId_playerId.playerId}`;
        const existing = state.playerStats.get(key);
        if (!existing) {
          const row = {
            id: nextId('stat'),
            runsScored: 0,
            ballsFaced: 0,
            fours: 0,
            sixes: 0,
            isOut: false,
            dismissalText: null,
            ballsBowled: 0,
            runsConceded: 0,
            wicketsTaken: 0,
            widesBowled: 0,
            noBallsBowled: 0,
            ...create,
          };
          state.playerStats.set(key, row);
          return { ...row };
        }
        const nextRow = { ...existing };
        for (const [k, v] of Object.entries(update)) {
          if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) {
            nextRow[k] = (nextRow[k] ?? 0) + ((v as { increment: number }).increment ?? 0);
          } else {
            nextRow[k] = v;
          }
        }
        state.playerStats.set(key, nextRow);
        return { ...nextRow };
      }),
      findMany: vi.fn(async ({ where }: any) => {
        const allPlayers = Array.from(state.players.values());
        return Array.from(state.playerStats.values())
          .filter((s) => s.inningsId === where.inningsId)
          .sort((a, b) => a.battingOrder - b.battingOrder)
          .map((s) => ({
            ...s,
            player: allPlayers.find((p) => p.id === s.playerId),
          }));
      }),
    },
    ball: {
      create: vi.fn(async ({ data }: any) => {
        const b = { id: nextId('ball'), createdAt: new Date(), ...data };
        state.balls.push(b);
        return { ...b };
      }),
      findMany: vi.fn(async ({ where, orderBy, take }: any) => {
        const allPlayers = Array.from(state.players.values());
        let rows = state.balls.filter((b) => {
          if (where?.matchId && b.matchId !== where.matchId) return false;
          if (where?.matchCycleId && b.matchCycleId !== where.matchCycleId) return false;
          if (where?.innings !== undefined && b.innings !== where.innings) return false;
          if (where?.over !== undefined && b.over !== where.over) return false;
          if (where?.seq?.gt !== undefined && b.seq <= where.seq.gt) return false;
          return true;
        });
        if (orderBy?.seq === 'desc') rows = [...rows].sort((a, b) => b.seq - a.seq);
        if (orderBy?.seq === 'asc') rows = [...rows].sort((a, b) => a.seq - b.seq);
        if (take) rows = rows.slice(0, take);
        return rows.map((b) => ({
          ...b,
          batter: allPlayers.find((p) => p.id === b.batterId) ?? { name: 'Unknown' },
          bowler: allPlayers.find((p) => p.id === b.bowlerId) ?? { name: 'Unknown' },
          commentary: null,
          matchCycle: state.cycles.get(b.matchCycleId) ?? undefined,
        }));
      }),
      count: vi.fn(async ({ where }: any) => {
        return state.balls.filter(
          (b) =>
            (!where.matchCycleId || b.matchCycleId === where.matchCycleId) &&
            (where.innings === undefined || b.innings === where.innings) &&
            (where.over === undefined || b.over === where.over),
        ).length;
      }),
    },
    prediction: {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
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

describe('M2 — Cricket Rules & Calculation Functions', () => {
  it('calculates overs accurately from legal ball counts', () => {
    expect(calculateOversString(0)).toBe('0.0');
    expect(calculateOversString(32)).toBe('5.2');
    expect(calculateOversString(33)).toBe('5.3');
    expect(calculateOversString(36)).toBe('6.0');
    expect(calculateOversString(120)).toBe('20.0');
  });

  it('calculates run rate and required run rate safely including division by zero', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(45, 33)).toBe(8.18);
    expect(calculateRequiredRunRate(null, 50, 30)).toBeNull();
    expect(calculateRequiredRunRate(150, 150, 90)).toBe(0);
    expect(calculateRequiredRunRate(150, 120, 90)).toBe(6);
    expect(calculateRequiredRunRate(150, 140, 120)).toBeNull();
  });

  it('detects innings completion on 20 overs, 10 wickets, or chase reached', () => {
    expect(isInningsComplete({ totalRuns: 100, totalWickets: 3, legalBalls: 119, target: null })).toBe(false);
    expect(isInningsComplete({ totalRuns: 100, totalWickets: 3, legalBalls: 120, target: null })).toBe(true);
    expect(isInningsComplete({ totalRuns: 100, totalWickets: 10, legalBalls: 50, target: null })).toBe(true);
    expect(isInningsComplete({ totalRuns: 151, totalWickets: 4, legalBalls: 80, target: 151 })).toBe(true);
  });

  it('classifies prediction buckets and computes scoring points accurately', () => {
    expect(classifyPredictionBucket(0)).toBe('0-5');
    expect(classifyPredictionBucket(5)).toBe('0-5');
    expect(classifyPredictionBucket(6)).toBe('6-10');
    expect(classifyPredictionBucket(10)).toBe('6-10');
    expect(classifyPredictionBucket(11)).toBe('11+');

    expect(calculatePredictionPoints('6-10', '6-10')).toBe(10);
    expect(calculatePredictionPoints('0-5', '6-10')).toBe(3);
    expect(calculatePredictionPoints('11+', '6-10')).toBe(3);
    expect(calculatePredictionPoints('0-5', '11+')).toBe(0);
  });
});

describe('M2 — Match Simulation Engine, Cycles & Contracts', () => {
  beforeEach(async () => {
    state.matches.clear();
    state.cycles.clear();
    state.innings.clear();
    state.players.clear();
    state.playerStats.clear();
    state.balls = [];
    state.predictions = [];
    state.idSeq = 1;
    await ensureDemoMatchExists();
  });

  it('handles dot, boundary, wide, no-ball, over completion, and monotonic seq', async () => {
    // 1. Dot ball
    const b1 = await simulateNextBall('demo', {
      runs: 0,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    expect(b1.seq).toBe(1);
    expect(b1.score).toMatchObject({ runs: 0, wickets: 0, overs: '0.1', runRate: 0 });

    // 2. Wide (does NOT increment legal balls)
    const b2 = await simulateNextBall('demo', {
      runs: 0,
      extras: 1,
      extraType: 'WIDE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: false,
    });
    expect(b2.seq).toBe(2);
    expect(b2.isLegal).toBe(false);
    expect(b2.score).toMatchObject({ runs: 1, wickets: 0, overs: '0.1' });

    // 3. No-ball with boundary 4 (4 + 1 extra = 5 runs, legal balls stays 1)
    const b3 = await simulateNextBall('demo', {
      runs: 4,
      extras: 1,
      extraType: 'NO_BALL',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: false,
    });
    expect(b3.seq).toBe(3);
    expect(b3.score).toMatchObject({ runs: 6, wickets: 0, overs: '0.1' });

    // 4-8. Complete remaining 5 legal balls of over 0 (including a 6 and a wicket)
    await simulateNextBall('demo', {
      runs: 6,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    await simulateNextBall('demo', {
      runs: 0,
      extras: 0,
      extraType: 'NONE',
      isWicket: true,
      wicketType: 'BOWLED',
      isLegal: true,
    });
    await simulateNextBall('demo', {
      runs: 1,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    await simulateNextBall('demo', {
      runs: 2,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    const b8 = await simulateNextBall('demo', {
      runs: 4,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });

    expect(b8.seq).toBe(8);
    expect(b8.over).toBe(0);
    expect(b8.ball).toBe(6);
    expect(b8.score).toMatchObject({
      runs: 19,
      wickets: 1,
      overs: '1.0',
      runRate: 19,
    });

    // Next ball should be over 1 with rotated bowler
    const b9 = await simulateNextBall('demo', {
      runs: 1,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    expect(b9.seq).toBe(9);
    expect(b9.over).toBe(1);
    expect(b9.ball).toBe(1);
    expect(b9.bowler).not.toBe(b8.bowler);
  });

  it('transitions innings 1 -> innings 2 -> cycle 2 while keeping seq strictly increasing', async () => {
    // 10 wickets end Innings 1
    for (let i = 0; i < 10; i++) {
      await simulateNextBall('demo', {
        runs: i === 0 ? 4 : 0,
        extras: 0,
        extraType: 'NONE',
        isWicket: true,
        wicketType: 'CAUGHT',
        isLegal: true,
      });
    }

    // Ball 11 must start Innings 2 with target = 5 (4 + 1)
    const inn2Ball = await simulateNextBall('demo', {
      runs: 6,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    expect(inn2Ball.seq).toBe(11);
    expect(inn2Ball.innings).toBe(2);
    expect(inn2Ball.score.target).toBe(5);
    expect(inn2Ball.score.runs).toBe(6); // Chased target on first ball!

    // Ball 12 must start Cycle 2 Innings 1 with seq = 12 (never reset!)
    const cycle2Ball = await simulateNextBall('demo', {
      runs: 1,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });
    expect(cycle2Ball.seq).toBe(12);
    expect(cycle2Ball.cycleNumber).toBe(2);
    expect(cycle2Ball.innings).toBe(1);
    expect(cycle2Ball.score.runs).toBe(1);
  });

  it('serves GET /api/matches, GET /api/matches/:id/balls?since=, and restricts POST /simulate to admin', async () => {
    const app = createApp();
    await simulateNextBall('demo', {
      runs: 4,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });

    const matchesRes = await request(app).get('/api/matches');
    expect(matchesRes.status).toBe(200);
    expect(matchesRes.body.matches.some((m: any) => m.id === 'demo')).toBe(true);

    const ballsRes = await request(app).get('/api/matches/demo/balls?since=0');
    expect(ballsRes.status).toBe(200);
    expect(ballsRes.body.balls).toHaveLength(1);
    expect(ballsRes.body.balls[0].seq).toBe(1);

    const unauth = await request(app).post('/api/matches/demo/simulate');
    expect(unauth.status).toBe(401);

    const fanToken = signAuthToken({
      id: 'fan1',
      email: 'fan@example.com',
      name: 'Fan',
      role: 'fan',
    });
    const fanSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanSim.status).toBe(403);

    const adminToken = signAuthToken({
      id: 'admin1',
      email: 'admin@example.com',
      name: 'Admin',
      role: 'admin',
    });
    const adminSim = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSim.status).toBe(200);
    expect(adminSim.body.ball.seq).toBe(2);
  });
});
