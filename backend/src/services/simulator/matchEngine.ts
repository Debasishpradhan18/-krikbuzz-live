import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { invalidateLeaderboardCache } from '../leaderboard/leaderboardService.js';
import {
  calculateOversString,
  calculatePredictionPoints,
  calculateRequiredRunRate,
  calculateRunRate,
  classifyPredictionBucket,
  fromPrismaBucket,
  GeneratedDelivery,
  generateWeightedDelivery,
  isInningsComplete,
  MAX_WICKETS,
  toPrismaBucket,
  WicketTypeStr,
} from './cricketRules.js';
import {
  DEFAULT_SQUADS,
  createNewMatchCycle,
  ensureDemoMatchExists,
  initializeInnings,
} from './matchBootstrap.js';

export interface ScoreAfterDelivery {
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRunRate: number | null;
}

export interface CommittedBallEvent {
  type: 'ball';
  id: string;
  seq: number;
  matchId: string;
  cycleId: string;
  cycleNumber: number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType: 'NONE' | 'WIDE' | 'NO_BALL';
  isWicket: boolean;
  wicketType: WicketTypeStr;
  isLegal: boolean;
  batter: string;
  bowler: string;
  battingTeam: string;
  bowlingTeam: string;
  score: ScoreAfterDelivery;
  createdAt: string;
}

export interface SimulationPostCommitHooks {
  onBallCommitted?: (event: CommittedBallEvent) => void;
  onOverSettled?: (payload: {
    matchId: string;
    cycleId: string;
    innings: number;
    settledOver: number;
  }) => void;
  onInningsCompleted?: (payload: {
    matchId: string;
    cycleId: string;
    inningsId: string;
    inningsNumber: number;
    resultText: string | null;
  }) => void;
}

const hooks: SimulationPostCommitHooks = {};

export function registerSimulationHooks(newHooks: SimulationPostCommitHooks): void {
  Object.assign(hooks, newHooks);
}

export function clearSimulationHooks(): void {
  hooks.onBallCommitted = undefined;
  hooks.onOverSettled = undefined;
  hooks.onInningsCompleted = undefined;
}

// Per-match mutex queue prevents overlapping ticks, manual admin triggers, or prediction lock races.
const matchMutexes = new Map<string, Promise<unknown>>();

export function runWithMatchLock<T>(matchId: string, task: () => Promise<T>): Promise<T> {
  const previous = matchMutexes.get(matchId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  const settled = next.catch(() => undefined);
  matchMutexes.set(matchId, settled);
  void settled.then(() => {
    if (matchMutexes.get(matchId) === settled) {
      matchMutexes.delete(matchId);
    }
  });
  return next;
}

function formatDismissalText(wicketType: WicketTypeStr, bowlerName: string): string {
  switch (wicketType) {
    case 'BOWLED':
      return `b ${bowlerName}`;
    case 'CAUGHT':
      return `c & b ${bowlerName}`;
    case 'LBW':
      return `lbw b ${bowlerName}`;
    case 'STUMPED':
      return `stumped b ${bowlerName}`;
    case 'RUN_OUT':
      return 'run out';
    default:
      return 'out';
  }
}

interface SquadPlayer {
  id: string;
  name: string;
  team: string;
  role: string;
  battingOrder: number;
}

let cachedPlayersByTeam: Map<string, SquadPlayer[]> | null = null;

async function getSquadPlayers(
  battingTeam: string,
  bowlingTeam: string,
): Promise<{ battingPlayers: SquadPlayer[]; bowlingPlayers: SquadPlayer[] }> {
  if (env.NODE_ENV !== 'test' && cachedPlayersByTeam) {
    const bat = cachedPlayersByTeam.get(battingTeam);
    const bowl = cachedPlayersByTeam.get(bowlingTeam);
    if (bat && bat.length > 0 && bowl && bowl.length > 0) {
      return { battingPlayers: bat, bowlingPlayers: bowl };
    }
  }

  const expectedBatNames = DEFAULT_SQUADS.filter((p) => p.team === battingTeam).map((p) => p.name);
  const expectedBowlNames = DEFAULT_SQUADS.filter((p) => p.team === bowlingTeam).map((p) => p.name);

  const [rawBattingPlayers, rawBowlingPlayers] = await Promise.all([
    prisma.player.findMany({
      where: {
        team: battingTeam,
        ...(expectedBatNames.length > 0 ? { name: { in: expectedBatNames } } : {}),
      },
      orderBy: { battingOrder: 'asc' },
    }),
    prisma.player.findMany({
      where: {
        team: bowlingTeam,
        ...(expectedBowlNames.length > 0 ? { name: { in: expectedBowlNames } } : {}),
      },
      orderBy: { battingOrder: 'asc' },
    }),
  ]);

  const dedupeSquad = (rows: SquadPlayer[]) => {
    const byOrder = new Map<number, SquadPlayer>();
    for (const r of rows) {
      if (!byOrder.has(r.battingOrder)) byOrder.set(r.battingOrder, r);
    }
    return Array.from(byOrder.values()).sort((a, b) => a.battingOrder - b.battingOrder);
  };

  const battingPlayers = dedupeSquad(rawBattingPlayers);
  const bowlingPlayers = dedupeSquad(rawBowlingPlayers);

  if (env.NODE_ENV !== 'test' && battingPlayers.length > 0 && bowlingPlayers.length > 0) {
    if (!cachedPlayersByTeam) cachedPlayersByTeam = new Map();
    cachedPlayersByTeam.set(battingTeam, battingPlayers);
    cachedPlayersByTeam.set(bowlingTeam, bowlingPlayers);
  }

  return { battingPlayers, bowlingPlayers };
}

function pickOpeningLineup(
  nextBattingPlayers: SquadPlayer[],
  nextBowlingPlayers: SquadPlayer[],
) {
  const bowlingCandidates = nextBowlingPlayers.filter(
    (p) => p.role === 'BOWLER' || p.role === 'ALL_ROUNDER',
  );
  const openingBowler =
    bowlingCandidates[bowlingCandidates.length - 1] ??
    nextBowlingPlayers[nextBowlingPlayers.length - 1];

  return {
    strikerId: nextBattingPlayers[0].id,
    nonStrikerId: nextBattingPlayers[1].id,
    currentBowlerId: openingBowler.id,
    statRows: [...nextBattingPlayers, ...nextBowlingPlayers],
  };
}

export async function simulateNextBall(
  matchId: string = 'demo',
  deliveryOverride?: GeneratedDelivery,
): Promise<CommittedBallEvent> {
  return runWithMatchLock(matchId, async () => {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      include: {
        cycles: {
          where: { status: 'LIVE' },
          orderBy: { cycleNumber: 'desc' },
          take: 1,
          include: {
            innings: {
              where: { status: 'LIVE' },
              orderBy: { inningsNumber: 'desc' },
              take: 1,
            },
          },
        },
      },
    });
    if (!match) {
      throw new AppError(404, `Match '${matchId}' not found`);
    }
    if (match.source === 'LIVE_API' || match.isSimulated === false) {
      throw new AppError(
        400,
        'Simulation is only permitted on DEMO matches; live API matches cannot be simulated.',
      );
    }

    const includedCycle = (match as unknown as { cycles?: Array<any> }).cycles?.[0] ?? null;

    let cycle =
      includedCycle && includedCycle.id === match.currentCycleId
        ? includedCycle
        : match.currentCycleId
          ? await prisma.matchCycle.findUnique({ where: { id: match.currentCycleId } })
          : null;

    let currentInningsNum = match.currentInnings;

    if (!cycle || cycle.status !== 'LIVE') {
      cycle = await prisma.$transaction(async (tx) => {
        const latestCycle = await tx.matchCycle.findFirst({
          where: { matchId },
          orderBy: { cycleNumber: 'desc' },
        });
        const nextNum = latestCycle ? latestCycle.cycleNumber + 1 : 1;
        return createNewMatchCycle(tx, matchId, match.teamA, match.teamB, nextNum);
      });
      currentInningsNum = 1;
    }

    const includedInnings =
      cycle?.innings?.find((inn: any) => inn.inningsNumber === currentInningsNum && inn.status === 'LIVE') ??
      null;

    let innings =
      includedInnings ??
      (await prisma.innings.findFirst({
        where: {
          matchCycleId: cycle.id,
          inningsNumber: currentInningsNum,
          status: 'LIVE',
        },
      }));

    if (!innings) {
      innings = await prisma.$transaction(async (tx) =>
        initializeInnings(tx, {
          matchCycleId: cycle!.id,
          inningsNumber: currentInningsNum,
          battingTeam: match.teamA,
          bowlingTeam: match.teamB,
          target: null,
        }),
      );
    }

    const { battingPlayers, bowlingPlayers } = await getSquadPlayers(
      innings.battingTeam,
      innings.bowlingTeam,
    );

    const striker =
      battingPlayers.find((p) => p.id === innings.strikerId) ?? battingPlayers[0];
    const nonStriker =
      battingPlayers.find((p) => p.id === innings.nonStrikerId) ?? battingPlayers[1];
    const bowlerCandidates = bowlingPlayers.filter(
      (p) => p.role === 'BOWLER' || p.role === 'ALL_ROUNDER',
    );
    const bowlerPool = bowlerCandidates.length > 0 ? bowlerCandidates : bowlingPlayers;
    const bowler =
      bowlerPool.find((p) => p.id === innings.currentBowlerId) ?? bowlerPool[0];

    const delivery = deliveryOverride ?? generateWeightedDelivery();
    const currentOver = Math.floor(innings.legalBalls / 6);
    const ballNumberInOver = (innings.legalBalls % 6) + 1;

    const totalRunsAfter = innings.totalRuns + delivery.runs + delivery.extras;
    const totalWicketsAfter = innings.totalWickets + (delivery.isWicket ? 1 : 0);
    const legalBallsAfter = innings.legalBalls + (delivery.isLegal ? 1 : 0);

    const scoreAfterDelivery: ScoreAfterDelivery = {
      runs: totalRunsAfter,
      wickets: totalWicketsAfter,
      overs: calculateOversString(legalBallsAfter),
      runRate: calculateRunRate(totalRunsAfter, legalBallsAfter),
      target: innings.target,
      requiredRunRate: calculateRequiredRunRate(
        innings.target,
        totalRunsAfter,
        legalBallsAfter,
      ),
    };

    const nextSeq = match.currentSequence + 1;
    const ballId = randomUUID();
    const now = new Date();

    // Compute next batter/bowler rotation
    let nextStrikerId = striker.id;
    let nextNonStrikerId = nonStriker.id;
    let nextBatterOrder = innings.nextBatterOrder;
    let nextBowlerId = bowler.id;
    let nextLastBowlerId = innings.lastBowlerId;

    if (delivery.runs % 2 === 1) {
      [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
    }

    if (delivery.isWicket && totalWicketsAfter < MAX_WICKETS) {
      const incomingBatter = battingPlayers.find((p) => p.battingOrder === nextBatterOrder);
      if (incomingBatter) {
        nextStrikerId = incomingBatter.id;
        nextBatterOrder += 1;
      }
    }

    const overJustCompleted =
      delivery.isLegal && legalBallsAfter > 0 && legalBallsAfter % 6 === 0;

    const inningsFinished = isInningsComplete({
      totalRuns: totalRunsAfter,
      totalWickets: totalWicketsAfter,
      legalBalls: legalBallsAfter,
      target: innings.target,
    });

    if (overJustCompleted && !inningsFinished) {
      [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
      const currentIdx = bowlerPool.findIndex((p) => p.id === bowler.id);
      const rotatedBowler = bowlerPool[(currentIdx + 1) % bowlerPool.length] ?? bowler;
      if (rotatedBowler.id !== bowler.id) {
        nextLastBowlerId = bowler.id;
        nextBowlerId = rotatedBowler.id;
      }
    }

    // Fetch pending predictions & prior balls in this over BEFORE the atomic write batch if needed
    let pendingPredictions: Array<{
      id: string;
      bucket: 'ZERO_TO_FIVE' | 'SIX_TO_TEN' | 'ELEVEN_PLUS';
    }> = [];
    let actualBucketPrisma: 'ZERO_TO_FIVE' | 'SIX_TO_TEN' | 'ELEVEN_PLUS' | null = null;
    let actualBucketStr: '0-5' | '6-10' | '11+' | null = null;

    if (overJustCompleted) {
      const [pendingRows, priorOverBalls] = await Promise.all([
        prisma.prediction.findMany({
          where: {
            matchCycleId: cycle.id,
            innings: innings.inningsNumber,
            over: currentOver,
            status: 'PENDING',
          },
          select: { id: true, bucket: true },
        }),
        prisma.ball.findMany({
          where: {
            matchCycleId: cycle.id,
            innings: innings.inningsNumber,
            over: currentOver,
          },
          select: { runs: true, extras: true },
        }),
      ]);

      pendingPredictions = pendingRows;
      if (pendingPredictions.length > 0) {
        const priorRuns = priorOverBalls.reduce((sum, b) => sum + b.runs + b.extras, 0);
        const totalOverRuns = priorRuns + delivery.runs + delivery.extras;
        actualBucketStr = classifyPredictionBucket(totalOverRuns);
        actualBucketPrisma = toPrismaBucket(actualBucketStr);
      }
    }

    const bowlerCreditWicket = delivery.isWicket && delivery.wicketType !== 'RUN_OUT' ? 1 : 0;

    // Determine single Match.update payload including any innings/cycle transition
    let nextMatchCycleId = cycle.id;
    let nextMatchInnings = innings.inningsNumber;
    let resultText: string | null = null;

    const ops: Prisma.PrismaPromise<unknown>[] = [
      prisma.ball.create({
        data: {
          id: ballId,
          matchId,
          matchCycleId: cycle.id,
          innings: innings.inningsNumber,
          seq: nextSeq,
          over: currentOver,
          ball: ballNumberInOver,
          batterId: striker.id,
          bowlerId: bowler.id,
          runs: delivery.runs,
          extras: delivery.extras,
          extraType: delivery.extraType,
          isWicket: delivery.isWicket,
          wicketType: delivery.wicketType,
          isLegal: delivery.isLegal,
          scoreAfterDelivery: scoreAfterDelivery as unknown as Prisma.InputJsonValue,
          createdAt: now,
        },
      }),
      prisma.playerInningsStat.upsert({
        where: {
          inningsId_playerId: {
            inningsId: innings.id,
            playerId: striker.id,
          },
        },
        update: {
          runsScored: { increment: delivery.runs },
          ballsFaced: { increment: delivery.extraType === 'WIDE' ? 0 : 1 },
          fours: { increment: delivery.runs === 4 ? 1 : 0 },
          sixes: { increment: delivery.runs === 6 ? 1 : 0 },
          ...(delivery.isWicket
            ? {
                isOut: true,
                dismissalText: formatDismissalText(delivery.wicketType, bowler.name),
              }
            : {}),
        },
        create: {
          inningsId: innings.id,
          playerId: striker.id,
          battingOrder: striker.battingOrder,
          runsScored: delivery.runs,
          ballsFaced: delivery.extraType === 'WIDE' ? 0 : 1,
          fours: delivery.runs === 4 ? 1 : 0,
          sixes: delivery.runs === 6 ? 1 : 0,
          isOut: delivery.isWicket,
          dismissalText: delivery.isWicket
            ? formatDismissalText(delivery.wicketType, bowler.name)
            : null,
        },
      }),
      prisma.playerInningsStat.upsert({
        where: {
          inningsId_playerId: {
            inningsId: innings.id,
            playerId: bowler.id,
          },
        },
        update: {
          ballsBowled: { increment: delivery.isLegal ? 1 : 0 },
          runsConceded: { increment: delivery.runs + delivery.extras },
          wicketsTaken: { increment: bowlerCreditWicket },
          widesBowled: { increment: delivery.extraType === 'WIDE' ? 1 : 0 },
          noBallsBowled: { increment: delivery.extraType === 'NO_BALL' ? 1 : 0 },
        },
        create: {
          inningsId: innings.id,
          playerId: bowler.id,
          battingOrder: bowler.battingOrder,
          ballsBowled: delivery.isLegal ? 1 : 0,
          runsConceded: delivery.runs + delivery.extras,
          wicketsTaken: bowlerCreditWicket,
          widesBowled: delivery.extraType === 'WIDE' ? 1 : 0,
          noBallsBowled: delivery.extraType === 'NO_BALL' ? 1 : 0,
        },
      }),
      prisma.innings.update({
        where: { id: innings.id },
        data: {
          totalRuns: totalRunsAfter,
          totalWickets: totalWicketsAfter,
          legalBalls: legalBallsAfter,
          strikerId: nextStrikerId,
          nonStrikerId: nextNonStrikerId,
          currentBowlerId: nextBowlerId,
          lastBowlerId: nextLastBowlerId,
          nextBatterOrder,
          status: inningsFinished ? 'COMPLETED' : 'LIVE',
        },
      }),
    ];

    if (overJustCompleted && actualBucketPrisma && actualBucketStr) {
      for (const pred of pendingPredictions) {
        const points = calculatePredictionPoints(fromPrismaBucket(pred.bucket), actualBucketStr);
        ops.push(
          prisma.prediction.updateMany({
            where: {
              id: pred.id,
              status: 'PENDING',
            },
            data: {
              actualBucket: actualBucketPrisma,
              points,
              status: 'SETTLED',
              settledAt: now,
            },
          }),
        );
      }
    }

    if (inningsFinished) {
      ops.push(
        prisma.prediction.updateMany({
          where: {
            matchCycleId: cycle.id,
            innings: innings.inningsNumber,
            status: 'PENDING',
          },
          data: {
            status: 'VOID',
            points: 0,
            settledAt: now,
          },
        }),
      );

      if (innings.inningsNumber === 1) {
        nextMatchInnings = 2;
        const inn2Id = randomUUID();
        const lineup = pickOpeningLineup(bowlingPlayers, battingPlayers);
        ops.push(
          prisma.innings.create({
            data: {
              id: inn2Id,
              matchCycleId: cycle.id,
              inningsNumber: 2,
              battingTeam: innings.bowlingTeam,
              bowlingTeam: innings.battingTeam,
              target: totalRunsAfter + 1,
              strikerId: lineup.strikerId,
              nonStrikerId: lineup.nonStrikerId,
              currentBowlerId: lineup.currentBowlerId,
              lastBowlerId: null,
              nextBatterOrder: 3,
              status: 'LIVE',
            },
          }),
          prisma.playerInningsStat.createMany({
            data: lineup.statRows.map((p) => ({
              inningsId: inn2Id,
              playerId: p.id,
              battingOrder: p.battingOrder,
            })),
            skipDuplicates: true,
          }),
        );
      } else {
        if (innings.target !== null && totalRunsAfter >= innings.target) {
          resultText = `${innings.battingTeam} won by ${MAX_WICKETS - totalWicketsAfter} wickets`;
        } else if (innings.target !== null && totalRunsAfter === innings.target - 1) {
          resultText = 'Match tied';
        } else {
          const margin = (innings.target ?? totalRunsAfter + 1) - 1 - totalRunsAfter;
          resultText = `${innings.bowlingTeam} won by ${margin} runs`;
        }

        const nextCycleNumber = cycle.cycleNumber + 1;
        const nextCycleId = randomUUID();
        const nextInn1Id = randomUUID();
        nextMatchCycleId = nextCycleId;
        nextMatchInnings = 1;

        const battingFirst = nextCycleNumber % 2 === 1 ? match.teamA : match.teamB;
        const bowlingFirst = battingFirst === match.teamA ? match.teamB : match.teamA;
        const nextBatPool =
          battingFirst === innings.battingTeam ? battingPlayers : bowlingPlayers;
        const nextBowlPool =
          bowlingFirst === innings.battingTeam ? battingPlayers : bowlingPlayers;
        const lineup = pickOpeningLineup(nextBatPool, nextBowlPool);

        ops.push(
          prisma.matchCycle.update({
            where: { id: cycle.id },
            data: {
              status: 'COMPLETED',
              resultText,
              completedAt: now,
            },
          }),
          prisma.matchCycle.create({
            data: {
              id: nextCycleId,
              matchId,
              cycleNumber: nextCycleNumber,
              status: 'LIVE',
              startedAt: now,
            },
          }),
          prisma.innings.create({
            data: {
              id: nextInn1Id,
              matchCycleId: nextCycleId,
              inningsNumber: 1,
              battingTeam: battingFirst,
              bowlingTeam: bowlingFirst,
              target: null,
              strikerId: lineup.strikerId,
              nonStrikerId: lineup.nonStrikerId,
              currentBowlerId: lineup.currentBowlerId,
              lastBowlerId: null,
              nextBatterOrder: 3,
              status: 'LIVE',
            },
          }),
          prisma.playerInningsStat.createMany({
            data: lineup.statRows.map((p) => ({
              inningsId: nextInn1Id,
              playerId: p.id,
              battingOrder: p.battingOrder,
            })),
            skipDuplicates: true,
          }),
        );
      }
    }

    ops.push(
      prisma.match.update({
        where: { id: matchId },
        data: {
          currentSequence: nextSeq,
          currentCycleId: nextMatchCycleId,
          currentInnings: nextMatchInnings,
          status: 'LIVE',
        },
      }),
    );

    // Single atomic DB batch transaction (1 network round trip)
    await prisma.$transaction(ops);

    const ballEvent: CommittedBallEvent = {
      type: 'ball',
      id: ballId,
      seq: nextSeq,
      matchId,
      cycleId: cycle.id,
      cycleNumber: cycle.cycleNumber,
      innings: innings.inningsNumber,
      over: currentOver,
      ball: ballNumberInOver,
      runs: delivery.runs,
      extras: delivery.extras,
      extraType: delivery.extraType,
      isWicket: delivery.isWicket,
      wicketType: delivery.wicketType,
      isLegal: delivery.isLegal,
      batter: striker.name,
      bowler: bowler.name,
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      score: scoreAfterDelivery,
      createdAt: now.toISOString(),
    };

    try {
      hooks.onBallCommitted?.(ballEvent);
      if (overJustCompleted && pendingPredictions.length > 0) {
        invalidateLeaderboardCache();
        hooks.onOverSettled?.({
          matchId,
          cycleId: cycle.id,
          innings: innings.inningsNumber,
          settledOver: currentOver,
        });
      }
      if (inningsFinished) {
        hooks.onInningsCompleted?.({
          matchId,
          cycleId: cycle.id,
          inningsId: innings.id,
          inningsNumber: innings.inningsNumber,
          resultText,
        });
      }
    } catch (hookErr) {
      console.error('[Simulator] Post-commit hook error:', hookErr);
    }

    return ballEvent;
  });
}

let simulatorTimer: NodeJS.Timeout | null = null;
let isShuttingDown = false;

export async function startMatchSimulator(): Promise<void> {
  if (env.DISABLE_AUTO_SIMULATOR || env.NODE_ENV === 'test') {
    return;
  }

  await ensureDemoMatchExists();
  isShuttingDown = false;

  const tick = async () => {
    if (isShuttingDown) return;
    const tickStart = Date.now();
    try {
      await simulateNextBall('demo');
    } catch (err) {
      console.error('[Simulator] Tick error:', err);
    } finally {
      if (!isShuttingDown) {
        const elapsed = Date.now() - tickStart;
        const delay = Math.max(250, env.SIMULATOR_INTERVAL_MS - elapsed);
        simulatorTimer = setTimeout(() => void tick(), delay);
      }
    }
  };

  console.log(
    `[Simulator] Auto-simulator started for match 'demo' (interval ${env.SIMULATOR_INTERVAL_MS}ms)`,
  );
  simulatorTimer = setTimeout(() => void tick(), env.SIMULATOR_INTERVAL_MS);
}

export function stopMatchSimulator(): void {
  isShuttingDown = true;
  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }
}
