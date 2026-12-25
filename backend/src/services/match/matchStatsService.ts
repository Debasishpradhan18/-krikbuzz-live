import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  calculateOversString,
  calculateRequiredRunRate,
  calculateRunRate,
  T20_MAX_LEGAL_BALLS,
} from '../simulator/cricketRules.js';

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

export interface VerifiedMatchStats {
  matchId: string;
  teamA: string;
  teamB: string;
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
    runs: s.runsScored,
    balls: s.ballsFaced,
    fours: s.fours,
    sixes: s.sixes,
    isOut: s.isOut,
  });

  const toBowler = (s: (typeof allStats)[number]): VerifiedBowlerStat => ({
    name: s.player.name,
    team: s.player.team,
    overs: calculateOversString(s.ballsBowled),
    runsConceded: s.runsConceded,
    wickets: s.wicketsTaken,
  });

  const strikerRow = activeStats.find((s) => s.playerId === activeInnings.strikerId);
  const nonStrikerRow = activeStats.find((s) => s.playerId === activeInnings.nonStrikerId);
  const bowlerRow = activeStats.find((s) => s.playerId === activeInnings.currentBowlerId);

  const battedRows = allStats.filter((s) => s.ballsFaced > 0 || s.runsScored > 0);
  const maxRuns = battedRows.reduce((max, s) => Math.max(max, s.runsScored), 0);
  const topScorers =
    maxRuns > 0
      ? battedRows
          .filter((s) => s.runsScored === maxRuns)
          .map(toBatter)
      : battedRows.slice(0, 1).map(toBatter);

  const bowledRows = allStats.filter((s) => s.ballsBowled > 0 || s.wicketsTaken > 0);
  const maxWickets = bowledRows.reduce((max, s) => Math.max(max, s.wicketsTaken), 0);
  const topBowlers =
    maxWickets > 0
      ? bowledRows
          .filter((s) => s.wicketsTaken === maxWickets)
          .map(toBowler)
      : [];

  const totalFours = allStats.reduce((sum, s) => sum + s.fours, 0);
  const totalSixes = allStats.reduce((sum, s) => sum + s.sixes, 0);

  const cycleBalls = await prisma.ball.findMany({
    where: { matchCycleId: cycle.id },
    orderBy: { seq: 'asc' },
    select: {
      innings: true,
      over: true,
      runs: true,
      extras: true,
      extraType: true,
      isWicket: true,
    },
  });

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

  return {
    matchId: match.id,
    teamA: match.teamA,
    teamB: match.teamB,
    cycleNumber: cycle.cycleNumber,
    currentInnings: activeInnings.inningsNumber,
    battingTeam: activeInnings.battingTeam,
    bowlingTeam: activeInnings.bowlingTeam,
    runs: activeInnings.totalRuns,
    wickets: activeInnings.totalWickets,
    overs: calculateOversString(activeInnings.legalBalls),
    legalBalls: activeInnings.legalBalls,
    runRate: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
    target: activeInnings.target,
    runsRequired,
    ballsRemaining: Math.max(0, T20_MAX_LEGAL_BALLS - activeInnings.legalBalls),
    requiredRunRate: calculateRequiredRunRate(
      activeInnings.target,
      activeInnings.totalRuns,
      activeInnings.legalBalls,
    ),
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
  };
}
