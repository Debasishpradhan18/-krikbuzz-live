import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  matches: new Map<string, any>(),
  cycles: new Map<string, any>(),
  innings: new Map<string, any>(),
  players: new Map<string, any>(),
  playerStats: new Map<string, any>(),
  balls: [] as any[],
  commentaries: new Map<string, any>(),
  predictions: [] as any[],
  quota: new Map<string, any>(),
  wsBroadcasts: [] as any[],
  idSeq: 1,
}));

function nextId(prefix: string): string {
  return `${prefix}_${state.idSeq++}`;
}

vi.mock('../src/config/db.js', () => ({
  withDbRetry: async <T>(op: () => Promise<T>) => op(),
  probeDbHealth: async () => ({
    status: 'connected' as const,
    latencyMs: 2,
    retryCount: 0,
    totalFailures: 0,
    lastHealthyAt: new Date().toISOString(),
    lastErrorAt: null,
  }),
  getDbHealthMetrics: () => ({
    retryCount: 0,
    totalFailures: 0,
    lastHealthyAt: null,
    lastErrorAt: null,
    lastErrorMessage: null,
    lastLatencyMs: 2,
  }),
  prisma: {
    match: {
      count: vi.fn(async ({ where }: any = {}) =>
        Array.from(state.matches.values()).filter((m) => !where?.source || m.source === where.source).length,
      ),
      groupBy: vi.fn(async () => {
        const grouped = new Map<string, { status: string; source: string; _count: { _all: number } }>();
        for (const m of state.matches.values()) {
          const k = `${m.status}:${m.source}`;
          const cur = grouped.get(k);
          if (cur) {
            cur._count._all += 1;
          } else {
            grouped.set(k, { status: m.status, source: m.source, _count: { _all: 1 } });
          }
        }
        return Array.from(grouped.values());
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return state.matches.get(where.id) ?? null;
        if (where.externalMatchId) {
          return Array.from(state.matches.values()).find((m) => m.externalMatchId === where.externalMatchId) ?? null;
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: any = {}) =>
        Array.from(state.matches.values()).filter((m) => !where?.source || m.source === where.source),
      ),
      findFirst: vi.fn(async ({ where }: any = {}) =>
        Array.from(state.matches.values()).find((m) => !where?.source || m.source === where.source) ?? null,
      ),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = state.matches.get(where.id);
        const rec = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { ...create, createdAt: new Date(), updatedAt: new Date() };
        state.matches.set(where.id, rec);
        return { ...rec };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = state.matches.get(where.id);
        const rec = { ...existing, ...data, updatedAt: new Date() };
        state.matches.set(where.id, rec);
        return { ...rec };
      }),
    },
    matchCycle: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.matchId_cycleNumber.matchId}:${where.matchId_cycleNumber.cycleNumber}`;
        const existing = state.cycles.get(key);
        const rec = existing
          ? { ...existing, ...update }
          : { id: nextId('cycle'), startedAt: new Date(), ...create };
        state.cycles.set(key, rec);
        return { ...rec };
      }),
    },
    innings: {
      findUnique: vi.fn(async ({ where }: any) => {
        const key = `${where.matchCycleId_inningsNumber.matchCycleId}:${where.matchCycleId_inningsNumber.inningsNumber}`;
        return state.innings.get(key) ?? null;
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.matchCycleId_inningsNumber.matchCycleId}:${where.matchCycleId_inningsNumber.inningsNumber}`;
        const existing = state.innings.get(key);
        const rec = existing ? { ...existing, ...update } : { id: nextId('inn'), ...create };
        state.innings.set(key, rec);
        return { ...rec };
      }),
    },
    player: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.team_name.team}:${where.team_name.name}`;
        const existing = state.players.get(key);
        const rec = existing ? { ...existing, ...update } : { id: nextId('player'), ...create };
        state.players.set(key, rec);
        return { ...rec };
      }),
    },
    playerInningsStat: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.inningsId_playerId.inningsId}:${where.inningsId_playerId.playerId}`;
        const existing = state.playerStats.get(key);
        const rec = existing ? { ...existing, ...update } : { id: nextId('stat'), ...create };
        state.playerStats.set(key, rec);
        return { ...rec };
      }),
    },
    ball: {
      findUnique: vi.fn(async ({ where }: any) => {
        return state.balls.find((b) => b.externalBallKey === where.externalBallKey) ?? null;
      }),
      findMany: vi.fn(async () => state.balls),
      create: vi.fn(async ({ data }: any) => {
        const rec = { createdAt: new Date(), ...data };
        state.balls.push(rec);
        return { ...rec };
      }),
    },
    commentary: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = state.commentaries.get(where.ballId);
        const rec = existing ? { ...existing, ...update } : { id: nextId('comm'), ...create };
        state.commentaries.set(where.ballId, rec);
        return { ...rec };
      }),
    },
    prediction: {
      findMany: vi.fn(async ({ where }: any = {}) =>
        state.predictions
          .filter(
            (p) =>
              (!where?.status || p.status === where.status) &&
              (!where?.matchId || p.matchId === where.matchId) &&
              (!where?.match?.source ||
                (p.matchSource ?? (p.matchId === 'demo' ? 'DEMO' : 'LIVE_API')) === where.match.source),
          )
          .map((p) => ({ user: { name: p.userName ?? 'Fan', email: p.userEmail ?? 'legit@fan.com' }, ...p })),
      ),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    cricketQuotaState: {
      findUnique: vi.fn(async ({ where }: any) => state.quota.get(where.provider) ?? null),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = state.quota.get(where.provider);
        const rec = existing ? { ...existing, ...update } : { ...create };
        state.quota.set(where.provider, rec);
        return { ...rec };
      }),
    },
  },
}));

import { createApp } from '../src/app.js';
import { signAuthToken } from '../src/services/auth/authService.js';
import { ApishCricketProvider, ApishProviderError } from '../src/services/cricketData/apishCricketProvider.js';
import { CricketDataOrgProvider } from '../src/services/cricketData/cricketDataOrgProvider.js';
import { cricketIngestionService } from '../src/services/cricketData/ingestionService.js';
import { SportmonksProvider } from '../src/services/cricketData/sportmonksProvider.js';
import { oversToLegalBalls, redactProviderSecrets } from '../src/services/cricketData/types.js';
import { simulateNextBall } from '../src/services/simulator/matchEngine.js';
import { wsHub } from '../src/websocket/wsHub.js';

describe('Phase 1 — Provider-Independent Real Cricket Data Layer', () => {
  beforeEach(() => {
    state.matches.clear();
    state.cycles.clear();
    state.innings.clear();
    state.players.clear();
    state.playerStats.clear();
    state.balls = [];
    state.commentaries.clear();
    state.predictions = [];
    state.quota.clear();
    state.wsBroadcasts = [];
    state.idSeq = 1;

    vi.spyOn(wsHub, 'broadcastBall').mockImplementation((evt) => {
      state.wsBroadcasts.push(evt);
    });
    vi.spyOn(wsHub, 'broadcastToMatch').mockImplementation((matchId, evt) => {
      state.wsBroadcasts.push({ matchId, ...evt });
    });
  });

  it('converts overs accurately and redacts provider secrets in errors', () => {
    expect(oversToLegalBalls('14.3')).toBe(87);
    expect(oversToLegalBalls(5.2)).toBe(32);
    expect(oversToLegalBalls('0.0')).toBe(0);

    const scrubbed = redactProviderSecrets(
      'Request failed for https://api.cricapi.com/v1/currentMatches?apikey=secret12345',
      ['secret12345'],
    );
    expect(scrubbed).not.toContain('secret12345');
  });

  it('normalizes CricketData.org match + scorecard payloads accurately', () => {
    const provider = new CricketDataOrgProvider('test-key');
    const normalized = provider.normalizeMatchPayload(
      {
        id: 'cric-999',
        name: 'India vs England, 2nd T20I',
        matchType: 't20',
        status: 'India need 24 runs in 12 balls',
        venue: 'Wankhede Stadium, Mumbai',
        teams: ['India', 'England'],
        score: [
          { r: 185, w: 6, o: 20, inning: 'England Inning 1' },
          { r: 162, w: 4, o: 18, inning: 'India Inning 1' },
        ],
        matchStarted: true,
        matchEnded: false,
      },
      [
        {
          inning: 'England Inning 1',
          batting: [{ batsman: { name: 'Jos Buttler' }, r: 72, b: 44, '4s': 6, '6s': 3, 'dismissal-text': 'b Bumrah' }],
          bowling: [{ bowler: { name: 'Jasprit Bumrah' }, o: 4, r: 26, w: 3, wd: 1, nb: 0 }],
        },
        {
          inning: 'India Inning 1',
          batting: [{ batsman: { name: 'Suryakumar Yadav' }, r: 58, b: 31, '4s': 5, '6s': 3, 'dismissal-text': 'not out' }],
          bowling: [{ bowler: { name: 'Jofra Archer' }, o: 3, r: 29, w: 1, wd: 0, nb: 0 }],
        },
      ],
    );

    expect(normalized).not.toBeNull();
    expect(normalized!.matchType).toBe('T20');
    expect(normalized!.venue).toBe('Wankhede Stadium, Mumbai');
    expect(normalized!.innings).toHaveLength(2);
    expect(normalized!.innings[1].target).toBe(186);
    expect(normalized!.innings[1].legalBalls).toBe(108);
    expect(normalized!.innings[1].batters[0].name).toBe('Suryakumar Yadav');
    expect(normalized!.innings[1].batters[0].isOut).toBe(false);
  });

  it('normalizes Sportmonks fixture + ball-by-ball payloads accurately', () => {
    const provider = new SportmonksProvider('sm-token');
    const normalized = provider.normalizeFixture({
      id: 55123,
      type: 'T20I',
      status: '2nd Innings',
      note: 'Australia need 12 runs',
      localteam_id: 1,
      visitorteam_id: 2,
      localteam: { id: 1, name: 'Australia' },
      visitorteam: { id: 2, name: 'New Zealand' },
      league: { name: 'Trans-Tasman T20' },
      venue: { name: 'MCG' },
      runs: [{ team_id: 1, inning: 1, score: 170, wickets: 5, overs: 20 }],
      batting: [{ scoreboard: 'S1', batsman: { fullname: 'Travis Head' }, score: 65, ball: 35, four_x: 7, six_x: 3, active: true }],
      bowling: [{ scoreboard: 'S1', bowler: { fullname: 'Trent Boult' }, overs: 4, runs: 32, wickets: 2, active: true }],
      balls: [
        {
          id: 901,
          scoreboard: 'S1',
          ball: 19.6,
          batsman: { fullname: 'Travis Head' },
          bowler: { fullname: 'Trent Boult' },
          score: { runs: 4, is_wicket: false, ball: true },
        },
      ],
    });

    expect(normalized).not.toBeNull();
    expect(normalized!.seriesName).toBe('Trans-Tasman T20');
    expect(normalized!.balls).toHaveLength(1);
    expect(normalized!.balls![0]).toMatchObject({
      over: 19,
      ball: 6,
      runs: 4,
      batter: 'Travis Head',
      bowler: 'Trent Boult',
    });
  });

  it('ingests live match idempotently, broadcasts WS updates, and blocks DEMO simulator on LIVE_API matches', async () => {
    const provider = new CricketDataOrgProvider('test-key');
    const normalized = provider.normalizeMatchPayload({
      id: 'ext-101',
      name: 'South Africa vs Pakistan',
      matchType: 'odi',
      status: 'South Africa 120/2 (22.3 ov)',
      teams: ['South Africa', 'Pakistan'],
      score: [{ r: 120, w: 2, o: 22.3, inning: 'South Africa Inning 1' }],
      matchStarted: true,
      matchEnded: false,
    })!;

    const internalId = await cricketIngestionService.ingestNormalizedMatch(normalized);
    expect(internalId).toBe('live_cricketdata_ext-101');
    expect(state.matches.get(internalId)).toMatchObject({
      source: 'LIVE_API',
      isSimulated: false,
      provider: 'cricketdata',
    });
    expect(state.balls).toHaveLength(0);
    expect(state.wsBroadcasts.some((e) => e.type === 'match_state' && e.matchId === internalId)).toBe(true);

    // Re-ingesting identical snapshot must not create duplicate balls or errors
    await cricketIngestionService.ingestNormalizedMatch(normalized);
    expect(state.balls).toHaveLength(0);

    // Attempting to run DEMO simulator on a LIVE_API match must be rejected
    await expect(simulateNextBall(internalId)).rejects.toThrow(/DEMO matches/i);
  });

  it('enforces RBAC on admin cricket sync & exposes safe public cricket status', async () => {
    const app = createApp();
    const pub = await request(app).get('/api/cricket/status');
    expect(pub.status).toBe(200);
    expect(pub.body).toHaveProperty('mode');
    expect(pub.body).not.toHaveProperty('CRICKET_API_KEY');

    const fanToken = signAuthToken({ id: 'f1', email: 'f@x.com', name: 'Fan', role: 'fan' });
    const fanSync = await request(app)
      .post('/api/admin/cricket/sync')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanSync.status).toBe(403);

    vi.spyOn(cricketIngestionService, 'syncLiveMatches').mockResolvedValueOnce({
      synced: 0,
      skipped: true,
      reason: 'mocked in unit test',
    });

    const adminToken = signAuthToken({ id: 'a1', email: 'a@x.com', name: 'Admin', role: 'admin' });
    const adminSync = await request(app)
      .post('/api/admin/cricket/sync')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSync.status).toBe(200);
    expect(adminSync.body.result.skipped).toBe(true);
  });

  it('normalizes UPCOMING and multi-team inning labels accurately and avoids fabricating balls for COMPLETED matches', async () => {
    const provider = new CricketDataOrgProvider('test-key');

    const upcoming = provider.normalizeMatchPayload({
      id: 'upc-1',
      name: 'Indonesia Women vs Philippines Women, 1st T20I',
      matchType: 't20',
      status: 'Match not started',
      venue: 'Udayana Cricket Ground, Bali',
      teams: ['Indonesia Women', 'Philippines Women'],
      matchStarted: false,
      matchEnded: false,
    });
    expect(upcoming?.matchStatus).toBe('UPCOMING');
    expect(upcoming?.innings).toHaveLength(0);

    const completed = provider.normalizeMatchPayload({
      id: 'cmp-1',
      name: 'Thailand vs Uzbekistan, 4th T20I',
      matchType: 't20',
      status: 'Thailand won by 5 wkts',
      teams: ['Thailand', 'Uzbekistan'],
      score: [
        { r: 130, w: 3, o: 20, inning: 'uzbekistan Inning 1' },
        { r: 133, w: 5, o: 14.2, inning: 'Thailand,Uzbekistan Inning 1' },
      ],
      matchStarted: true,
      matchEnded: true,
    })!;
    expect(completed.matchStatus).toBe('COMPLETED');
    expect(completed.innings[0].battingTeam).toBe('Uzbekistan');
    expect(completed.innings[1].battingTeam).toBe('Thailand');

    // Completed match without explicit balls must NOT fabricate a single-ball 130-run delivery
    const id = await cricketIngestionService.ingestNormalizedMatch(completed);
    expect(state.matches.get(id)?.status).toBe('COMPLETED');
    expect(state.balls).toHaveLength(0);

    // Day-1 stumps live Test match (score present even with matchStarted=false) normalizes as LIVE
    const ausNz = provider.normalizeMatchPayload({
      id: 'aus-nz-test',
      name: 'Australia vs New Zealand, 3rd Test',
      matchType: 'test',
      status: 'Day 1: Stumps - New Zealand opt to bowl',
      venue: 'Melbourne Cricket Ground, Melbourne',
      teams: ['Australia', 'New Zealand'],
      score: [{ r: 81, w: 3, o: 29, inning: 'Australia Inning 1' }],
      matchStarted: false,
      matchEnded: false,
    });
    expect(ausNz?.matchStatus).toBe('LIVE');
    expect(ausNz?.matchType).toBe('TEST');
    expect(ausNz?.innings[0].totalRuns).toBe(81);
  });

  it('normalizes 1-hit /cricScore live payloads accurately and respects persisted daily quota exhaustion without API calls', async () => {
    const provider = new CricketDataOrgProvider('test-key');
    const sydneyLive = provider.normalizeCricScoreItem({
      id: '367da571-b359-46b1-a429-a22d10786eb4',
      matchType: 't20',
      status: 'Sydney Sixers opt to bat',
      ms: 'live',
      t1: 'Sydney Sixers [SYS]',
      t2: 'Brisbane Heat [BRH]',
      t1s: '0/1 (1)',
      t2s: '',
      series: 'Big Bash League 2026-27',
    });

    expect(sydneyLive).not.toBeNull();
    expect(sydneyLive!.teamA).toBe('Sydney Sixers');
    expect(sydneyLive!.teamB).toBe('Brisbane Heat');
    expect(sydneyLive!.matchStatus).toBe('LIVE');
    expect(sydneyLive!.innings[0]).toMatchObject({
      totalRuns: 0,
      totalWickets: 1,
      legalBalls: 6,
    });

    // Ingesting update broadcasts match_state over WebSocket
    const internalId = await cricketIngestionService.ingestNormalizedMatch(sydneyLive!);
    expect(state.wsBroadcasts.some((e) => e.type === 'match_state' && e.matchId === internalId)).toBe(true);

    // Persisted exhausted quota in DB must skip external provider without invoking fetchLiveScoreUpdates
    const today = new Date().toISOString().slice(0, 10);
    state.quota.set('cricketdata', {
      provider: 'cricketdata',
      dateUtc: today,
      hitsUsedToday: 98,
      providerHitsToday: 98,
      providerHitsLimit: 100,
      lastSyncedAt: new Date('2026-12-26T07:07:40.098Z'),
      lastError: null,
    });

    const fakeFetch = vi.fn();
    const fakeProvider = {
      name: 'cricketdata' as const,
      isConfigured: () => true,
      fetchCurrentMatches: fakeFetch,
      fetchLiveScoreUpdates: fakeFetch,
      fetchMatchDetail: fakeFetch,
    };

    await cricketIngestionService.hydrateQuotaStateFromDb(fakeProvider);
    const syncRes = await cricketIngestionService.syncLiveMatches({ providerOverride: fakeProvider });
    expect(syncRes.skipped).toBe(true);
    expect(syncRes.reason).toMatch(/Daily CricketData\.org API limit reached/i);
    expect(fakeFetch).not.toHaveBeenCalled();

    const status = cricketIngestionService.getStatus(fakeProvider);
    expect(status.quotaExhausted).toBe(true);
    expect(status.pollMode).toBe('paused_quota');
  });

  it('normalizes API.SH list, match detail, scorecard, commentary, and .6 overs while redacting x-api-key', async () => {
    expect(oversToLegalBalls('19.6')).toBe(120);
    expect(oversToLegalBalls('28.6')).toBe(174);
    expect(redactProviderSecrets('header x-api-key=ash_secret_999', ['ash_secret_999'])).not.toContain(
      'ash_secret_999',
    );

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/account')) {
        return new Response(
          JSON.stringify({
            success: true,
            credits: { total: 996, free: 1000 },
            spend: { today: 4, this_month: 4 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/matches?status=live')) {
        return new Response(
          JSON.stringify({
            count: 2,
            matches: [
              {
                match_id: 167511,
                series_name: 'Big Bash League 2026-27',
                format: 'T20',
                state: 'In Progress',
                status: 'Brisbane Heat need 136 runs in 90 balls',
                venue: { ground: 'SCG', city: 'Sydney', country: 'Australia' },
                team1: {
                  id: 10,
                  name: 'Sydney Sixers',
                  image: 'https://cdn.example/sys.png',
                  innings: [{ innings_id: 1, runs: 169, wickets: 7, overs: 19.6 }],
                },
                team2: {
                  id: 20,
                  name: 'Brisbane Heat',
                  image: 'https://cdn.example/brh.png',
                  innings: [{ innings_id: 2, runs: 34, wickets: 2, overs: 4.6 }],
                },
              },
              {
                match_id: 151239,
                series_name: 'Trans-Tasman Test 2026-27',
                format: 'TEST',
                state: 'Stumps',
                status: 'Day 1: Stumps',
                team1: {
                  id: 1,
                  name: 'Australia',
                  innings: [{ innings_id: 1, runs: 81, wickets: 3, overs: 28.6 }],
                },
                team2: { id: 2, name: 'New Zealand', innings: [] },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/match?match_id=167511')) {
        return new Response(
          JSON.stringify({
            match_id: 167511,
            format: 'T20',
            state: 'In Progress',
            status: 'Brisbane Heat need 136 runs',
            series_name: 'Big Bash League 2026-27',
            toss: { winner_name: 'Sydney Sixers', decision: 'bat' },
            team1: { id: 10, name: 'Sydney Sixers', image: 'https://cdn.example/sys.png' },
            team2: { id: 20, name: 'Brisbane Heat', image: 'https://cdn.example/brh.png' },
            venue: { ground: 'SCG', city: 'Sydney', country: 'Australia' },
            mini_score: {
              innings_id: 2,
              batting_team: { id: 20, name: 'Brisbane Heat', score: 34, wickets: 2 },
              overs: 4.6,
              target: 170,
              striker: { id: 101, name: 'Colin Munro', runs: 14, balls: 10, fours: 1, sixes: 1 },
              non_striker: { id: 102, name: 'Max Bryant', runs: 9, balls: 7, fours: 1, sixes: 0 },
              bowler: { id: 201, name: 'Sean Abbott', overs: 1.6, runs: 12, wickets: 1, wides: 1, no_balls: 0 },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/scorecard?match_id=167511')) {
        return new Response(
          JSON.stringify({
            match_id: 167511,
            innings: [
              {
                innings_id: 1,
                batting_team: { id: 10, name: 'Sydney Sixers' },
                bowling_team: { id: 20, name: 'Brisbane Heat' },
                score: 169,
                wickets: 7,
                overs: 19.6,
                batting: [{ name: 'Steve Smith', runs: 64, balls: 39, fours: 6, sixes: 2, dismissal: 'c Bartlett b Neser' }],
                bowling: [{ name: 'Michael Neser', overs: 4, runs: 28, wickets: 3, wides: 0, no_balls: 0 }],
              },
              {
                innings_id: 2,
                batting_team: { id: 20, name: 'Brisbane Heat' },
                bowling_team: { id: 10, name: 'Sydney Sixers' },
                score: 34,
                wickets: 2,
                overs: 4.6,
                batting: [{ name: 'Colin Munro', runs: 14, balls: 10, fours: 1, sixes: 1, dismissal: null }],
                bowling: [{ name: 'Sean Abbott', overs: 1.6, runs: 12, wickets: 1, wides: 1, no_balls: 0 }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/commentary?match_id=167511')) {
        return new Response(
          JSON.stringify({
            match_id: 167511,
            items: [
              { type: 'over-separator', innings_id: 2, over: 5, timestamp: 1700000099, text: 'End of over 5' },
              {
                type: 'commentary',
                innings_id: 2,
                over: 4.6,
                timestamp: 1700000050,
                text: 'Abbott to Colin Munro, SIX, lofted over long-on!',
                events: ['SIX'],
                batter: { name: 'Colin Munro' },
                bowler: { name: 'Sean Abbott' },
              },
              {
                type: 'commentary',
                innings_id: 2,
                over: 4.5,
                timestamp: 1700000010,
                text: 'Abbott to Colin Munro, wide, down leg side',
                events: ['WIDE'],
                batter: { name: 'Colin Munro' },
                bowler: { name: 'Sean Abbott' },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('Unauthorized', { status: 401 });
    });

    const provider = new ApishCricketProvider('ash_secret_999', 'https://api.api.sh', mockFetch as typeof fetch);
    const bal = await provider.fetchAccountBalance();
    expect(bal.creditsRemaining).toBe(996);

    const listRes = await provider.fetchCurrentMatches();
    expect(listRes.hitsConsumed).toBe(1);
    expect(listRes.matches).toHaveLength(2);
    expect(listRes.matches[0]).toMatchObject({
      externalMatchId: '167511',
      matchStatus: 'LIVE',
      isActivelyPlaying: true,
      teamALogo: 'https://cdn.example/sys.png',
    });
    expect(listRes.matches[0].innings[0].legalBalls).toBe(120);
    expect(listRes.matches[1].isActivelyPlaying).toBe(false);
    expect(listRes.matches[1].innings[0].legalBalls).toBe(174);

    const detailRes = await provider.fetchMatchDetail('167511');
    expect(detailRes.hitsConsumed).toBe(3);
    expect(detailRes.match!.tossText).toContain('Sydney Sixers won the toss');
    expect(detailRes.match!.bbbEnabled).toBe(true);
    expect(detailRes.match!.balls).toHaveLength(2);
    // Ordered chronologically by timestamp asc: 4.5 wide then 4.6 six
    expect(detailRes.match!.balls![0]).toMatchObject({
      over: 4,
      ball: 5,
      isLegal: false,
      extraType: 'WIDE',
      extras: 1,
    });
    expect(detailRes.match!.balls![1]).toMatchObject({
      over: 4,
      ball: 6,
      isLegal: true,
      runs: 6,
    });

    await expect(provider.fetchCurrentMatches({ remainingDailyBudget: 1 })).resolves.toBeDefined();
    const unauthFetch = vi.fn(async () => new Response(JSON.stringify({ error: 'Invalid x-api-key ash_secret_999' }), { status: 401 }));
    const badProv = new ApishCricketProvider('ash_secret_999', 'https://api.api.sh', unauthFetch as typeof fetch);
    await expect(badProv.fetchLiveScoreUpdates()).rejects.toBeInstanceOf(ApishProviderError);
  });

  it('auto-fails over from exhausted CricketData to API.SH, deduplicates across providers, and keeps credits admin-only', async () => {
    // 1. Existing stale CricketData match row in DB
    state.matches.set('live_cricketdata_367da571-b359-46b1-a429-a22d10786eb4', {
      id: 'live_cricketdata_367da571-b359-46b1-a429-a22d10786eb4',
      teamA: 'Sydney Sixers',
      teamB: 'Brisbane Heat',
      status: 'LIVE',
      source: 'LIVE_API',
      isSimulated: false,
      provider: 'cricketdata',
      externalMatchId: '367da571-b359-46b1-a429-a22d10786eb4',
      matchType: 'T20',
      currentSequence: 0,
      currentInnings: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const today = new Date().toISOString().slice(0, 10);
    state.quota.set('cricketdata', {
      provider: 'cricketdata',
      dateUtc: today,
      hitsUsedToday: 98,
      providerHitsToday: 98,
      providerHitsLimit: 100,
    });
    state.quota.set('apish', {
      provider: 'apish',
      dateUtc: today,
      hitsUsedToday: 4,
      creditsRemaining: 996,
      creditsTotalLimit: 1000,
    });

    const cdFetch = vi.fn();
    const mockCd = {
      name: 'cricketdata' as const,
      isConfigured: () => true,
      fetchCurrentMatches: cdFetch,
      fetchLiveScoreUpdates: cdFetch,
      fetchMatchDetail: cdFetch,
    };

    const mockApish = {
      name: 'apish' as const,
      isConfigured: () => true,
      fetchCurrentMatches: vi.fn(async () => ({
        hitsConsumed: 1,
        matches: [
          {
            externalMatchId: '167511',
            provider: 'apish' as const,
            name: 'Sydney Sixers vs Brisbane Heat',
            teamA: 'Sydney Sixers',
            teamB: 'Brisbane Heat',
            teamALogo: 'https://cdn.example/sys.png',
            tossText: 'Sydney Sixers won the toss and elected to bat',
            matchType: 'T20',
            seriesName: 'Big Bash League 2026-27',
            venue: 'SCG, Sydney',
            statusText: 'Brisbane Heat need 136 runs',
            matchStatus: 'LIVE' as const,
            isActivelyPlaying: true,
            innings: [
              {
                inningsNumber: 1,
                battingTeam: 'Sydney Sixers',
                bowlingTeam: 'Brisbane Heat',
                totalRuns: 169,
                totalWickets: 7,
                legalBalls: 120,
                target: null,
                status: 'COMPLETED' as const,
                batters: [],
                bowlers: [],
              },
              {
                inningsNumber: 2,
                battingTeam: 'Brisbane Heat',
                bowlingTeam: 'Sydney Sixers',
                totalRuns: 34,
                totalWickets: 2,
                legalBalls: 30,
                target: 170,
                status: 'LIVE' as const,
                batters: [],
                bowlers: [],
              },
            ],
            balls: [
              {
                externalBallKey: 'apish:167511:2:4.6:1700000050',
                innings: 2,
                over: 4,
                ball: 6,
                batter: 'Colin Munro',
                bowler: 'Sean Abbott',
                runs: 6,
                extras: 0,
                extraType: 'NONE' as const,
                isWicket: false,
                wicketType: 'NONE' as const,
                isLegal: true,
                commentaryText: 'Abbott to Colin Munro, SIX!',
              },
            ],
          },
        ],
      })),
      fetchLiveScoreUpdates: vi.fn(async () => ({ hitsConsumed: 1, matches: [] })),
      fetchMatchDetail: vi.fn(async () => ({ hitsConsumed: 0, match: null })),
    };

    const syncRes = await cricketIngestionService.syncLiveMatches({
      forceFullDiscovery: true,
      providersOverride: [mockCd, mockApish],
    });
    expect(syncRes.skipped).toBe(false);
    expect(syncRes.synced).toBe(1);
    expect(cdFetch).not.toHaveBeenCalled();
    expect(mockApish.fetchCurrentMatches).toHaveBeenCalledTimes(1);

    // Must update existing row in place rather than duplicating Sydney Sixers vs Brisbane Heat
    expect(state.matches.size).toBe(1);
    const mergedRow = state.matches.get('live_cricketdata_367da571-b359-46b1-a429-a22d10786eb4');
    expect(mergedRow.provider).toBe('apish');
    expect(mergedRow.externalMatchId).toBe('167511');
    expect(mergedRow.providerIds).toMatchObject({
      cricketdata: '367da571-b359-46b1-a429-a22d10786eb4',
      apish: '167511',
    });
    expect(state.commentaries.size).toBe(1);

    const statusObj = cricketIngestionService.getStatus(undefined, [mockCd, mockApish]);
    expect(statusObj.activeProvider).toBe('apish');
    expect(statusObj.fallbackActive).toBe(true);
    expect(statusObj.quotaExhausted).toBe(false);

    // Public /api/cricket/status must NOT expose detailed API credit counts
    const app = createApp();
    const pubStatus = await request(app).get('/api/cricket/status');
    expect(pubStatus.status).toBe(200);
    expect(pubStatus.body).not.toHaveProperty('creditsRemaining');
    expect(pubStatus.body).not.toHaveProperty('hitsUsedToday');

    // Admin /api/admin/cricket/status requires admin role and returns status payload
    const fanToken = signAuthToken({ id: 'f1', email: 'f@x.com', name: 'Fan', role: 'fan' });
    const fanAdminRes = await request(app)
      .get('/api/admin/cricket/status')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanAdminRes.status).toBe(403);

    const adminToken = signAuthToken({ id: 'a1', email: 'a@x.com', name: 'Admin', role: 'admin' });
    const adminRes = await request(app)
      .get('/api/admin/cricket/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.status).toHaveProperty('creditsRemaining');

    // Low-cost survival mode continues at 45 remaining credits (> floor 15), then stops below 15
    state.quota.set('apish', {
      provider: 'apish',
      dateUtc: today,
      hitsUsedToday: 955,
      creditsRemaining: 45,
      creditsTotalLimit: 1000,
    });
    await cricketIngestionService.hydrateQuotaStateFromDb(undefined, [mockCd, mockApish]);
    const allowRes = await cricketIngestionService.syncLiveMatches({
      providersOverride: [mockCd, mockApish],
    });
    expect(allowRes.skipped).toBe(false);

    state.quota.set('apish', {
      provider: 'apish',
      dateUtc: today,
      hitsUsedToday: 988,
      creditsRemaining: 12,
      creditsTotalLimit: 1000,
    });
    await cricketIngestionService.hydrateQuotaStateFromDb(undefined, [mockCd, mockApish]);
    const stopRes = await cricketIngestionService.syncLiveMatches({
      providersOverride: [mockCd, mockApish],
    });
    expect(stopRes.skipped).toBe(true);
    expect(stopRes.reason).toMatch(/credit ceiling reached/i);
  });

  it('parses quick /match, complete /scorecard (extras, FOW, partnerships, yetToBat, winProb), and /squads without overwriting fresher data', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/cricbuzz/v1/match?match_id=169771')) {
        return new Response(
          JSON.stringify({
            match_id: 169771,
            format: 'T20',
            state: 'In Progress',
            status: 'India Women opt to bowl',
            team1: { id: 260, name: 'South Africa Women' },
            team2: { id: 97, name: 'India Women' },
            mini_score: {
              innings_id: 1,
              batting_team: { id: 260, name: 'South Africa Women', score: 119, wickets: 3 },
              overs: 13.1,
              striker: { name: 'Annerie Dercksen', runs: 40, balls: 24, fours: 1, sixes: 4, dots: 8, minutes: 30 },
              non_striker: { name: 'Tazmin Brits', runs: 45, balls: 34, fours: 5, sixes: 2, dots: 16, minutes: 59 },
              bowler: { name: 'Prema Rawat', overs: 2.1, maidens: 0, runs: 14, wickets: 0, no_balls: 0, wides: 0 },
              other_bowler: { name: 'Shafali Verma', overs: 1, maidens: 0, runs: 15, wickets: 0, no_balls: 0, wides: 0 },
              partnership: { runs: 76, balls: 44 },
              last_wicket: 'Marizanne Kapp run out 5(3) - 43/3 in 5.5 ov.',
              recent_overs: '... 2 0 1 0 6 | 6 6 1 0 1 1 | 0',
              innings_scores: [{ innings_id: 1, team_id: 260, team: 'RSAW', score: 119, wickets: 3, overs: 13.1 }],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/scorecard?match_id=169771')) {
        return new Response(
          JSON.stringify({
            match_id: 169771,
            win_probability: {
              team1: { name: 'South Africa Women', percent: 59 },
              team2: { name: 'India Women', percent: 41 },
              drawTiePercent: 0,
            },
            innings: [
              {
                innings_id: 1,
                batting_team: { id: 260, name: 'South Africa Women' },
                bowling_team: { id: 97, name: 'India Women' },
                score: 119,
                wickets: 3,
                overs: 13.1,
                extras: { total: 5, byes: 3, leg_byes: 0, wides: 2, no_balls: 0, penalty: 0 },
                fall_of_wickets: [{ wicket: 1, name: 'Laura Wolvaardt', score: 0, over: 0.2 }],
                partnerships: [
                  {
                    batter1: { name: 'Annerie Dercksen', runs: 40, balls: 24 },
                    batter2: { name: 'Tazmin Brits', runs: 32, balls: 20 },
                    runs: 76,
                    balls: 44,
                  },
                ],
                powerplays: [{ type: 'Mandatory', from_over: 0.1, to_over: 6, runs: 47 }],
                batting: [
                  { name: 'Laura Wolvaardt', captain: true, keeper: false, runs: 0, balls: 2, fours: 0, sixes: 0, dismissal: 'b Renuka Singh', did_not_bat: false },
                  { name: 'Tazmin Brits', runs: 45, balls: 34, fours: 5, sixes: 2, dismissal: 'batting', did_not_bat: false },
                  { name: 'Annerie Dercksen', runs: 40, balls: 24, fours: 1, sixes: 4, dismissal: 'batting', did_not_bat: false },
                  { name: 'Sinalo Jafta', captain: false, keeper: true, runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: null, did_not_bat: true },
                ],
                bowling: [
                  { name: 'Prema Rawat', overs: 2.1, maidens: 0, runs: 14, wickets: 0, wides: 0, no_balls: 0 },
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/commentary?match_id=169771')) {
        return new Response(JSON.stringify({ match_id: 169771, items: [] }), { status: 200 });
      }
      if (url.includes('/cricbuzz/v1/squads?match_id=169771')) {
        return new Response(
          JSON.stringify({
            match_id: 169771,
            teams: [
              {
                id: 260,
                name: 'South Africa Women',
                players: {
                  playing_xi: [{ name: 'Laura Wolvaardt', role: 'Batter', captain: true, keeper: false }],
                },
              },
              {
                id: 97,
                name: 'India Women',
                players: {
                  playing_xi: [{ name: 'Harmanpreet Kaur', role: 'Batter', captain: true, keeper: false }],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });

    const provider = new ApishCricketProvider('ash_test', 'https://api.api.sh', mockFetch as typeof fetch);

    // 1. Quick 1-credit summary
    const quick = await provider.fetchQuickMatchSummary('169771');
    expect(quick.hitsConsumed).toBe(1);
    expect(quick.match!.detailLevel).toBe('quick');
    expect(quick.match!.innings[0].partnershipRuns).toBe(76);
    expect(quick.match!.innings[0].lastWicketText).toContain('Marizanne Kapp');
    expect(quick.match!.otherBowlerName).toBe('Shafali Verma');

    // 2. Full detail + squads
    const full = await provider.fetchMatchDetail('169771', { includeSquads: true });
    expect(full.hitsConsumed).toBe(4);
    expect(full.match!.winProbability?.team1Percent).toBe(59);
    expect(full.match!.playingXi?.teamA[0].isCaptain).toBe(true);
    expect(full.match!.innings[0].extrasDetail).toMatchObject({ total: 5, byes: 3, wides: 2 });
    expect(full.match!.innings[0].fallOfWickets).toHaveLength(1);
    expect(full.match!.innings[0].partnerships).toHaveLength(1);
    expect(full.match!.innings[0].yetToBat).toEqual([{ name: 'Sinalo Jafta', isCaptain: false, isKeeper: true }]);

    // Ingest full detail
    const id = await cricketIngestionService.ingestNormalizedMatch(full.match!);
    const storedInn = state.innings.get(`${Array.from(state.cycles.values())[0].id}:1`);
    expect(storedInn.totalRuns).toBe(119);
    expect(storedInn.fallOfWickets).toHaveLength(1);

    // 3. Stale/older response must NEVER overwrite newer verified score (119/3 in 79 balls vs 105/2 in 70 balls)
    await cricketIngestionService.ingestNormalizedMatch({
      ...full.match!,
      provider: 'cricketdata',
      externalMatchId: 'cd-stale-169771',
      innings: [{ ...full.match!.innings[0], totalRuns: 105, totalWickets: 2, legalBalls: 70 }],
    });
    const afterStaleInn = state.innings.get(`${Array.from(state.cycles.values())[0].id}:1`);
    expect(afterStaleInn.totalRuns).toBe(119);
    expect(afterStaleInn.legalBalls).toBe(79);

    // 4. Quick live update (125/3 in 80 balls) updates runs & preserves full scorecard FOW/extras/partnerships
    await cricketIngestionService.ingestNormalizedMatch({
      ...quick.match!,
      innings: [{ ...quick.match!.innings[0], totalRuns: 125, legalBalls: 80 }],
    });
    const afterQuickInn = state.innings.get(`${Array.from(state.cycles.values())[0].id}:1`);
    expect(afterQuickInn.totalRuns).toBe(125);
    expect(afterQuickInn.fallOfWickets).toHaveLength(1);
    expect(afterQuickInn.extrasDetail.total).toBe(5);
    expect(state.matches.get(id).playingXi).toBeTruthy();

    // 5. Upstream complete=true during 'Innings Break' must classify as LIVE (not COMPLETED)
    const breakFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          match_id: 169771,
          format: 'T20',
          complete: true,
          state: 'Innings Break',
          status: 'Innings Break',
          team1: { id: 260, name: 'South Africa Women' },
          team2: { id: 97, name: 'India Women' },
          mini_score: { innings_id: 1, batting_team: { id: 260, score: 157, wickets: 9 }, overs: 20 },
        }),
        { status: 200 },
      ),
    );
    const breakProvider = new ApishCricketProvider('ash_test', 'https://api.api.sh', breakFetch as typeof fetch);
    const breakRes = await breakProvider.fetchQuickMatchSummary('169771');
    expect(breakRes.match!.matchStatus).toBe('LIVE');
    expect(breakRes.match!.isActivelyPlaying).toBe(false);
    expect(breakRes.match!.isBreakOrDelayed).toBe(true);
  });

  it('classifies completed chases as COMPLETED, filters analytics strictly to verified balls, and enforces /api/admin/dashboard RBAC', async () => {
    const { computeMatchAnalytics } = await import('../src/services/match/cricketAnalyticsService.js');

    // Completed chase guard: target 186 reached cleanly in 2nd innings -> COMPLETED
    const provider = new CricketDataOrgProvider('test-key');
    const chaseDone = provider.normalizeMatchPayload({
      id: 'cric-chase-done',
      name: 'India vs England, 3rd T20I',
      matchType: 't20',
      status: 'India won by 6 wickets',
      teams: ['India', 'England'],
      score: [
        { r: 185, w: 6, o: 20, inning: 'England Inning 1' },
        { r: 188, w: 4, o: 19.1, inning: 'India Inning 2' },
      ],
      matchStarted: true,
      matchEnded: false,
    })!;
    expect(chaseDone.matchStatus).toBe('COMPLETED');

    // Analytics marks win probability estimate unavailable when < 12 legal balls exist
    const earlyAnalytics = computeMatchAnalytics({
      matchType: 'T20',
      teamA: 'India',
      teamB: 'England',
      matchStatus: 'LIVE',
      inningsList: [
        {
          id: 'inn1',
          inningsNumber: 1,
          battingTeam: 'India',
          bowlingTeam: 'England',
          totalRuns: 10,
          totalWickets: 0,
          legalBalls: 6,
          target: null,
          status: 'LIVE',
        },
      ],
      stats: [],
      verifiedBalls: [
        { innings: 1, over: 0, runs: 4, extras: 0, extraType: 'NONE', isWicket: false, isLegal: true },
        { innings: 1, over: 0, runs: 6, extras: 0, extraType: 'NONE', isWicket: false, isLegal: true },
      ],
    });
    expect(earlyAnalytics.winProbabilityEstimate.available).toBe(false);
    expect(earlyAnalytics.boundaryBreakdown!.fours).toBe(1);
    expect(earlyAnalytics.boundaryBreakdown!.sixes).toBe(1);

    // Analytics produces a documented Win Probability estimate in 2nd innings >= 12 legal balls
    const chaseAnalytics = computeMatchAnalytics({
      matchType: 'T20',
      teamA: 'India',
      teamB: 'England',
      matchStatus: 'LIVE',
      inningsList: [
        {
          id: 'inn1',
          inningsNumber: 1,
          battingTeam: 'England',
          bowlingTeam: 'India',
          totalRuns: 160,
          totalWickets: 6,
          legalBalls: 120,
          target: null,
          status: 'COMPLETED',
        },
        {
          id: 'inn2',
          inningsNumber: 2,
          battingTeam: 'India',
          bowlingTeam: 'England',
          totalRuns: 95,
          totalWickets: 2,
          legalBalls: 60,
          target: 161,
          status: 'LIVE',
        },
      ],
      stats: [],
      verifiedBalls: [],
    });
    expect(chaseAnalytics.winProbabilityEstimate.available).toBe(true);
    expect(chaseAnalytics.winProbabilityEstimate.isEstimate).toBe(true);
    expect(
      Math.round(
        (chaseAnalytics.winProbabilityEstimate.team1Percent ?? 0) +
          (chaseAnalytics.winProbabilityEstimate.team2Percent ?? 0) +
          (chaseAnalytics.winProbabilityEstimate.drawPercent ?? 0),
      ),
    ).toBe(100);

    // Populate predictions for global leaderboard test (including automated test account filtering + real/demo separation)
    state.predictions.push(
      { userId: 'u_test1', userName: 'Smoke Fan', userEmail: 'smoke_123@example.com', status: 'SETTLED', points: 99, bucket: '6-10', actualBucket: '6-10', matchId: 'demo', matchSource: 'DEMO' },
      { userId: 'u_test2', userName: 'E2E Fan', userEmail: 'e2e_fan@example.com', status: 'SETTLED', points: 88, bucket: '6-10', actualBucket: '6-10', matchId: 'live_apish_1', matchSource: 'LIVE_API' },
      { userId: 'u1', userName: 'Arjun', userEmail: 'arjun@krikbuzz.live', status: 'SETTLED', points: 10, bucket: '6-10', actualBucket: '6-10', matchId: 'demo', matchSource: 'DEMO' },
      { userId: 'u2', userName: 'Maya', userEmail: 'maya@krikbuzz.live', status: 'SETTLED', points: 3, bucket: '0-5', actualBucket: '6-10', matchId: 'live_apish_1', matchSource: 'LIVE_API' },
    );

    const app = createApp();
    const unauthDash = await request(app).get('/api/admin/dashboard');
    expect(unauthDash.status).toBe(401);

    const fanToken = signAuthToken({ id: 'u1', email: 'fan@x.com', name: 'Arjun', role: 'fan' });
    const fanDash = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanDash.status).toBe(403);

    const adminToken = signAuthToken({ id: 'a1', email: 'admin@x.com', name: 'Admin', role: 'admin' });
    const adminDash = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body).toHaveProperty('database.status', 'connected');
    expect(adminDash.body).toHaveProperty('websocket.totalClients');
    expect(adminDash.body).toHaveProperty('ai.model');
    expect(JSON.stringify(adminDash.body)).not.toContain('ash_test');

    const globalLbRes = await request(app).get('/api/leaderboard');
    expect(globalLbRes.status).toBe(200);
    expect(globalLbRes.body.leaderboard.some((r: any) => r.name === 'Smoke Fan' || r.name === 'E2E Fan')).toBe(false);
    expect(globalLbRes.body.leaderboard[0]).toMatchObject({ name: 'Arjun', totalPoints: 10, rank: 1 });
    expect(globalLbRes.body.realLeaderboard[0]).toMatchObject({ name: 'Maya', totalPoints: 3, rank: 1 });
    expect(globalLbRes.body.demoLeaderboard[0]).toMatchObject({ name: 'Arjun', totalPoints: 10, rank: 1 });
  });

  it('deduplicates crease batters, preserves battingOrder on quick updates, and computes analytics history series', async () => {
    const { computeMatchAnalytics } = await import('../src/services/match/cricketAnalyticsService.js');

    // Quick update with lagging mini_score (duplicate/dismissed Harmanpreet) must deduplicate & guard crease
    const dupFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          match_id: 222222,
          format: 'T20',
          state: 'In Progress',
          status: 'India Women batting',
          team1: { id: 1, name: 'South Africa Women' },
          team2: { id: 2, name: 'India Women' },
          mini_score: {
            innings_id: 1,
            batting_team: { id: 2, name: 'India Women', score: 80, wickets: 3 },
            striker: { id: 901, name: 'Shafali Verma*', runs: 30, balls: 20 },
            non_striker: { id: 901, name: 'Shafali Verma', runs: 30, balls: 20 },
            last_wicket: 'Harmanpreet Kaur c Tryon b Kapp 34(22) - 77/3 in 9.4 ov',
            overs: 10.0,
          },
        }),
        { status: 200 },
      ),
    );
    const provider = new ApishCricketProvider('ash_test', 'https://api.api.sh', dupFetch as typeof fetch);
    const quick = await provider.fetchQuickMatchSummary('222222');
    expect(quick.match!.innings[0].batters).toHaveLength(1);
    expect(quick.match!.innings[0].batters[0].name).toBe('Shafali Verma');
    expect(quick.match!.innings[0].batters[0].battingOrder).toBeUndefined();

    // Verify full analytics history computation across 3 completed overs
    const histAnalytics = computeMatchAnalytics({
      matchType: 'T20',
      teamA: 'South Africa Women',
      teamB: 'India Women',
      matchStatus: 'LIVE',
      inningsList: [
        {
          id: 'inn_a',
          inningsNumber: 1,
          battingTeam: 'India Women',
          bowlingTeam: 'South Africa Women',
          totalRuns: 30,
          totalWickets: 1,
          legalBalls: 18,
          target: null,
          status: 'LIVE',
          fallOfWickets: [{ wicket: 1, name: 'Smriti Mandhana', score: 15, over: '1.4' }],
          partnerships: [{ batter1Name: 'Smriti Mandhana', batter1Runs: 8, batter1Balls: 6, batter2Name: 'Shafali Verma', batter2Runs: 7, batter2Balls: 4, runs: 15, balls: 10 }],
        },
      ],
      stats: [],
      verifiedBalls: [
        { innings: 1, over: 0, runs: 8, extras: 0, extraType: 'NONE', isWicket: false, isLegal: true },
        { innings: 1, over: 1, runs: 7, extras: 0, extraType: 'NONE', isWicket: true, isLegal: true },
        { innings: 1, over: 2, runs: 15, extras: 0, extraType: 'NONE', isWicket: false, isLegal: true },
      ],
    });
    expect(histAnalytics.winProbabilityHistory.length).toBeGreaterThanOrEqual(2);
    expect(histAnalytics.momentumSeries).toHaveLength(3);
    expect(histAnalytics.wicketsTimeline).toHaveLength(1);
    expect(histAnalytics.partnershipsBreakdown).toHaveLength(1);
  });

  it('classifies all 6 lifecycle states, converts UTC to IST accurately, guards status regressions, deduplicates cross-provider fixtures without colliding doubleheaders, and invalidates cache', async () => {
    const { classifyCricketLifecycle } = await import('../src/services/cricketData/types.js');
    const {
      parseProviderUtcDate,
      formatUtcToIst,
      isScheduledStartOverdue,
    } = await import('../src/utils/dateTime.js');
    const { listMatches, invalidateMatchCache } = await import('../src/services/match/matchService.js');

    // 1. Lifecycle classification across all 6 statuses + Super Over edge case
    expect(
      classifyCricketLifecycle({
        state: 'Complete',
        statusText: 'India won by 17 runs',
        hasScores: true,
      }).matchStatus,
    ).toBe('COMPLETED');

    expect(
      classifyCricketLifecycle({
        state: 'In Progress',
        statusText: 'Match tied - Super over in progress between Nepal and UAE',
        hasScores: true,
      }).matchStatus,
    ).toBe('LIVE');

    expect(
      classifyCricketLifecycle({
        state: 'Abandon',
        statusText: 'Match abandoned due to persistent rain',
        hasScores: false,
      }).matchStatus,
    ).toBe('ABANDONED');

    expect(
      classifyCricketLifecycle({
        state: 'Postponed',
        statusText: 'Match postponed to tomorrow',
        hasScores: false,
      }).matchStatus,
    ).toBe('POSTPONED');

    expect(
      classifyCricketLifecycle({
        state: 'Delay',
        statusText: 'Play delayed due to wet outfield',
        hasScores: false,
      }).matchStatus,
    ).toBe('DELAYED');

    expect(
      classifyCricketLifecycle({
        state: 'Upcoming',
        statusText: 'Match starts at Dec 27, 13:30 GMT',
        hasScores: false,
      }).matchStatus,
    ).toBe('UPCOMING');

    // 2. UTC parsing + IST conversion (including midnight date rollover) + overdue check without auto-completing
    const indSlUtc = parseProviderUtcDate(undefined, 'Match starts at Dec 27, 13:30 GMT', new Date('2026-12-27T10:00:00.000Z'));
    expect(indSlUtc?.toISOString()).toBe('2026-12-27T13:30:00.000Z');
    expect(formatUtcToIst(indSlUtc) ?? '').toMatch(/7:00\s*pm\s*IST/i);

    const midnightRollover = parseProviderUtcDate('2026-12-27 23:00:00');
    expect(midnightRollover?.toISOString()).toBe('2026-12-27T23:00:00.000Z');
    expect(formatUtcToIst(midnightRollover) ?? '').toContain('28 Dec');

    expect(
      isScheduledStartOverdue(indSlUtc, new Date('2026-12-28T06:00:00.000Z').getTime()),
    ).toBe(true);

    // 3. API.SH ?status=recent must NOT overwrite non-completed matches to COMPLETED, while doubleheaders remain distinct
    const listFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('status=live')) {
        return new Response(
          JSON.stringify({ matches: [], count: 0 }),
          { status: 200 },
        );
      }
      if (url.includes('status=recent')) {
        return new Response(
          JSON.stringify({
            matches: [
              {
                match_id: 151668,
                series_id: 99,
                series_name: 'Sri Lanka Women tour of India, 2026',
                description: '4th T20I',
                format: 'T20',
                state: 'Complete',
                status: 'India Women won by 17 runs',
                start_time: '2026-12-27T13:30:00.000Z',
                end_time: '2026-12-27T17:00:00.000Z',
                team1: { id: 1, name: 'India Women' },
                team2: { id: 2, name: 'Sri Lanka Women' },
              },
              {
                match_id: 171907,
                series_id: 100,
                series_name: 'The Ashes',
                description: '4th Test',
                format: 'Test',
                state: 'Stumps',
                status: 'Day 2: Stumps - England trail by 40 runs',
                start_time: '2026-12-26T23:30:00.000Z',
                team1: { id: 3, name: 'Australia' },
                team2: { id: 4, name: 'England' },
              },
            ],
            count: 2,
          }),
          { status: 200 },
        );
      }
      if (url.includes('status=upcoming')) {
        return new Response(
          JSON.stringify({
            matches: [
              {
                match_id: 185756,
                series_id: 105,
                series_name: 'Philippines Women tour of Indonesia',
                description: '1st T20I',
                format: 'T20',
                state: 'Upcoming',
                status: 'Match starts at Dec 29, 01:30 GMT',
                start_time: '2026-12-29T01:30:00.000Z',
                team1: { id: 50, name: 'Indonesia Women' },
                team2: { id: 51, name: 'Philippines Women' },
              },
              {
                match_id: 185757,
                series_id: 105,
                series_name: 'Philippines Women tour of Indonesia',
                description: '2nd T20I',
                format: 'T20',
                state: 'Upcoming',
                status: 'Match starts at Dec 29, 06:00 GMT',
                start_time: '2026-12-29T06:00:00.000Z',
                team1: { id: 50, name: 'Indonesia Women' },
                team2: { id: 51, name: 'Philippines Women' },
              },
            ],
            count: 2,
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ matches: [] }), { status: 200 });
    });

    const apish = new ApishCricketProvider('ash_test', 'https://api.api.sh', listFetch as typeof fetch);
    const catalog = await apish.fetchCurrentMatches({ includeRecent: true, includeUpcoming: true });
    const indSl = catalog.matches.find((m) => m.externalMatchId === '151668');
    const ashes = catalog.matches.find((m) => m.externalMatchId === '171907');
    expect(indSl?.matchStatus).toBe('COMPLETED');
    expect(indSl?.matchNumberLabel).toBe('4th T20I');
    expect(ashes?.matchStatus).toBe('LIVE'); // Stumps in ?status=recent is NOT forced to COMPLETED!

    // Seed an existing overdue UPCOMING row + an existing completed duplicate from cricketdata to test transition & cross-provider dedup
    state.matches.set('live_apish_151668', {
      id: 'live_apish_151668',
      teamA: 'India Women',
      teamB: 'Sri Lanka Women',
      status: 'UPCOMING',
      source: 'LIVE_API',
      matchType: 'T20',
      matchNumberLabel: '4th T20I',
      scheduledStartAt: new Date('2026-12-27T13:30:00.000Z'),
      provider: 'apish',
      externalMatchId: '151668',
      providerIds: { apish: '151668' },
      currentInnings: 1,
      currentSequence: 0,
      currentOver: 0,
      currentCycleId: 'cyc_151668',
      battingTeam: 'India Women',
      bowlingTeam: 'Sri Lanka Women',
      totalRuns: 0,
      totalWickets: 0,
      legalBalls: 0,
      staleStatusWarning: false,
      lastSyncedAt: new Date('2026-12-27T11:00:00.000Z'),
      createdAt: new Date('2026-12-27T10:00:00.000Z'),
      updatedAt: new Date('2026-12-27T11:00:00.000Z'),
    });
    state.cycles.set('live_apish_151668:1', { id: 'cyc_151668', matchId: 'live_apish_151668', cycleNumber: 1 });

    // Seed another overdue unverified UPCOMING match that provider drops (must NOT auto-mark COMPLETED)
    state.matches.set('live_apish_overdue_orphan', {
      id: 'live_apish_overdue_orphan',
      teamA: 'Team X',
      teamB: 'Team Y',
      status: 'UPCOMING',
      source: 'LIVE_API',
      matchType: 'T20',
      scheduledStartAt: new Date('2026-12-27T10:00:00.000Z'),
      provider: 'apish',
      externalMatchId: '999999',
      providerIds: { apish: '999999' },
      currentInnings: 1,
      currentSequence: 0,
      currentOver: 0,
      currentCycleId: 'cyc_orphan',
      battingTeam: 'Team X',
      bowlingTeam: 'Team Y',
      totalRuns: 0,
      totalWickets: 0,
      legalBalls: 0,
      staleStatusWarning: false,
      lastSyncedAt: new Date('2026-12-27T09:00:00.000Z'),
      createdAt: new Date('2026-12-27T09:00:00.000Z'),
      updatedAt: new Date('2026-12-27T09:00:00.000Z'),
    });

    // Seed Thailand vs Uzbekistan completed under cricketdata so apish sync merges instead of duplicating
    state.matches.set('live_cricketdata_thai_uzb', {
      id: 'live_cricketdata_thai_uzb',
      teamA: 'Thailand',
      teamB: 'Uzbekistan',
      status: 'COMPLETED',
      source: 'LIVE_API',
      matchType: 'T20',
      provider: 'cricketdata',
      externalMatchId: 'c36c30e2',
      providerIds: { cricketdata: 'c36c30e2' },
      resultText: 'Thailand won by 5 wkts',
      currentInnings: 1,
      currentSequence: 0,
      currentOver: 0,
      currentCycleId: 'cyc_thai',
      battingTeam: 'Thailand',
      bowlingTeam: 'Uzbekistan',
      totalRuns: 0,
      totalWickets: 0,
      legalBalls: 0,
      createdAt: new Date('2026-12-27T05:00:00.000Z'),
      updatedAt: new Date('2026-12-27T08:00:00.000Z'),
    });

    // Mock full sync returning India vs Sri Lanka (COMPLETED), both Indonesia/Philippines doubleheaders, and Thailand vs Uzbekistan (COMPLETED)
    const dedupProvider: import('../src/services/cricketData/types.js').CricketDataProvider = {
      name: 'apish',
      isConfigured: () => true,
      async fetchCurrentMatches() {
        return {
          matches: [
            indSl!,
            ...catalog.matches.filter((m) => m.externalMatchId === '185756' || m.externalMatchId === '185757'),
            {
              externalMatchId: '185813',
              provider: 'apish',
              name: 'Thailand vs Uzbekistan',
              teamA: 'Thailand',
              teamB: 'Uzbekistan',
              matchType: 'T20',
              seriesName: 'Bilateral Series',
              venue: null,
              matchStatus: 'COMPLETED',
              statusText: 'Thailand won by 5 wkts',
              fetchedAt: new Date().toISOString(),
              innings: [],
            },
          ],
          hitsConsumed: 1,
        };
      },
      async fetchLiveScoreUpdates() {
        return this.fetchCurrentMatches();
      },
    };

    invalidateMatchCache();
    // Verify listMatches sees UPCOMING prior to sync
    const beforeList = await listMatches();
    const beforeItem = beforeList.find((m) => m.id === 'live_apish_151668');
    expect(beforeItem?.status).toBe('UPCOMING');

    state.quota.set('apish', {
      provider: 'apish',
      dateUtc: new Date().toISOString().slice(0, 10),
      hitsUsedToday: 1,
      creditsRemaining: 200,
      creditsTotalLimit: 1000,
    });
    await cricketIngestionService.hydrateQuotaStateFromDb(undefined, [dedupProvider]);
    await cricketIngestionService.syncLiveMatches({
      force: true,
      forceFullDiscovery: true,
      providersOverride: [dedupProvider],
    });

    // Verify listMatches returns updated COMPLETED state, and UPCOMING doubleheaders sort chronologically
    const afterList = await listMatches();
    const afterItem = afterList.find((m) => m.id === 'live_apish_151668');
    expect(afterItem?.status).toBe('COMPLETED');
    expect(state.cycles.get('live_apish_151668:1')?.resultText).toBe('India Women won by 17 runs');

    const upcomingDoubleheaders = afterList.filter(
      (m) => m.id === 'live_apish_185756' || m.id === 'live_apish_185757',
    );
    expect(upcomingDoubleheaders.map((m) => m.matchNumberLabel)).toEqual(['1st T20I', '2nd T20I']);

    // WebSocket broadcast emitted even though innings array was empty
    const statusBroadcast = state.wsBroadcasts.find(
      (b) => b.matchId === 'live_apish_151668' && b.type === 'match_state',
    );
    expect(statusBroadcast).toBeDefined();
    expect(statusBroadcast.matchStatus).toBe('COMPLETED');

    // Bilateral doubleheaders 1st T20I & 2nd T20I remain 2 separate fixtures
    expect(state.matches.has('live_apish_185756')).toBe(true);
    expect(state.matches.has('live_apish_185757')).toBe(true);

    // Thailand vs Uzbekistan merged into the existing canonical row instead of creating a duplicate
    const thaiRows = Array.from(state.matches.values()).filter((m) => m.teamA === 'Thailand');
    expect(thaiRows).toHaveLength(1);
    expect(thaiRows[0].providerIds).toMatchObject({ cricketdata: 'c36c30e2', apish: '185813' });

    // Stale provider response trying to revert 151668 back to UPCOMING must be rejected
    const staleRegressProvider: import('../src/services/cricketData/types.js').CricketDataProvider = {
      name: 'apish',
      isConfigured: () => true,
      async fetchCurrentMatches() {
        return {
          matches: [
            {
              externalMatchId: '151668',
              provider: 'apish',
              name: 'India Women vs Sri Lanka Women',
              teamA: 'India Women',
              teamB: 'Sri Lanka Women',
              matchType: 'T20',
              seriesName: 'Sri Lanka Women tour of India, 2026',
              venue: null,
              matchStatus: 'UPCOMING',
              statusText: 'Match starts at Dec 27, 13:30 GMT',
              fetchedAt: new Date(Date.now() - 300_000).toISOString(),
              innings: [],
            },
          ],
          hitsConsumed: 1,
        };
      },
      async fetchLiveScoreUpdates() {
        return this.fetchCurrentMatches();
      },
    };
    await cricketIngestionService.syncLiveMatches({
      force: true,
      forceFullDiscovery: true,
      providersOverride: [staleRegressProvider],
    });
    expect(state.matches.get('live_apish_151668')?.status).toBe('COMPLETED');

    // Unverified overdue orphan remains UPCOMING (not blindly auto-completed!)
    expect(state.matches.get('live_apish_overdue_orphan')?.status).toBe('UPCOMING');
  });

  it('lazily backfills missing COMPLETED match scorecard via ensureMatchScorecard once and suppresses COMPLETED win probability', async () => {
    const { computeStatisticalWinProbability } = await import(
      '../src/services/match/cricketAnalyticsService.js'
    );

    // 1. COMPLETED matches never surface stale 50/50 provider win probability
    const wp = computeStatisticalWinProbability({
      teamA: 'India',
      teamB: 'Sri Lanka',
      matchType: 'T20',
      matchStatus: 'COMPLETED',
      providerWinProbability: {
        team1Name: 'India',
        team1Percent: 50,
        team2Name: 'Sri Lanka',
        team2Percent: 50,
        drawPercent: 0,
      },
      activeInn: {
        totalRuns: 242,
        totalWickets: 10,
        legalBalls: 118,
        target: 260,
        battingTeam: 'Sri Lanka',
        bowlingTeam: 'India',
      },
    });
    expect(wp.available).toBe(false);
    expect(wp.reason).toBe('Match has concluded.');

    // 2. Seed a completed match without player scorecard yet
    state.matches.set('live_apish_151668', {
      id: 'live_apish_151668',
      teamA: 'India',
      teamB: 'Sri Lanka',
      status: 'COMPLETED',
      source: 'LIVE_API',
      matchType: 'T20',
      provider: 'apish',
      externalMatchId: '151668',
      providerIds: { apish: '151668' },
      currentInnings: 2,
      currentSequence: 0,
      currentOver: 19,
      currentCycleId: 'cyc_sl_ind',
      fieldSources: { scores: { provider: 'apish', updatedAt: new Date().toISOString() } },
      playingXi: null,
      lastSyncedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.cycles.set('live_apish_151668:1', {
      id: 'cyc_sl_ind',
      matchId: 'live_apish_151668',
      cycleNumber: 1,
      status: 'COMPLETED',
      resultText: 'India won by 17 runs',
    });

    state.quota.set('apish', {
      provider: 'apish',
      dateUtc: new Date().toISOString().slice(0, 10),
      hitsUsedToday: 15,
      creditsRemaining: 85,
      creditsTotalLimit: 1000,
    });

    const fetchDetailSpy = vi.fn(async (extId: string, opts?: { includeCommentary?: boolean }) => {
      expect(extId).toBe('151668');
      expect(opts?.includeCommentary).toBe(false);
      return {
        hitsConsumed: 2,
        match: {
          externalMatchId: '151668',
          provider: 'apish' as const,
          name: 'India vs Sri Lanka',
          teamA: 'India',
          teamB: 'Sri Lanka',
          matchType: 'T20',
          seriesName: 'Sri Lanka tour of India',
          venue: 'Pune',
          matchStatus: 'COMPLETED' as const,
          statusText: 'India won by 17 runs',
          hasScorecard: true,
          fetchedAt: new Date().toISOString(),
          innings: [
            {
              inningsNumber: 1,
              battingTeam: 'India',
              bowlingTeam: 'Sri Lanka',
              totalRuns: 259,
              totalWickets: 6,
              legalBalls: 120,
              target: null,
              status: 'COMPLETED' as const,
              batters: [
                {
                  name: 'Sanju Samson',
                  runs: 82,
                  balls: 44,
                  fours: 7,
                  sixes: 5,
                  isOut: true,
                  dismissalText: 'b Hasaranga',
                  battingOrder: 1,
                },
              ],
              bowlers: [
                {
                  name: 'Wanindu Hasaranga',
                  ballsBowled: 24,
                  runsConceded: 36,
                  wicketsTaken: 2,
                },
              ],
            },
          ],
        },
      };
    });

    const mockProvider: import('../src/services/cricketData/types.js').CricketDataProvider = {
      name: 'apish',
      isConfigured: () => true,
      async fetchCurrentMatches() {
        return { matches: [], hitsConsumed: 0 };
      },
      fetchMatchDetail: fetchDetailSpy,
    };

    const first = await cricketIngestionService.ensureMatchScorecard('live_apish_151668', {
      providersOverride: [mockProvider],
    });
    expect(first).toBe(true);
    expect(fetchDetailSpy).toHaveBeenCalledTimes(1);
    expect(
      (state.matches.get('live_apish_151668')?.fieldSources as Record<string, unknown>)?.scorecard,
    ).toBeDefined();
    expect(state.playerStats.size).toBe(2);

    // Repeating must NOT spend another API credit once scorecard is cached in DB
    const second = await cricketIngestionService.ensureMatchScorecard('live_apish_151668', {
      providersOverride: [mockProvider],
    });
    expect(second).toBe(false);
    expect(fetchDetailSpy).toHaveBeenCalledTimes(1);
  });

  it('handles API.SH detail.result returned as an object without throwing TypeError in fetchMatchDetail', async () => {
    const objResultFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/cricbuzz/v1/match?match_id=151668')) {
        return new Response(
          JSON.stringify({
            match_id: 151668,
            description: '3rd T20I',
            format: 'T20',
            complete: true,
            state: 'Complete',
            status: 'India won by 17 runs',
            result: { type: 'win', winning_team: 'India', winning_team_id: 2, margin: 17, by_runs: true },
            team1: { id: 2, name: 'India' },
            team2: { id: 5, name: 'Sri Lanka' },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/cricbuzz/v1/scorecard?match_id=151668')) {
        return new Response(
          JSON.stringify({
            match_id: 151668,
            complete: true,
            status: 'India won by 17 runs',
            innings: [
              {
                innings_id: 1,
                batting_team: { id: 2, name: 'India' },
                bowling_team: { id: 5, name: 'Sri Lanka' },
                score: 259,
                wickets: 6,
                overs: 20,
                balls: 120,
                batting: [{ player_id: 51791, name: 'Vaibhav Sooryavanshi', runs: 66, balls: 25, fours: 5, sixes: 7, is_out: true, dismissal: 'lbw b Viyaskanth' }],
                bowling: [{ player_id: 18509, name: 'Nuwan Thushara', overs: 4, maidens: 0, runs: 46, wickets: 0, balls: 24 }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const provider = new ApishCricketProvider('ash_test', 'https://api.api.sh', objResultFetch as typeof fetch);
    const res = await provider.fetchMatchDetail('151668', { includeCommentary: false, includeSquads: false });
    expect(res.hitsConsumed).toBe(2);
    expect(res.match?.matchStatus).toBe('COMPLETED');
    expect(res.match?.statusText).toBe('India won by 17 runs');
    expect(res.match?.hasScorecard).toBe(true);
    expect(res.match?.innings[0].batters[0].name).toBe('Vaibhav Sooryavanshi');
  });

  it('supports PostgreSQL global search across abbreviations, reversed team order, separators, partial/typo tolerance, all lifecycle states, ranking, and deduplication via GET /api/matches/search', async () => {
    state.matches.set('live_apish_151668', {
      id: 'live_apish_151668',
      teamA: 'India',
      teamB: 'Sri Lanka',
      status: 'COMPLETED',
      source: 'LIVE_API',
      matchType: 'T20',
      matchNumberLabel: '3rd T20I',
      seriesName: 'Sri Lanka tour of India, 2026',
      venue: 'Maharashtra Cricket Association Stadium, Pune',
      currentInnings: 2,
      currentSequence: 0,
      currentCycleId: 'cyc_ind_sl',
      scheduledStartAt: new Date('2026-12-27T13:30:00.000Z'),
      completedAt: new Date('2026-12-27T17:00:00.000Z'),
      createdAt: new Date('2026-12-27T10:00:00.000Z'),
      updatedAt: new Date('2026-12-27T17:00:00.000Z'),
    });
    // Exact canonical duplicate row to verify deduplication in search results
    state.matches.set('live_cd_ind_sl_dup', {
      id: 'live_cd_ind_sl_dup',
      teamA: 'Sri Lanka',
      teamB: 'India',
      status: 'COMPLETED',
      source: 'LIVE_API',
      matchType: 'T20',
      matchNumberLabel: '3rd T20I',
      seriesName: 'Sri Lanka tour of India, 2026',
      venue: 'Pune',
      currentInnings: 2,
      currentSequence: 0,
      currentCycleId: 'cyc_ind_sl_dup',
      scheduledStartAt: new Date('2026-12-27T13:30:00.000Z'),
      completedAt: new Date('2026-12-27T17:00:00.000Z'),
      createdAt: new Date('2026-12-27T10:01:00.000Z'),
      updatedAt: new Date('2026-12-27T17:00:00.000Z'),
    });
    state.matches.set('live_apish_indw_slw', {
      id: 'live_apish_indw_slw',
      teamA: 'India Women',
      teamB: 'Sri Lanka Women',
      status: 'UPCOMING',
      source: 'LIVE_API',
      matchType: 'T20',
      matchNumberLabel: '1st T20I',
      seriesName: 'India Women v Sri Lanka Women',
      venue: 'Bengaluru',
      currentInnings: 1,
      currentSequence: 0,
      scheduledStartAt: new Date('2026-12-30T13:30:00.000Z'),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.matches.set('live_apish_aus_eng', {
      id: 'live_apish_aus_eng',
      teamA: 'Australia',
      teamB: 'England',
      status: 'LIVE',
      source: 'LIVE_API',
      matchType: 'TEST',
      matchNumberLabel: '4th Test',
      seriesName: 'The Ashes',
      venue: 'Melbourne Cricket Ground',
      currentInnings: 2,
      currentSequence: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.matches.set('live_apish_sa_nz', {
      id: 'live_apish_sa_nz',
      teamA: 'South Africa',
      teamB: 'New Zealand',
      status: 'DELAYED',
      source: 'LIVE_API',
      matchType: 'ODI',
      seriesName: 'Champions Series',
      venue: 'Centurion',
      currentInnings: 1,
      currentSequence: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.matches.set('live_apish_pak_ban', {
      id: 'live_apish_pak_ban',
      teamA: 'Pakistan',
      teamB: 'Bangladesh',
      status: 'POSTPONED',
      source: 'LIVE_API',
      matchType: 'ODI',
      seriesName: 'Asia Tour',
      venue: 'Lahore',
      currentInnings: 1,
      currentSequence: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.matches.set('live_apish_wi_dom', {
      id: 'live_apish_wi_dom',
      teamA: 'West Indies',
      teamB: 'Sydney Sixers',
      status: 'ABANDONED',
      source: 'LIVE_API',
      matchType: 'T20',
      seriesName: 'Big Bash Invitational',
      venue: 'Sydney Cricket Ground',
      currentInnings: 1,
      currentSequence: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    state.matches.set('live_apish_vijay', {
      id: 'live_apish_vijay',
      teamA: 'Jharkhand',
      teamB: 'Hyderabad',
      status: 'LIVE',
      source: 'LIVE_API',
      matchType: 'ODI',
      seriesName: 'Vijay Hazare Trophy 2026-27',
      venue: 'Ahmedabad',
      currentInnings: 2,
      currentSequence: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const app = createApp();

    // 1. "ind vs sl" matches completed India vs Sri Lanka + ranks exact above India Women vs Sri Lanka Women + deduplicates
    const indSlRes = await request(app).get('/api/matches/search?q=ind%20vs%20sl');
    expect(indSlRes.status).toBe(200);
    expect(indSlRes.body.matches.length).toBeGreaterThanOrEqual(2);
    expect(indSlRes.body.matches[0].id).toBe('live_apish_151668');
    expect(indSlRes.body.matches.filter((m: any) => m.teamA === 'India' || m.teamB === 'India')).toHaveLength(1);

    // 2. Reversed team order + case-insensitive ("SL VS IND")
    const revRes = await request(app).get('/api/matches/search?q=SL%20VS%20IND');
    expect(revRes.status).toBe(200);
    expect(revRes.body.matches[0].id).toBe('live_apish_151668');

    // 3. Separators ("ind-sl", "india versus sri lanka", "sl / ind pune")
    for (const q of ['ind-sl', 'india versus sri lanka', 'sl / ind pune']) {
      const r = await request(app).get(`/api/matches/search?q=${encodeURIComponent(q)}`);
      expect(r.status).toBe(200);
      expect(r.body.matches[0].id).toBe('live_apish_151668');
    }

    // 4. Typo tolerance ("indai vs srilnka", "austrlia vs engalnd")
    const typo1 = await request(app).get('/api/matches/search?q=indai%20vs%20srilnka');
    expect(typo1.status).toBe(200);
    expect(typo1.body.matches[0].teamA).toBe('India');

    const typo2 = await request(app).get('/api/matches/search?q=austrlia%20vs%20engalnd');
    expect(typo2.status).toBe(200);
    expect(typo2.body.matches[0].id).toBe('live_apish_aus_eng');

    // 5. Additional abbreviations + delayed/postponed/abandoned/domestic/franchise/women
    const saNz = await request(app).get('/api/matches/search?q=SA%20vs%20NZ');
    expect(saNz.body.matches[0].id).toBe('live_apish_sa_nz');

    const pakBan = await request(app).get('/api/matches/search?q=PAK%20v%20BAN');
    expect(pakBan.body.matches[0].id).toBe('live_apish_pak_ban');

    const wiSix = await request(app).get('/api/matches/search?q=WI%20vs%20Sixers');
    expect(wiSix.body.matches[0].id).toBe('live_apish_wi_dom');

    const domestic = await request(app).get('/api/matches/search?q=Vijay%20Hazare');
    expect(domestic.body.matches[0].id).toBe('live_apish_vijay');

    // 6. Partial series/venue/format query
    const partial = await request(app).get('/api/matches/search?q=Melb%20Test');
    expect(partial.body.matches[0].id).toBe('live_apish_aus_eng');
  });
});
