import { Prisma } from '@prisma/client';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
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

// Per-match mutex queue prevents overlapping ticks or manual admin triggers.
const matchMutexes = new Map<string, Promise<unknown>>();

function runWithMatchLock<T>(matchId: string, task: () => Promise<T>): Promise<T> {
  const previous = matchMutexes.get(matchId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  matchMutexes.set(matchId, next);
  next.finally(() => {
    if (matchMutexes.get(matchId) === next) {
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

async function settleOverPredictionsTx(
  tx: Prisma.TransactionClient,
  params: {
    matchCycleId: string;
    innings: number;
    over: number;
  },
): Promise<boolean> {
  const pending = await tx.prediction.findMany({
    where: {
      matchCycleId: params.matchCycleId,
      innings: params.innings,
      over: params.over,
      status: 'PENDING',
    },
  });

  if (pending.length === 0) {
    return false;
  }

  const overBalls = await tx.ball.findMany({
    where: {
      matchCycleId: params.matchCycleId,
      innings: params.innings,
      over: params.over,
    },
    select: {
      runs: true,
      extras: true,
    },
  });

  const actualRuns = overBalls.reduce((sum, b) => sum + b.runs + b.extras, 0);
  const actualBucket = classifyPredictionBucket(actualRuns);
  const actualBucketPrisma = toPrismaBucket(actualBucket);
  const now = new Date();

  for (const pred of pending) {
    const predictedStr = fromPrismaBucket(pred.bucket);
    const points = calculatePredictionPoints(predictedStr, actualBucket);

    // Conditional update ensures idempotency even under retry
    await tx.prediction.updateMany({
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
    });
  }

  return true;
}

export async function simulateNextBall(
  matchId: string = 'demo',
  deliveryOverride?: GeneratedDelivery,
): Promise<CommittedBallEvent> {
  return runWithMatchLock(matchId, async () => {
    const txResult = await prisma.$transaction(async (tx) => {
      // Lock the Match row inside PostgreSQL for strict sequence serializability
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Match" WHERE id = ${matchId} FOR UPDATE
      `;

      if (!locked || locked.length === 0) {
        throw new AppError(404, `Match '${matchId}' not found`);
      }

      const match = await tx.match.findUniqueOrThrow({ where: { id: matchId } });

      let cycle = match.currentCycleId
        ? await tx.matchCycle.findUnique({ where: { id: match.currentCycleId } })
        : null;

      if (!cycle || cycle.status !== 'LIVE') {
        const latestCycle = await tx.matchCycle.findFirst({
          where: { matchId },
          orderBy: { cycleNumber: 'desc' },
        });
        const nextNum = latestCycle ? latestCycle.cycleNumber + 1 : 1;
        cycle = await createNewMatchCycle(tx, matchId, match.teamA, match.teamB, nextNum);
      }

      const refreshedMatch = await tx.match.findUniqueOrThrow({ where: { id: matchId } });

      let innings = await tx.innings.findFirst({
        where: {
          matchCycleId: cycle.id,
          inningsNumber: refreshedMatch.currentInnings,
          status: 'LIVE',
        },
      });

      if (!innings) {
        innings = await initializeInnings(tx, {
          matchCycleId: cycle.id,
          inningsNumber: refreshedMatch.currentInnings,
          battingTeam: refreshedMatch.teamA,
          bowlingTeam: refreshedMatch.teamB,
          target: null,
        });
      }

      const battingPlayers = await tx.player.findMany({
        where: { team: innings.battingTeam },
        orderBy: { battingOrder: 'asc' },
      });
      const bowlingPlayers = await tx.player.findMany({
        where: { team: innings.bowlingTeam },
        orderBy: { battingOrder: 'asc' },
      });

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

      const nextSeq = refreshedMatch.currentSequence + 1;

      await tx.match.update({
        where: { id: matchId },
        data: { currentSequence: nextSeq },
      });

      const createdBall = await tx.ball.create({
        data: {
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
        },
      });

      // Update batter stats
      await tx.playerInningsStat.upsert({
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
      });

      // Update bowler stats
      const bowlerCreditWicket = delivery.isWicket && delivery.wicketType !== 'RUN_OUT' ? 1 : 0;
      await tx.playerInningsStat.upsert({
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
      });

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

      let settledAny = false;
      if (overJustCompleted) {
        settledAny = await settleOverPredictionsTx(tx, {
          matchCycleId: cycle.id,
          innings: innings.inningsNumber,
          over: currentOver,
        });
      }

      await tx.innings.update({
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
      });

      let resultText: string | null = null;

      if (inningsFinished) {
        // Void any pending predictions for unstarted or interrupted incomplete overs
        await tx.prediction.updateMany({
          where: {
            matchCycleId: cycle.id,
            innings: innings.inningsNumber,
            status: 'PENDING',
          },
          data: {
            status: 'VOID',
            points: 0,
            settledAt: new Date(),
          },
        });

        if (innings.inningsNumber === 1) {
          await initializeInnings(tx, {
            matchCycleId: cycle.id,
            inningsNumber: 2,
            battingTeam: innings.bowlingTeam,
            bowlingTeam: innings.battingTeam,
            target: totalRunsAfter + 1,
          });
          await tx.match.update({
            where: { id: matchId },
            data: { currentInnings: 2 },
          });
        } else {
          if (innings.target !== null && totalRunsAfter >= innings.target) {
            resultText = `${innings.battingTeam} won by ${MAX_WICKETS - totalWicketsAfter} wickets`;
          } else if (innings.target !== null && totalRunsAfter === innings.target - 1) {
            resultText = 'Match tied';
          } else {
            const margin = (innings.target ?? totalRunsAfter + 1) - 1 - totalRunsAfter;
            resultText = `${innings.bowlingTeam} won by ${margin} runs`;
          }

          await tx.matchCycle.update({
            where: { id: cycle.id },
            data: {
              status: 'COMPLETED',
              resultText,
              completedAt: new Date(),
            },
          });

          await createNewMatchCycle(
            tx,
            matchId,
            refreshedMatch.teamA,
            refreshedMatch.teamB,
            cycle.cycleNumber + 1,
          );
        }
      }

      const ballEvent: CommittedBallEvent = {
        type: 'ball',
        id: createdBall.id,
        seq: createdBall.seq,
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
        createdAt: createdBall.createdAt.toISOString(),
      };

      return {
        ballEvent,
        overJustCompleted,
        settledAny,
        currentOver,
        inningsFinished,
        inningsId: innings.id,
        inningsNumber: innings.inningsNumber,
        cycleId: cycle.id,
        resultText,
      };
    });

    // Fire post-commit hooks outside the DB transaction so WS delivery is never blocked
    try {
      hooks.onBallCommitted?.(txResult.ballEvent);
      if (txResult.overJustCompleted && txResult.settledAny) {
        hooks.onOverSettled?.({
          matchId,
          cycleId: txResult.cycleId,
          innings: txResult.inningsNumber,
          settledOver: txResult.currentOver,
        });
      }
      if (txResult.inningsFinished) {
        hooks.onInningsCompleted?.({
          matchId,
          cycleId: txResult.cycleId,
          inningsId: txResult.inningsId,
          inningsNumber: txResult.inningsNumber,
          resultText: txResult.resultText,
        });
      }
    } catch (hookErr) {
      console.error('[Simulator] Post-commit hook error:', hookErr);
    }

    return txResult.ballEvent;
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
    try {
      await simulateNextBall('demo');
    } catch (err) {
      console.error('[Simulator] Tick error:', err);
    } finally {
      if (!isShuttingDown) {
        simulatorTimer = setTimeout(() => void tick(), env.SIMULATOR_INTERVAL_MS);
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
