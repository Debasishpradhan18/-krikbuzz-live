import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  calculateOversString,
  calculateRequiredRunRate,
  calculateRunRate,
  T20_MAX_OVERS,
} from '../simulator/cricketRules.js';
import { ScoreAfterDelivery } from '../simulator/matchEngine.js';

function formatStrikeRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 100) / balls).toFixed(1));
}

function formatEconomy(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 6) / balls).toFixed(2));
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

export async function buildMatchSnapshot(matchId: string, includeCards = false) {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const cycle = match.currentCycleId
    ? await prisma.matchCycle.findUnique({
        where: { id: match.currentCycleId },
        include: {
          innings: {
            orderBy: { inningsNumber: 'asc' },
          },
        },
      })
    : null;

  const activeInnings =
    cycle?.innings.find((inn) => inn.inningsNumber === match.currentInnings) ??
    cycle?.innings[cycle.innings.length - 1] ??
    null;

  const completedInnings = cycle?.innings.find((inn) => inn.status === 'COMPLETED' && inn.aiSummary);

  const lastCompletedCycle = await prisma.matchCycle.findFirst({
    where: { matchId, status: 'COMPLETED' },
    orderBy: { cycleNumber: 'desc' },
    select: { resultText: true },
  });

  if (!activeInnings || !cycle) {
    return {
      id: match.id,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      currentCycleId: match.currentCycleId,
      currentCycleNumber: 1,
      currentInnings: match.currentInnings,
      currentSequence: match.currentSequence,
      currentOver: 0,
      nextPredictionOver: 0,
      isPredictionOpen: true,
      battingTeam: match.teamA,
      bowlingTeam: match.teamB,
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
      recentBalls: [],
      resultText: lastCompletedCycle?.resultText ?? null,
    };
  }

  const stats = await prisma.playerInningsStat.findMany({
    where: { inningsId: activeInnings.id },
    include: { player: true },
    orderBy: { battingOrder: 'asc' },
  });

  const currentOver = Math.floor(activeInnings.legalBalls / 6);
  const ballsInCurrentOver = await prisma.ball.count({
    where: {
      matchCycleId: cycle.id,
      innings: activeInnings.inningsNumber,
      over: currentOver,
    },
  });

  const nextPredictionOver =
    ballsInCurrentOver === 0
      ? currentOver
      : Math.min(T20_MAX_OVERS - 1, currentOver + 1);

  const existingNextOverBalls = await prisma.ball.count({
    where: {
      matchCycleId: cycle.id,
      innings: activeInnings.inningsNumber,
      over: nextPredictionOver,
    },
  });

  const isPredictionOpen =
    activeInnings.status === 'LIVE' &&
    nextPredictionOver < T20_MAX_OVERS &&
    existingNextOverBalls === 0;

  const toBatterSummary = (s: (typeof stats)[number]) => ({
    id: s.playerId,
    name: s.player.name,
    runs: s.runsScored,
    balls: s.ballsFaced,
    fours: s.fours,
    sixes: s.sixes,
    strikeRate: formatStrikeRate(s.runsScored, s.ballsFaced),
    isOut: s.isOut,
    dismissalText: s.dismissalText,
  });

  const toBowlerSummary = (s: (typeof stats)[number]) => ({
    id: s.playerId,
    name: s.player.name,
    overs: calculateOversString(s.ballsBowled),
    runsConceded: s.runsConceded,
    wickets: s.wicketsTaken,
    economy: formatEconomy(s.runsConceded, s.ballsBowled),
  });

  const strikerStat = stats.find((s) => s.playerId === activeInnings.strikerId);
  const nonStrikerStat = stats.find((s) => s.playerId === activeInnings.nonStrikerId);
  const bowlerStat = stats.find((s) => s.playerId === activeInnings.currentBowlerId);

  const recentBallRows = await prisma.ball.findMany({
    where: {
      matchId,
      matchCycleId: cycle.id,
    },
    orderBy: { seq: 'desc' },
    take: includeCards ? 24 : 12,
    include: {
      batter: { select: { name: true } },
      bowler: { select: { name: true } },
      commentary: { select: { text: true, source: true } },
    },
  });

  const recentBalls = recentBallRows
    .reverse()
    .map((b) => formatBallRecord(b, activeInnings.battingTeam, activeInnings.bowlingTeam));

  const battingCard = includeCards
    ? stats
        .filter((s) => s.player.team === activeInnings.battingTeam && (s.ballsFaced > 0 || s.playerId === activeInnings.strikerId || s.playerId === activeInnings.nonStrikerId || s.isOut))
        .map(toBatterSummary)
    : undefined;

  const bowlingCard = includeCards
    ? stats
        .filter((s) => s.player.team === activeInnings.bowlingTeam && (s.ballsBowled > 0 || s.widesBowled > 0 || s.noBallsBowled > 0 || s.playerId === activeInnings.currentBowlerId))
        .map(toBowlerSummary)
    : undefined;

  return {
    id: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    status: match.status,
    currentCycleId: cycle.id,
    currentCycleNumber: cycle.cycleNumber,
    currentInnings: activeInnings.inningsNumber,
    currentSequence: match.currentSequence,
    currentOver,
    nextPredictionOver,
    isPredictionOpen,
    battingTeam: activeInnings.battingTeam,
    bowlingTeam: activeInnings.bowlingTeam,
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
    recentBalls,
    ...(includeCards ? { battingCard, bowlingCard } : {}),
    inningsSummary: completedInnings?.aiSummary
      ? {
          inningsNumber: completedInnings.inningsNumber,
          highlights: completedInnings.aiSummary as string[],
        }
      : null,
    resultText: lastCompletedCycle?.resultText ?? null,
  };
}

export async function listMatches() {
  const matches = await prisma.match.findMany({
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });

  const snapshots = await Promise.all(matches.map((m) => buildMatchSnapshot(m.id, false)));
  return snapshots;
}

export async function getBallsSince(matchId: string, sinceSeq: number) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const rows = await prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: sinceSeq },
    },
    orderBy: { seq: 'asc' },
    include: {
      batter: { select: { name: true } },
      bowler: { select: { name: true } },
      commentary: { select: { text: true, source: true } },
      matchCycle: { select: { cycleNumber: true } },
    },
  });

  return rows.map((b) => formatBallRecord(b));
}
