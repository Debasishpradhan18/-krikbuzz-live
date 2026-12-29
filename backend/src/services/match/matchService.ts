import { prisma, withDbRetry } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { canonicalPlayerKey } from '../cricketData/types.js';
import {
  calculateOversString,
  calculateRequiredRunRate,
  calculateRunRate,
  T20_MAX_OVERS,
} from '../simulator/cricketRules.js';
import { ScoreAfterDelivery } from '../simulator/matchEngine.js';
import { computeMatchAnalytics } from './cricketAnalyticsService.js';

const snapshotCache = new Map<string, { data: any; expiresAt: number }>();
const lastGoodSnapshots = new Map<string, any>();
const inFlightSnapshots = new Map<string, Promise<any>>();
let matchesListCache: { data: any[]; expiresAt: number } | null = null;
let lastGoodList: any[] | null = null;
let inFlightList: Promise<any[]> | null = null;

function raceTimeout<T>(op: Promise<T>, ms: number, label: string): Promise<T> {
  if (env.NODE_ENV === 'test' || ms <= 0) return op;
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms);
    op.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (err) => {
        clearTimeout(t);
        reject(err);
      },
    );
  });
}

export function invalidateMatchCache(matchId?: string): void {
  matchesListCache = null;
  lastGoodList = null;
  if (matchId) {
    snapshotCache.delete(`${matchId}:true`);
    snapshotCache.delete(`${matchId}:false`);
    lastGoodSnapshots.delete(`${matchId}:true`);
    lastGoodSnapshots.delete(`${matchId}:false`);
  } else {
    snapshotCache.clear();
    lastGoodSnapshots.clear();
  }
}

function formatStrikeRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 100) / balls).toFixed(1));
}

function formatEconomy(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 6) / balls).toFixed(2));
}

function maxOversForFormat(matchType?: string | null): number {
  const up = (matchType ?? 'T20').toUpperCase();
  if (up.includes('TEST') || up.includes('FIRST CLASS') || up === 'FC') return 0;
  if (up.includes('ODI') || up.includes('LIST A')) return 50;
  if (up.includes('T10')) return 10;
  return T20_MAX_OVERS;
}

function formatBallRecord(
  b: {
    id: string;
    seq: number;
    matchId: string;
    matchCycleId: string;
    innings: number;
    over: number;
    ball: number;
    runs: number;
    extras: number;
    extraType: 'NONE' | 'WIDE' | 'NO_BALL';
    isWicket: boolean;
    wicketType: string;
    isLegal: boolean;
    scoreAfterDelivery: unknown;
    createdAt: Date;
    batter: { name: string };
    bowler: { name: string };
    commentary: { text: string; source: 'AI' | 'FALLBACK' } | null;
    matchCycle?: { cycleNumber: number };
  },
  battingTeam?: string,
  bowlingTeam?: string,
) {
  return {
    type: 'ball' as const,
    id: b.id,
    seq: b.seq,
    matchId: b.matchId,
    cycleId: b.matchCycleId,
    cycleNumber: b.matchCycle?.cycleNumber ?? undefined,
    innings: b.innings,
    over: b.over,
    ball: b.ball,
    runs: b.runs,
    extras: b.extras,
    extraType: b.extraType,
    isWicket: b.isWicket,
    wicketType: b.wicketType,
    isLegal: b.isLegal,
    batter: b.batter.name,
    bowler: b.bowler.name,
    ...(battingTeam ? { battingTeam } : {}),
    ...(bowlingTeam ? { bowlingTeam } : {}),
    score: b.scoreAfterDelivery as ScoreAfterDelivery,
    commentary: b.commentary
      ? {
          text: b.commentary.text,
          source: b.commentary.source === 'AI' ? ('ai' as const) : ('fallback' as const),
        }
      : null,
    createdAt: b.createdAt.toISOString(),
  };
}

export async function buildMatchSnapshot(
  matchId: string,
  includeCards = false,
  bypassCache = false,
) {
  const canUseCache = env.NODE_ENV !== 'test' && !bypassCache;
  const cacheKey = `${matchId}:${includeCards}`;
  if (canUseCache) {
    const cached = snapshotCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const existingPromise = inFlightSnapshots.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }
  }

  const run = async () => {
    try {
      const result = await raceTimeout(
        computeMatchSnapshot(matchId, includeCards),
        16_000,
        'SNAPSHOT',
      );
      if (env.NODE_ENV !== 'test') {
        const ttlMs = result.status === 'LIVE' ? 25_000 : 45_000;
        snapshotCache.set(cacheKey, { data: result, expiresAt: Date.now() + ttlMs });
        lastGoodSnapshots.set(cacheKey, result);
      }
      return result;
    } catch (err) {
      if (env.NODE_ENV !== 'test' && !(err instanceof AppError && err.statusCode === 404)) {
        const fallback = lastGoodSnapshots.get(cacheKey);
        if (fallback) return fallback;
      }
      throw err;
    }
  };

  if (!canUseCache) {
    return run();
  }

  const p = run().finally(() => {
    if (inFlightSnapshots.get(cacheKey) === p) {
      inFlightSnapshots.delete(cacheKey);
    }
  });
  inFlightSnapshots.set(cacheKey, p);
  return p;
}

async function computeMatchSnapshot(matchId: string, includeCards = false) {
  const match = await withDbRetry(() => prisma.match.findUnique({ where: { id: matchId } }), {
    label: 'matchSnapshotLookup',
  });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const [cycle, lastCompletedCycle] = await Promise.all([
    match.currentCycleId
      ? prisma.matchCycle.findUnique({
          where: { id: match.currentCycleId },
          include: {
            innings: {
              orderBy: { inningsNumber: 'asc' },
            },
          },
        })
      : Promise.resolve(null),
    prisma.matchCycle.findFirst({
      where: { matchId, status: 'COMPLETED' },
      orderBy: { cycleNumber: 'desc' },
      select: { resultText: true },
    }),
  ]);

  const activeInnings =
    cycle?.innings.find((inn) => inn.inningsNumber === match.currentInnings) ??
    cycle?.innings[cycle.innings.length - 1] ??
    null;

  const completedInnings = cycle?.innings.find((inn) => inn.status === 'COMPLETED' && inn.aiSummary);

  if (!activeInnings || !cycle) {
    return {
      id: match.id,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      source: match.source ?? 'DEMO',
      isSimulated: match.isSimulated ?? true,
      provider: match.provider ?? null,
      matchType: match.matchType ?? 'T20',
      matchNumberLabel: (match as any).matchNumberLabel ?? null,
      rawProviderState: (match as any).rawProviderState ?? null,
      scheduledStartAt: (match as any).scheduledStartAt
        ? new Date((match as any).scheduledStartAt).toISOString()
        : null,
      scheduledEndAt: (match as any).scheduledEndAt
        ? new Date((match as any).scheduledEndAt).toISOString()
        : null,
      completedAt: (match as any).completedAt
        ? new Date((match as any).completedAt).toISOString()
        : null,
      staleStatusWarning: Boolean((match as any).staleStatusWarning),
      seriesName: match.seriesName ?? null,
      venue: match.venue ?? null,
      tossText: match.tossText ?? null,
      teamALogo: match.teamALogo ?? null,
      teamBLogo: match.teamBLogo ?? null,
      playingXi: (match as any).playingXi ?? null,
      winProbability: (match as any).winProbability ?? null,
      fieldSources: (match as any).fieldSources ?? null,
      lastSyncedAt: match.lastSyncedAt ? match.lastSyncedAt.toISOString() : null,
      currentCycleId: match.currentCycleId,
      currentCycleNumber: 1,
      currentInnings: match.currentInnings,
      currentSequence: match.currentSequence,
      currentOver: 0,
      nextPredictionOver: 0,
      isPredictionOpen: false,
      battingTeam: match.teamA,
      bowlingTeam: match.teamB,
      allInningsScores: [],
      remainingBalls: null,
      partnership: null,
      lastWicketText: null,
      recentOversText: null,
      score: {
        runs: 0,
        wickets: 0,
        overs: '0.0',
        runRate: 0,
        target: null,
        requiredRunRate: null,
      },
      striker: null,
      nonStriker: null,
      currentBowler: null,
      otherBowler: null,
      recentBalls: [],
      ...(includeCards ? { battingCard: [], bowlingCard: [], inningsCards: [] } : {}),
      resultText: cycle?.resultText ?? lastCompletedCycle?.resultText ?? null,
    };
  }

  const currentOver = Math.floor(activeInnings.legalBalls / 6);
  const maxOvers = maxOversForFormat(match.matchType);
  const allCycleInningsIds = includeCards ? cycle.innings.map((inn) => inn.id) : [activeInnings.id];

  const nonSnapFilter = {
    OR: [
      { externalBallKey: null },
      { NOT: { externalBallKey: { contains: ':snap:' } } },
    ],
  };

  const [
    stats,
    ballsInCurrentOver,
    ballsInNextOver,
    recentBallRows,
    realDeliveriesCount,
    verifiedCycleBalls,
  ] = await Promise.all([
    prisma.playerInningsStat.findMany({
      where: { inningsId: { in: allCycleInningsIds } },
      include: { player: true },
      orderBy: { battingOrder: 'asc' },
    }),
    prisma.ball.count({
      where: {
        matchCycleId: cycle.id,
        innings: activeInnings.inningsNumber,
        over: currentOver,
        ...nonSnapFilter,
      },
    }),
    prisma.ball.count({
      where: {
        matchCycleId: cycle.id,
        innings: activeInnings.inningsNumber,
        over: maxOvers > 0 ? Math.min(maxOvers - 1, currentOver + 1) : currentOver + 1,
        ...nonSnapFilter,
      },
    }),
    prisma.ball.findMany({
      where: {
        matchId,
        matchCycleId: cycle.id,
        ...nonSnapFilter,
      },
      orderBy: { seq: 'desc' },
      take: includeCards ? 24 : 12,
      include: {
        batter: { select: { name: true } },
        bowler: { select: { name: true } },
        commentary: { select: { text: true, source: true } },
      },
    }),
    match.source === 'LIVE_API'
      ? prisma.ball.count({
          where: {
            matchCycleId: cycle.id,
            innings: activeInnings.inningsNumber,
            ...nonSnapFilter,
          },
        })
      : Promise.resolve(1),
    includeCards && typeof prisma.ball?.findMany === 'function'
      ? prisma.ball.findMany({
          where: {
            matchId,
            matchCycleId: cycle.id,
            ...nonSnapFilter,
          },
          orderBy: { seq: 'asc' },
          select: {
            innings: true,
            over: true,
            runs: true,
            extras: true,
            extraType: true,
            isWicket: true,
            isLegal: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const nextPredictionOver =
    ballsInCurrentOver === 0 && (match.source !== 'LIVE_API' || activeInnings.legalBalls % 6 === 0)
      ? currentOver
      : maxOvers > 0
        ? Math.min(maxOvers - 1, currentOver + 1)
        : currentOver + 1;

  const existingNextOverBalls =
    nextPredictionOver === currentOver ? ballsInCurrentOver : ballsInNextOver;

  const isFeedFreshForPrediction =
    match.source !== 'LIVE_API' ||
    (Boolean(match.lastSyncedAt) &&
      Date.now() - match.lastSyncedAt!.getTime() <= 5 * 60_000);

  let predictionLockReason: string | null = null;
  if (match.status === 'COMPLETED') {
    predictionLockReason = 'Match has completed.';
  } else if (match.status === 'UPCOMING') {
    predictionLockReason = 'Match has not started yet.';
  } else if (activeInnings.status !== 'LIVE') {
    predictionLockReason = 'Current innings is not active.';
  } else if (maxOvers <= 0) {
    predictionLockReason = 'Over predictions are supported for limited-overs fixtures (T20/ODI).';
  } else if (nextPredictionOver >= maxOvers) {
    predictionLockReason = 'No further eligible overs remain in this innings.';
  } else if (match.source === 'LIVE_API' && !isFeedFreshForPrediction) {
    predictionLockReason = 'Live feed is delayed or stale; predictions resume on next fresh update.';
  } else if (match.source === 'LIVE_API' && realDeliveriesCount < 1) {
    predictionLockReason = 'Verified ball-by-ball commentary is unavailable for this match.';
  } else if (existingNextOverBalls > 0) {
    predictionLockReason = `Over ${nextPredictionOver} has already commenced.`;
  }

  const isPredictionOpen = predictionLockReason === null;
  const nextOverCountdownSeconds =
    match.source === 'DEMO' && isPredictionOpen
      ? Math.max(1, Math.ceil(((6 - (activeInnings.legalBalls % 6)) * env.SIMULATOR_INTERVAL_MS) / 1000))
      : null;

  const toBatterSummary = (s: (typeof stats)[number]) => {
    const runs = Math.max(0, s.runsScored);
    const balls = Math.max(0, s.ballsFaced);
    return {
      id: s.playerId,
      name: s.player.name,
      runs,
      balls,
      fours: Math.max(0, s.fours),
      sixes: Math.max(0, s.sixes),
      dots: Math.max(0, (s as any).dots ?? 0),
      minutes: Math.max(0, (s as any).minutes ?? 0),
      didNotBat: Boolean((s as any).didNotBat),
      isCaptain: Boolean((s as any).isCaptain),
      isKeeper: Boolean((s as any).isKeeper),
      battingOrder: s.battingOrder,
      strikeRate: formatStrikeRate(runs, balls),
      isOut: s.isOut,
      dismissalText: s.dismissalText,
    };
  };

  const toBowlerSummary = (s: (typeof stats)[number]) => {
    const ballsBowled = Math.max(0, s.ballsBowled);
    const runsConceded = Math.max(0, s.runsConceded);
    return {
      id: s.playerId,
      name: s.player.name,
      overs: calculateOversString(ballsBowled),
      maidens: Math.max(0, (s as any).maidens ?? 0),
      dots: Math.max(0, (s as any).dots ?? 0),
      runsConceded,
      wickets: Math.min(10, Math.max(0, s.wicketsTaken)),
      wides: Math.max(0, s.widesBowled ?? 0),
      noBalls: Math.max(0, s.noBallsBowled ?? 0),
      economy: formatEconomy(runsConceded, ballsBowled),
      isCaptain: Boolean((s as any).isCaptain),
      isKeeper: Boolean((s as any).isKeeper),
    };
  };

  // Deduplicate active innings stats by playerId and canonical player key
  const rawActiveStats = stats.filter((s) => s.inningsId === activeInnings.id);
  const seenActiveById = new Set<string>();
  const activeStats: typeof rawActiveStats = [];
  for (const s of rawActiveStats) {
    if (seenActiveById.has(s.playerId)) continue;
    seenActiveById.add(s.playerId);
    activeStats.push(s);
  }

  const isInningsLive = match.status === 'LIVE' && activeInnings.status === 'LIVE';
  let strikerStat = isInningsLive
    ? activeStats.find((s) => s.playerId === activeInnings.strikerId && !s.isOut)
    : undefined;
  let nonStrikerStat = isInningsLive
    ? activeStats.find(
        (s) =>
          s.playerId === activeInnings.nonStrikerId &&
          !s.isOut &&
          s.playerId !== strikerStat?.playerId &&
          canonicalPlayerKey(s.player.name) !== (strikerStat ? canonicalPlayerKey(strikerStat.player.name) : ''),
      )
    : undefined;

  if (isInningsLive && !strikerStat) {
    strikerStat = activeStats.find(
      (s) =>
        s.player.team === activeInnings.battingTeam &&
        !s.isOut &&
        !s.didNotBat &&
        s.playerId !== nonStrikerStat?.playerId &&
        canonicalPlayerKey(s.player.name) !==
          (nonStrikerStat ? canonicalPlayerKey(nonStrikerStat.player.name) : '') &&
        (s.ballsFaced > 0 || s.runsScored > 0),
    );
  }
  if (isInningsLive && strikerStat && !nonStrikerStat) {
    nonStrikerStat = activeStats.find(
      (s) =>
        s.player.team === activeInnings.battingTeam &&
        !s.isOut &&
        !s.didNotBat &&
        (s.ballsFaced > 0 || s.runsScored > 0) &&
        s.playerId !== strikerStat!.playerId &&
        canonicalPlayerKey(s.player.name) !== canonicalPlayerKey(strikerStat!.player.name),
    );
  }
  if (
    strikerStat &&
    nonStrikerStat &&
    (strikerStat.playerId === nonStrikerStat.playerId ||
      canonicalPlayerKey(strikerStat.player.name) === canonicalPlayerKey(nonStrikerStat.player.name))
  ) {
    nonStrikerStat = undefined;
  }

  const bowlerStat = isInningsLive
    ? activeStats.find((s) => s.playerId === activeInnings.currentBowlerId)
    : undefined;
  const otherBowlerStat =
    isInningsLive && activeInnings.lastBowlerId && activeInnings.lastBowlerId !== bowlerStat?.playerId
      ? activeStats.find((s) => s.playerId === activeInnings.lastBowlerId)
      : undefined;

  const recentBalls = recentBallRows
    .reverse()
    .map((b) => formatBallRecord(b, activeInnings.battingTeam, activeInnings.bowlingTeam));

  const buildCardsForInnings = (inn: (typeof cycle.innings)[number]) => {
    const innStats = stats.filter((s) => s.inningsId === inn.id);

    const dedupedBatters = new Map<string, (typeof innStats)[number]>();
    for (const s of innStats) {
      if (
        s.player.team !== inn.battingTeam ||
        (s as any).didNotBat ||
        !(
          s.ballsFaced > 0 ||
          s.runsScored > 0 ||
          (inn.status === 'LIVE' && !s.isOut && (s.playerId === inn.strikerId || s.playerId === inn.nonStrikerId)) ||
          s.isOut
        )
      ) {
        continue;
      }
      const key = canonicalPlayerKey(s.player.name) || s.playerId;
      const existing = dedupedBatters.get(key);
      if (
        !existing ||
        s.ballsFaced > existing.ballsFaced ||
        s.runsScored > existing.runsScored ||
        (s.ballsFaced === existing.ballsFaced && s.battingOrder < existing.battingOrder)
      ) {
        dedupedBatters.set(key, s);
      }
    }

    const battingCard = Array.from(dedupedBatters.values())
      .map(toBatterSummary)
      .sort((a, b) => a.battingOrder - b.battingOrder);

    const storedYetToBat = Array.isArray((inn as any).yetToBat) ? ((inn as any).yetToBat as any[]) : null;
    const yetToBat =
      storedYetToBat && storedYetToBat.length > 0
        ? storedYetToBat
        : innStats
            .filter((s) => Boolean((s as any).didNotBat) && s.player.team === inn.battingTeam)
            .map((s) => ({
              name: s.player.name,
              isCaptain: Boolean((s as any).isCaptain),
              isKeeper: Boolean((s as any).isKeeper),
            }));

    const dedupedBowlers = new Map<string, (typeof innStats)[number]>();
    for (const s of innStats) {
      if (
        s.player.team !== inn.bowlingTeam ||
        !(
          s.ballsBowled > 0 ||
          s.widesBowled > 0 ||
          s.noBallsBowled > 0 ||
          s.wicketsTaken > 0 ||
          s.playerId === inn.currentBowlerId
        )
      ) {
        continue;
      }
      const key = canonicalPlayerKey(s.player.name) || s.playerId;
      const existing = dedupedBowlers.get(key);
      if (!existing || s.ballsBowled > existing.ballsBowled) {
        dedupedBowlers.set(key, s);
      }
    }

    const sanitizedRuns = Math.max(0, inn.totalRuns);
    const sanitizedWickets = Math.min(10, Math.max(0, inn.totalWickets));
    const sanitizedBalls = Math.max(0, inn.legalBalls);

    return {
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: sanitizedRuns,
      wickets: sanitizedWickets,
      overs: calculateOversString(sanitizedBalls),
      runRate: calculateRunRate(sanitizedRuns, sanitizedBalls),
      target: inn.target,
      extrasDetail: (inn as any).extrasDetail ?? null,
      fallOfWickets: Array.isArray((inn as any).fallOfWickets) ? (inn as any).fallOfWickets : [],
      partnerships: Array.isArray((inn as any).partnerships) ? (inn as any).partnerships : [],
      powerplays: Array.isArray((inn as any).powerplays) ? (inn as any).powerplays : [],
      yetToBat,
      battingCard,
      bowlingCard: Array.from(dedupedBowlers.values())
        .map(toBowlerSummary)
        .sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded),
    };
  };

  const allInningsScores = cycle.innings.map((inn) => ({
    inningsNumber: inn.inningsNumber,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    runs: Math.max(0, inn.totalRuns),
    wickets: Math.min(10, Math.max(0, inn.totalWickets)),
    overs: calculateOversString(Math.max(0, inn.legalBalls)),
    target: inn.target,
    status: inn.status,
  }));

  const remainingBalls =
    maxOvers > 0 ? Math.max(0, maxOvers * 6 - activeInnings.legalBalls) : null;

  const inningsCards = includeCards ? cycle.innings.map(buildCardsForInnings) : undefined;
  const activeCard = inningsCards?.find((c) => c.inningsNumber === activeInnings.inningsNumber);
  const battingCard = activeCard?.battingCard;
  const bowlingCard = activeCard?.bowlingCard;

  const analytics = includeCards
    ? computeMatchAnalytics({
        teamA: match.teamA,
        teamB: match.teamB,
        matchType: match.matchType ?? 'T20',
        matchStatus: match.status,
        providerWinProbability: (match as any).winProbability ?? null,
        inningsList: cycle.innings,
        stats,
        verifiedBalls: verifiedCycleBalls,
      })
    : undefined;

  return {
    id: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status,
    source: match.source ?? 'DEMO',
    isSimulated: match.isSimulated ?? true,
    provider: match.provider ?? null,
    matchType: match.matchType ?? 'T20',
    matchNumberLabel: (match as any).matchNumberLabel ?? null,
    rawProviderState: (match as any).rawProviderState ?? null,
    scheduledStartAt: (match as any).scheduledStartAt
      ? new Date((match as any).scheduledStartAt).toISOString()
      : null,
    scheduledEndAt: (match as any).scheduledEndAt
      ? new Date((match as any).scheduledEndAt).toISOString()
      : null,
    completedAt: (match as any).completedAt
      ? new Date((match as any).completedAt).toISOString()
      : null,
    staleStatusWarning: Boolean((match as any).staleStatusWarning),
    seriesName: match.seriesName ?? null,
    venue: match.venue ?? null,
    tossText: match.tossText ?? null,
    teamALogo: match.teamALogo ?? null,
    teamBLogo: match.teamBLogo ?? null,
    playingXi: (match as any).playingXi ?? null,
    winProbability: analytics?.winProbabilityEstimate ?? (match as any).winProbability ?? null,
    fieldSources: (match as any).fieldSources ?? null,
    lastSyncedAt: match.lastSyncedAt ? match.lastSyncedAt.toISOString() : null,
    currentCycleId: cycle.id,
    currentCycleNumber: cycle.cycleNumber,
    currentInnings: activeInnings.inningsNumber,
    currentSequence: match.currentSequence,
    currentOver,
    nextPredictionOver,
    isPredictionOpen,
    predictionLockReason,
    nextOverCountdownSeconds,
    battingTeam: activeInnings.battingTeam,
    bowlingTeam: activeInnings.bowlingTeam,
    allInningsScores,
    remainingBalls,
    partnership:
      (activeInnings as any).partnershipRuns !== null &&
      (activeInnings as any).partnershipRuns !== undefined
        ? {
            runs: Number((activeInnings as any).partnershipRuns),
            balls: Number((activeInnings as any).partnershipBalls ?? 0),
          }
        : null,
    lastWicketText: (activeInnings as any).lastWicketText ?? null,
    recentOversText: (activeInnings as any).recentOversText ?? null,
    score: {
      runs: activeInnings.totalRuns,
      wickets: activeInnings.totalWickets,
      overs: calculateOversString(activeInnings.legalBalls),
      runRate: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
      target: activeInnings.target,
      requiredRunRate: calculateRequiredRunRate(
        activeInnings.target,
        activeInnings.totalRuns,
        activeInnings.legalBalls,
      ),
    },
    striker: strikerStat ? toBatterSummary(strikerStat) : null,
    nonStriker: nonStrikerStat ? toBatterSummary(nonStrikerStat) : null,
    currentBowler: bowlerStat ? toBowlerSummary(bowlerStat) : null,
    otherBowler: otherBowlerStat ? toBowlerSummary(otherBowlerStat) : null,
    recentBalls,
    ...(includeCards ? { battingCard, bowlingCard, inningsCards, analytics } : {}),
    inningsSummary: completedInnings?.aiSummary
      ? {
          inningsNumber: completedInnings.inningsNumber,
          highlights: completedInnings.aiSummary as string[],
        }
      : null,
    resultText:
      cycle.status === 'LIVE'
        ? (cycle.resultText ?? null)
        : (cycle.resultText ?? lastCompletedCycle?.resultText ?? null),
  };
}

export async function listMatches(bypassCache = false) {
  const canUseCache = env.NODE_ENV !== 'test' && !bypassCache;
  if (canUseCache) {
    if (matchesListCache && matchesListCache.expiresAt > Date.now()) {
      return matchesListCache.data;
    }
    if (inFlightList) {
      return inFlightList;
    }
  }

  const run = async () => {
    try {
      const result = await raceTimeout(computeListMatches(), 28_000, 'LIST_MATCHES');
      if (env.NODE_ENV !== 'test') {
        matchesListCache = { data: result, expiresAt: Date.now() + 20_000 };
        lastGoodList = result;
      }
      return result;
    } catch (err) {
      if (env.NODE_ENV !== 'test' && lastGoodList) {
        return lastGoodList;
      }
      throw err;
    }
  };

  if (!canUseCache) {
    return run();
  }

  const p = run().finally(() => {
    if (inFlightList === p) {
      inFlightList = null;
    }
  });
  inFlightList = p;
  return p;
}

async function computeListMatches() {
  const matches = await withDbRetry(
    () =>
      prisma.match.findMany({
        orderBy: [{ createdAt: 'asc' }],
        select: {
          id: true,
          teamA: true,
          teamB: true,
          status: true,
          source: true,
          provider: true,
          matchType: true,
          matchNumberLabel: true,
          rawProviderState: true,
          scheduledStartAt: true,
          scheduledEndAt: true,
          completedAt: true,
          staleStatusWarning: true,
          seriesName: true,
          venue: true,
          tossText: true,
          teamALogo: true,
          teamBLogo: true,
          fieldSources: true,
          lastSyncedAt: true,
          currentCycleId: true,
          currentInnings: true,
          currentSequence: true,
          createdAt: true,
        },
      }),
    { label: 'listMatchesFind' },
  );

  const cycleIds = matches
    .map((m) => m.currentCycleId)
    .filter((id): id is string => Boolean(id));

  const liveRealCycleIds = matches
    .filter(
      (m) =>
        m.source === 'LIVE_API' &&
        m.status === 'LIVE' &&
        Boolean(m.currentCycleId) &&
        m.currentSequence > 0,
    )
    .map((m) => m.currentCycleId as string);

  const [cycles, ballRows] = await Promise.all([
    cycleIds.length > 0 && typeof prisma.matchCycle?.findMany === 'function'
      ? withDbRetry(
          () =>
            prisma.matchCycle.findMany({
              where: { id: { in: cycleIds } },
              select: {
                id: true,
                cycleNumber: true,
                resultText: true,
                innings: {
                  orderBy: { inningsNumber: 'asc' },
                  select: {
                    id: true,
                    inningsNumber: true,
                    battingTeam: true,
                    bowlingTeam: true,
                    totalRuns: true,
                    totalWickets: true,
                    legalBalls: true,
                    target: true,
                    status: true,
                  },
                },
              },
            }),
          { label: 'listMatchesCycles' },
        )
      : Promise.resolve([]),
    liveRealCycleIds.length > 0 && typeof prisma.ball?.findMany === 'function'
      ? withDbRetry(
          () =>
            prisma.ball.findMany({
              where: {
                matchCycleId: { in: liveRealCycleIds },
                OR: [{ externalBallKey: null }, { NOT: { externalBallKey: { contains: ':snap:' } } }],
              },
              distinct: ['matchId'],
              select: { matchId: true },
            }),
          { label: 'listMatchesLiveBalls' },
        )
      : Promise.resolve([]),
  ]);
  const cycleById = new Map(cycles.map((c) => [c.id, c]));

  const priority = (m: (typeof matches)[number]): number => {
    if (m.source === 'LIVE_API' && (m.status === 'LIVE' || m.status === 'DELAYED')) return 0;
    if (m.id === 'demo' || m.source === 'DEMO') return 1;
    if (m.source === 'LIVE_API' && (m.status === 'UPCOMING' || m.status === 'POSTPONED')) return 2;
    return 3;
  };

  matches.sort((a, b) => {
    const pDiff = priority(a) - priority(b);
    if (pDiff !== 0) return pDiff;
    if (priority(a) === 2) {
      const sa = (a as any).scheduledStartAt ? new Date((a as any).scheduledStartAt).getTime() : Number.MAX_SAFE_INTEGER;
      const sb = (b as any).scheduledStartAt ? new Date((b as any).scheduledStartAt).getTime() : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
    }
    const ta = (a as any).completedAt
      ? new Date((a as any).completedAt).getTime()
      : (a.lastSyncedAt?.getTime() ?? a.createdAt.getTime());
    const tb = (b as any).completedAt
      ? new Date((b as any).completedAt).getTime()
      : (b.lastSyncedAt?.getTime() ?? b.createdAt.getTime());
    return tb - ta;
  });

  const liveMatchesWithVerifiedBalls = new Set<string>();
  for (const r of ballRows) {
    liveMatchesWithVerifiedBalls.add(r.matchId);
  }

  const demoMatch = matches.find((m) => m.id === 'demo' || m.source === 'DEMO');
  const cachedDemo =
    demoMatch && env.NODE_ENV !== 'test'
      ? (snapshotCache.get(`${demoMatch.id}:false`)?.data ??
          lastGoodSnapshots.get(`${demoMatch.id}:false`) ??
          null)
      : null;

  return matches.map((m) => {
    if ((m.id === 'demo' || m.source === 'DEMO') && cachedDemo && cachedDemo.id === m.id) {
      return cachedDemo;
    }

    const cycle = m.currentCycleId ? (cycleById.get(m.currentCycleId) ?? null) : null;
    const activeInnings =
      cycle?.innings.find((inn) => inn.inningsNumber === m.currentInnings) ??
      cycle?.innings[cycle.innings.length - 1] ??
      null;

    const currentOver = activeInnings ? Math.floor(activeInnings.legalBalls / 6) : 0;
    const maxOvers = maxOversForFormat(m.matchType);
    const nextPredictionOver =
      activeInnings && activeInnings.legalBalls % 6 === 0
        ? currentOver
        : maxOvers > 0
          ? Math.min(maxOvers - 1, currentOver + 1)
          : currentOver + 1;
    const isFreshFeed =
      m.source === 'DEMO' ||
      (Boolean(m.lastSyncedAt) && Date.now() - m.lastSyncedAt!.getTime() <= 5 * 60_000);
    const isEligible =
      m.status === 'LIVE' &&
      activeInnings?.status === 'LIVE' &&
      maxOvers > 0 &&
      nextPredictionOver < maxOvers &&
      isFreshFeed &&
      (m.source === 'DEMO' || liveMatchesWithVerifiedBalls.has(m.id));

    return {
      id: m.id,
      teamA: m.teamA,
      teamB: m.teamB,
      status: m.status,
      source: m.source ?? 'LIVE_API',
      isSimulated: m.id === 'demo' || m.source === 'DEMO',
      provider: m.provider ?? null,
      matchType: m.matchType ?? 'T20',
      matchNumberLabel: (m as any).matchNumberLabel ?? null,
      rawProviderState: (m as any).rawProviderState ?? null,
      scheduledStartAt: (m as any).scheduledStartAt
        ? new Date((m as any).scheduledStartAt).toISOString()
        : null,
      scheduledEndAt: (m as any).scheduledEndAt
        ? new Date((m as any).scheduledEndAt).toISOString()
        : null,
      completedAt: (m as any).completedAt
        ? new Date((m as any).completedAt).toISOString()
        : null,
      staleStatusWarning: Boolean((m as any).staleStatusWarning),
      seriesName: m.seriesName ?? null,
      venue: m.venue ?? null,
      tossText: m.tossText ?? null,
      teamALogo: m.teamALogo ?? null,
      teamBLogo: m.teamBLogo ?? null,
      lastSyncedAt: m.lastSyncedAt ? m.lastSyncedAt.toISOString() : null,
      currentCycleId: m.currentCycleId ?? cycle?.id ?? null,
      currentCycleNumber: cycle?.cycleNumber ?? 1,
      currentInnings: activeInnings?.inningsNumber ?? m.currentInnings,
      currentSequence: m.currentSequence,
      currentOver,
      nextPredictionOver,
      isPredictionOpen: isEligible,
        battingTeam: activeInnings?.battingTeam ?? m.teamA,
        bowlingTeam: activeInnings?.bowlingTeam ?? m.teamB,
        allInningsScores: (cycle?.innings ?? []).map((inn) => ({
          inningsNumber: inn.inningsNumber,
          battingTeam: inn.battingTeam,
          bowlingTeam: inn.bowlingTeam,
          runs: inn.totalRuns,
          wickets: inn.totalWickets,
          overs: calculateOversString(inn.legalBalls),
          target: inn.target,
          status: inn.status,
        })),
        fieldSources: (m as any).fieldSources ?? null,
        score: activeInnings
          ? {
              runs: activeInnings.totalRuns,
              wickets: activeInnings.totalWickets,
              overs: calculateOversString(activeInnings.legalBalls),
              runRate: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
              target: activeInnings.target,
              requiredRunRate: calculateRequiredRunRate(
                activeInnings.target,
                activeInnings.totalRuns,
                activeInnings.legalBalls,
              ),
            }
          : {
              runs: 0,
              wickets: 0,
              overs: '0.0',
              runRate: 0,
              target: null,
              requiredRunRate: null,
            },
        striker: null,
        nonStriker: null,
        currentBowler: null,
      recentBalls: [],
      resultText: cycle?.resultText ?? null,
    };
  });
}

export async function getBallsSince(matchId: string, sinceSeq: number) {
  const match = await withDbRetry(
    () =>
      prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true, source: true },
      }),
    { label: 'getBallsSinceMatch' },
  );
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const rows = await withDbRetry(
    () =>
      prisma.ball.findMany({
        where: {
          matchId,
          seq: { gt: sinceSeq },
          OR: [
            { externalBallKey: null },
            { NOT: { externalBallKey: { contains: ':snap:' } } },
          ],
        },
        orderBy: { seq: 'asc' },
        include: {
          batter: { select: { name: true } },
          bowler: { select: { name: true } },
          commentary: { select: { text: true, source: true } },
          matchCycle: { select: { cycleNumber: true } },
        },
      }),
    { label: 'getBallsSinceRows' },
  );

  return rows.map((b) => formatBallRecord(b));
}

export async function getMatchAnalytics(matchId: string) {
  const snap = await buildMatchSnapshot(matchId, true);
  return snap.analytics ?? null;
}
