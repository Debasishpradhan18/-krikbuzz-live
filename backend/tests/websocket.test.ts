import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';

const state = vi.hoisted(() => ({
  matches: new Map<string, any>(),
  cycles: new Map<string, any>(),
  innings: new Map<string, any>(),
  players: new Map<string, any>(),
  playerStats: new Map<string, any>(),
  balls: [] as any[],
  idSeq: 1,
  artificialReplayDelayMs: 0,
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
      findMany: vi.fn(async ({ where, orderBy }: any) => {
        if (state.artificialReplayDelayMs > 0) {
          await new Promise((r) => setTimeout(r, state.artificialReplayDelayMs));
        }
        const allPlayers = Array.from(state.players.values());
        let rows = state.balls.filter((b) => {
          if (where?.matchId && b.matchId !== where.matchId) return false;
          if (where?.seq?.gt !== undefined && b.seq <= where.seq.gt) return false;
          return true;
        });
        if (orderBy?.seq === 'asc') rows = [...rows].sort((a, b) => a.seq - b.seq);
        return rows.map((b) => ({
          ...b,
          batter: allPlayers.find((p) => p.id === b.batterId) ?? { name: 'Unknown' },
          bowler: allPlayers.find((p) => p.id === b.bowlerId) ?? { name: 'Unknown' },
          commentary: null,
          matchCycle: state.cycles.get(b.matchCycleId) ?? undefined,
        }));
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
import { ensureDemoMatchExists } from '../src/services/simulator/matchBootstrap.js';
import { registerSimulationHooks, simulateNextBall } from '../src/services/simulator/matchEngine.js';
import { MatchWebSocketHub } from '../src/websocket/wsHub.js';

function connectClient(url: string): Promise<{ ws: WebSocket; messages: any[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages: any[] = [];
    ws.on('message', (data) => {
      messages.push(JSON.parse(data.toString()));
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('M3 — Native WebSocket Broadcast, 50-Client Fanout & Zero-Race Replay', () => {
  let server: http.Server;
  let hub: MatchWebSocketHub;
  let port: number;

  beforeEach(async () => {
    state.matches.clear();
    state.cycles.clear();
    state.innings.clear();
    state.players.clear();
    state.playerStats.clear();
    state.balls = [];
    state.idSeq = 1;
    state.artificialReplayDelayMs = 0;

    await ensureDemoMatchExists();

    const app = createApp();
    server = http.createServer(app);
    hub = new MatchWebSocketHub({ heartbeatMs: 60_000 });
    hub.attach(server);

    registerSimulationHooks({
      onBallCommitted: (ball) => hub.broadcastBall(ball),
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterEach(async () => {
    await hub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('delivers live ball events to 50 simultaneous clients within 1000ms', async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectClient(`ws://127.0.0.1:${port}/ws?matchId=demo`)),
    );

    // Wait for initial sync_complete on all 50 sockets
    await waitFor(() =>
      clients.every((c) => c.messages.some((m) => m.type === 'sync_complete')),
    );

    const startTime = Date.now();
    const ball = await simulateNextBall('demo', {
      runs: 4,
      extras: 0,
      extraType: 'NONE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: true,
    });

    await waitFor(() =>
      clients.every((c) => c.messages.some((m) => m.type === 'ball' && m.seq === ball.seq)),
    );
    const elapsedMs = Date.now() - startTime;

    expect(elapsedMs).toBeLessThan(1000);
    for (const c of clients) {
      const ballMsgs = c.messages.filter((m) => m.type === 'ball');
      expect(ballMsgs).toHaveLength(1);
      expect(ballMsgs[0].seq).toBe(1);
      c.ws.close();
    }
  });

  it('replays missed balls in ascending order and transitions to live with zero duplicates or gaps', async () => {
    // Generate balls 1..4 while client is disconnected
    for (let i = 0; i < 4; i++) {
      await simulateNextBall('demo', {
        runs: 1,
        extras: 0,
        extraType: 'NONE',
        isWicket: false,
        wicketType: 'NONE',
        isLegal: true,
      });
    }

    // Slow down DB replay lookup to force overlap with concurrent live events 5 & 6!
    state.artificialReplayDelayMs = 40;

    const clientPromise = connectClient(`ws://127.0.0.1:${port}/ws?matchId=demo&since=1`);
    const { ws, messages } = await clientPromise;

    // Fire live balls 5 & 6 while replay (2..4) is in flight!
    await simulateNextBall('demo', {
      runs: 6,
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

    await waitFor(() => messages.filter((m) => m.type === 'ball').length >= 5);
    // Give a brief tick to verify no duplicate extras arrive
    await new Promise((r) => setTimeout(r, 40));

    const ballSeqs = messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(ballSeqs).toEqual([2, 3, 4, 5, 6]);
    ws.close();
  });
});
