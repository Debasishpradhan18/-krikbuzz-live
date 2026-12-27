import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import { canonicalPlayerKey } from '../cricketData/types.js';
import {
  calculateOversString,
  calculateRequiredRunRate,
  calculateRunRate,
  T20_MAX_LEGAL_BALLS,
} from '../simulator/cricketRules.js';
import {
  computeStatisticalWinProbability,
  StatisticalWinProbability,
} from './cricketAnalyticsService.js';

export interface VerifiedBatterStat {
  name: string;
  team: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
}

export interface VerifiedBowlerStat {
  name: string;
  team: string;
  overs: string;
  runsConceded: number;
  wickets: number;
}

export interface VerifiedLastOver {
  innings: number;
  over: number;
  totalRuns: number;
  wickets: number;
  deliveries: string[];
}

export interface VerifiedInningsSummary {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
}

export interface VerifiedMatchStats {
  matchId: string;
  teamA: string;
  teamB: string;
  status: string;
  source: string;
  matchType: string;
  venue: string | null;
  tossText: string | null;
  resultText: string | null;
  lastWicketText?: string | null;
  partnership?: { runs: number; balls: number } | null;
  cycleNumber: number;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  runRate: number;
  target: number | null;
  runsRequired: number | null;
  ballsRemaining: number;
  requiredRunRate: number | null;
  inningsSummaries: VerifiedInningsSummary[];
  striker: VerifiedBatterStat | null;
  nonStriker: VerifiedBatterStat | null;
  currentBowler: VerifiedBowlerStat | null;
  topScorers: VerifiedBatterStat[];
  topBowlers: VerifiedBowlerStat[];
  totalFours: number;
  totalSixes: number;
  totalBoundaries: number;
  lastOver: VerifiedLastOver | null;
  totalDeliveriesInCycle: number;
  winProbability: StatisticalWinProbability;
  asOfTimestamp: string;
  scoreSummary: string;
}

function maxBallsForMatchFormat(mt?: string | null): number {
  const up = (mt ?? 'T20').toUpperCase();
  if (up.includes('TEST') || up.includes('FIRST CLASS') || up === 'FC') return 0;
  if (up.includes('ODI') || up.includes('LIST A')) return 300;
  if (up.includes('T10')) return 60;
  return T20_MAX_LEGAL_BALLS;
}

export async function getVerifiedMatchStats(matchId: string): Promise<VerifiedMatchStats> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const cycle = match.currentCycleId
    ? await prisma.matchCycle.findUnique({
        where: { id: match.currentCycleId },
        include: {
          innings: { orderBy: { inningsNumber: 'asc' } },
        },
      })
    : null;

  const activeInnings =
    cycle?.innings.find((i) => i.inningsNumber === match.currentInnings) ??
    cycle?.innings[cycle.innings.length - 1] ??
    null;

  if (!cycle || !activeInnings) {
    return {
      matchId: match.id,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status ?? 'LIVE',
      source: match.source ?? 'DEMO',
      matchType: match.matchType ?? 'T20',
      venue: match.venue ?? null,
      tossText: match.tossText ?? null,
      resultText: cycle?.resultText ?? null,
      lastWicketText: null,
      partnership: null,
      cycleNumber: 1,
      currentInnings: 1,
      battingTeam: match.teamA,
      bowlingTeam: match.teamB,
      runs: 0,
      wickets: 0,
      overs: '0.0',
      legalBalls: 0,
      runRate: 0,
      target: null,
      runsRequired: null,
      ballsRemaining: T20_MAX_LEGAL_BALLS,
      requiredRunRate: null,
      inningsSummaries: [],
      striker: null,
      nonStriker: null,
      currentBowler: null,
      topScorers: [],
      topBowlers: [],
      totalFours: 0,
      totalSixes: 0,
      totalBoundaries: 0,
      lastOver: null,
      totalDeliveriesInCycle: 0,
      winProbability: {
        available: false,
        reason: 'Match play has not started yet.',
      },
      asOfTimestamp: (match.lastSyncedAt ?? new Date()).toISOString(),
      scoreSummary: `${match.teamA} vs ${match.teamB} (${match.status ?? 'UPCOMING'})`,
    };
  }

  const inningsIds = cycle.innings.map((i) => i.id);
  const allStats = await prisma.playerInningsStat.findMany({
    where: { inningsId: { in: inningsIds } },
    include: { player: true },
  });

  const activeStats = allStats.filter((s) => s.inningsId === activeInnings.id);

  const toBatter = (s: (typeof allStats)[number]): VerifiedBatterStat => ({
    name: s.player.name,
    team: s.player.team,
    runs: Math.max(0, s.runsScored),
    balls: Math.max(0, s.ballsFaced),
    fours: Math.max(0, s.fours),
    sixes: Math.max(0, s.sixes),
    isOut: s.isOut,
  });

  const toBowler = (s: (typeof allStats)[number]): VerifiedBowlerStat => ({
    name: s.player.name,
    team: s.player.team,
    overs: calculateOversString(Math.max(0, s.ballsBowled)),
    runsConceded: Math.max(0, s.runsConceded),
    wickets: Math.min(10, Math.max(0, s.wicketsTaken)),
  });

  const isInnLive = match.status === 'LIVE' && activeInnings.status === 'LIVE';
  const strikerRow = isInnLive
    ? activeStats.find((s) => s.playerId === activeInnings.strikerId && !s.isOut)
    : undefined;
  const nonStrikerRow = isInnLive
    ? activeStats.find(
        (s) =>
          s.playerId === activeInnings.nonStrikerId &&
          !s.isOut &&
          s.playerId !== strikerRow?.playerId &&
          canonicalPlayerKey(s.player.name) !== (strikerRow ? canonicalPlayerKey(strikerRow.player.name) : ''),
      )
    : undefined;
  const bowlerRow = isInnLive
    ? activeStats.find((s) => s.playerId === activeInnings.currentBowlerId)
    : undefined;

  const dedupedBattedMap = new Map<string, (typeof allStats)[number]>();
  for (const s of allStats) {
    if (!(s.ballsFaced > 0 || s.runsScored > 0)) continue;
    const k = `${s.inningsId}:${canonicalPlayerKey(s.player.name)}`;
    const prev = dedupedBattedMap.get(k);
    if (!prev || s.runsScored > prev.runsScored || s.ballsFaced > prev.ballsFaced) {
      dedupedBattedMap.set(k, s);
    }
  }
  const battedRows = Array.from(dedupedBattedMap.values());
  const maxRuns = battedRows.reduce((max, s) => Math.max(max, s.runsScored), 0);
  const topScorers =
    maxRuns > 0
      ? battedRows.filter((s) => s.runsScored === maxRuns).map(toBatter)
      : battedRows.slice(0, 1).map(toBatter);

  const dedupedBowledMap = new Map<string, (typeof allStats)[number]>();
  for (const s of allStats) {
    if (!(s.ballsBowled > 0 || s.wicketsTaken > 0)) continue;
    const k = `${s.inningsId}:${canonicalPlayerKey(s.player.name)}`;
    const prev = dedupedBowledMap.get(k);
    if (!prev || s.wicketsTaken > prev.wicketsTaken || s.ballsBowled > prev.ballsBowled) {
      dedupedBowledMap.set(k, s);
    }
  }
  const bowledRows = Array.from(dedupedBowledMap.values());
  const maxWickets = bowledRows.reduce((max, s) => Math.max(max, s.wicketsTaken), 0);
  const topBowlers =
    maxWickets > 0 ? bowledRows.filter((s) => s.wicketsTaken === maxWickets).map(toBowler) : [];

  const totalFours = battedRows.reduce((sum, s) => sum + s.fours, 0);
  const totalSixes = battedRows.reduce((sum, s) => sum + s.sixes, 0);

  const allCycleBalls = await prisma.ball.findMany({
    where: { matchCycleId: cycle.id },
    orderBy: { seq: 'asc' },
    select: {
      innings: true,
      over: true,
      runs: true,
      extras: true,
      extraType: true,
      isWicket: true,
      externalBallKey: true,
    },
  });
  // Do not treat aggregate API snapshot markers (:snap:) as ball-by-ball overs
  const cycleBalls = allCycleBalls.filter(
    (b) => !b.externalBallKey || !b.externalBallKey.includes(':snap:'),
  );

  let lastOver: VerifiedLastOver | null = null;
  if (cycleBalls.length > 0) {
    const completedOver = Math.floor(activeInnings.legalBalls / 6) - 1;
    const targetInningsNum =
      completedOver >= 0 ? activeInnings.inningsNumber : activeInnings.inningsNumber === 2 ? 1 : 1;
    const ballsInTargetInnings = cycleBalls.filter((b) => b.innings === targetInningsNum);
    const overToInspect =
      completedOver >= 0
        ? completedOver
        : ballsInTargetInnings.length > 0
          ? ballsInTargetInnings[ballsInTargetInnings.length - 1].over
          : 0;

    const overBalls = ballsInTargetInnings.filter((b) => b.over === overToInspect);
    if (overBalls.length > 0) {
      lastOver = {
        innings: targetInningsNum,
        over: overToInspect,
        totalRuns: overBalls.reduce((sum, b) => sum + b.runs + b.extras, 0),
        wickets: overBalls.filter((b) => b.isWicket).length,
        deliveries: overBalls.map((b) => {
          if (b.isWicket) return 'W';
          if (b.extraType === 'WIDE') return `${b.extras}wd`;
          if (b.extraType === 'NO_BALL') return `${b.runs + b.extras}nb`;
          return String(b.runs);
        }),
      };
    }
  }

  const runsRequired =
    activeInnings.target !== null
      ? Math.max(0, activeInnings.target - activeInnings.totalRuns)
      : null;

  const formatMaxBalls = maxBallsForMatchFormat(match.matchType);
  const oversStr = calculateOversString(activeInnings.legalBalls);
  const asOfIso = (match.lastSyncedAt ?? (activeInnings as any).updatedAt ?? new Date()).toISOString();
  const scoreSummary = `${activeInnings.battingTeam} ${activeInnings.totalRuns}/${activeInnings.totalWickets} (${oversStr} ov)`;

  const rawProviderWp = (match as { winProbability?: unknown }).winProbability;
  const parsedProviderWp =
    rawProviderWp &&
    typeof rawProviderWp === 'object' &&
    typeof (rawProviderWp as Record<string, unknown>).team1Percent === 'number' &&
    typeof (rawProviderWp as Record<string, unknown>).team2Percent === 'number'
      ? {
          team1Name: String((rawProviderWp as Record<string, unknown>).team1Name || match.teamA),
          team1Percent: Number((rawProviderWp as Record<string, unknown>).team1Percent),
          team2Name: String((rawProviderWp as Record<string, unknown>).team2Name || match.teamB),
          team2Percent: Number((rawProviderWp as Record<string, unknown>).team2Percent),
          drawPercent: Number((rawProviderWp as Record<string, unknown>).drawPercent ?? 0),
        }
      : null;

  const winProbability = computeStatisticalWinProbability({
    teamA: match.teamA,
    teamB: match.teamB,
    matchType: match.matchType ?? 'T20',
    matchStatus: match.status ?? 'LIVE',
    providerWinProbability: parsedProviderWp,
    activeInn: activeInnings,
  });

  return {
    matchId: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status ?? 'LIVE',
    source: match.source ?? 'DEMO',
    matchType: match.matchType ?? 'T20',
    venue: match.venue ?? null,
    tossText: match.tossText ?? null,
    resultText: cycle.resultText ?? null,
    lastWicketText: (activeInnings as any).lastWicketText ?? null,
    partnership:
      (activeInnings as any).partnershipRuns !== null &&
      (activeInnings as any).partnershipRuns !== undefined
        ? {
            runs: Number((activeInnings as any).partnershipRuns),
            balls: Number((activeInnings as any).partnershipBalls ?? 0),
          }
        : null,
    cycleNumber: cycle.cycleNumber,
    currentInnings: activeInnings.inningsNumber,
    battingTeam: activeInnings.battingTeam,
    bowlingTeam: activeInnings.bowlingTeam,
    runs: activeInnings.totalRuns,
    wickets: activeInnings.totalWickets,
    overs: oversStr,
    legalBalls: activeInnings.legalBalls,
    runRate: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
    target: activeInnings.target,
    runsRequired,
    ballsRemaining:
      formatMaxBalls > 0 ? Math.max(0, formatMaxBalls - activeInnings.legalBalls) : 0,
    requiredRunRate:
      formatMaxBalls > 0
        ? calculateRequiredRunRate(
            activeInnings.target,
            activeInnings.totalRuns,
            activeInnings.legalBalls,
            formatMaxBalls,
          )
        : null,
    inningsSummaries: cycle.innings.map((inn) => ({
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      bowlingTeam: inn.bowlingTeam,
      runs: inn.totalRuns,
      wickets: inn.totalWickets,
      overs: calculateOversString(inn.legalBalls),
    })),
    striker: strikerRow ? toBatter(strikerRow) : null,
    nonStriker: nonStrikerRow ? toBatter(nonStrikerRow) : null,
    currentBowler: bowlerRow ? toBowler(bowlerRow) : null,
    topScorers,
    topBowlers,
    totalFours,
    totalSixes,
    totalBoundaries: totalFours + totalSixes,
    lastOver,
    totalDeliveriesInCycle: cycleBalls.length,
    winProbability,
    asOfTimestamp: asOfIso,
    scoreSummary,
  };
}
