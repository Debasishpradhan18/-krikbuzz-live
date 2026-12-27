import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  fromPrismaBucket,
  PredictionBucketStr,
  toPrismaBucket,
} from '../simulator/cricketRules.js';
import { runWithMatchLock } from '../simulator/matchEngine.js';

export interface FormattedPrediction {
  id: string;
  userId: string;
  matchId: string;
  matchCycleId: string;
  innings: number;
  over: number;
  bucket: PredictionBucketStr;
  actualBucket: PredictionBucketStr | null;
  points: number;
  status: 'PENDING' | 'SETTLED' | 'VOID';
  createdAt: string;
  settledAt: string | null;
}

function formatPrediction(row: {
  id: string;
  userId: string;
  matchId: string;
  matchCycleId: string;
  innings: number;
  over: number;
  bucket: 'ZERO_TO_FIVE' | 'SIX_TO_TEN' | 'ELEVEN_PLUS';
  actualBucket: 'ZERO_TO_FIVE' | 'SIX_TO_TEN' | 'ELEVEN_PLUS' | null;
  points: number;
  status: 'PENDING' | 'SETTLED' | 'VOID';
  createdAt: Date;
  settledAt: Date | null;
}): FormattedPrediction {
  return {
    id: row.id,
    userId: row.userId,
    matchId: row.matchId,
    matchCycleId: row.matchCycleId,
    innings: row.innings,
    over: row.over,
    bucket: fromPrismaBucket(row.bucket),
    actualBucket: row.actualBucket ? fromPrismaBucket(row.actualBucket) : null,
    points: row.points,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    settledAt: row.settledAt ? row.settledAt.toISOString() : null,
  };
}

export async function submitPrediction(params: {
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucketStr;
}): Promise<FormattedPrediction> {
  return runWithMatchLock(params.matchId, async () => {
    const match = await prisma.match.findUnique({ where: { id: params.matchId } });
    if (!match) {
      throw new AppError(404, `Match '${params.matchId}' not found`);
    }
    if (!match.currentCycleId) {
      throw new AppError(400, 'Match has no active cycle');
    }

    if (params.innings !== match.currentInnings) {
      throw new AppError(
        400,
        `Predictions can only be submitted for the current innings (${match.currentInnings})`,
      );
    }

    const [activeInnings, existingBallsInTargetOver, duplicate] = await Promise.all([
      prisma.innings.findFirst({
        where: {
          matchCycleId: match.currentCycleId,
          inningsNumber: params.innings,
          status: 'LIVE',
        },
      }),
      prisma.ball.count({
        where: {
          matchCycleId: match.currentCycleId,
          innings: params.innings,
          over: params.over,
          ...(match.source === 'LIVE_API'
            ? {
                OR: [
                  { externalBallKey: null },
                  { NOT: { externalBallKey: { contains: ':snap:' } } },
                ],
              }
            : {}),
        },
      }),
      prisma.prediction.findUnique({
        where: {
          userId_matchCycleId_innings_over: {
            userId: params.userId,
            matchCycleId: match.currentCycleId,
            innings: params.innings,
            over: params.over,
          },
        },
      }),
    ]);

    if (!activeInnings) {
      throw new AppError(400, 'Target innings is not currently live');
    }

    if (match.source === 'LIVE_API') {
      const staleThresholdMs = 5 * 60_000;
      if (!match.lastSyncedAt || Date.now() - match.lastSyncedAt.getTime() > staleThresholdMs) {
        throw new AppError(
          400,
          'Predictions are paused while the live match feed is stale or awaiting synchronization',
        );
      }
      if (typeof prisma.ball?.count === 'function') {
        const verifiedCount = await prisma.ball.count({
          where: {
            matchCycleId: match.currentCycleId,
            innings: params.innings,
            OR: [
              { externalBallKey: null },
              { NOT: { externalBallKey: { contains: ':snap:' } } },
            ],
          },
        });
        if (verifiedCount < 1) {
          throw new AppError(
            400,
            'Predictions require verified ball-by-ball coverage for this innings',
          );
        }
      }
    }

    const currentOver = Math.floor(activeInnings.legalBalls / 6);
    if (params.over < currentOver) {
      throw new AppError(400, 'Target over has already completed');
    }
    if (params.over === currentOver && activeInnings.legalBalls % 6 > 0) {
      throw new AppError(400, 'Predictions are locked once the target over has started');
    }

    if (existingBallsInTargetOver > 0) {
      throw new AppError(400, 'Predictions are locked once the target over has started');
    }

    if (duplicate) {
      throw new AppError(409, 'You have already submitted a prediction for this over');
    }

    const created = await prisma.prediction.create({
      data: {
        userId: params.userId,
        matchId: params.matchId,
        matchCycleId: match.currentCycleId,
        innings: params.innings,
        over: params.over,
        bucket: toPrismaBucket(params.bucket),
        status: 'PENDING',
        points: 0,
      },
    });

    return formatPrediction(created);
  });
}

export async function getUserPredictionsForMatch(
  userId: string,
  matchId: string,
): Promise<FormattedPrediction[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, currentCycleId: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const rows = await prisma.prediction.findMany({
    where: {
      userId,
      matchId,
      ...(match.currentCycleId ? { matchCycleId: match.currentCycleId } : {}),
    },
    orderBy: [{ innings: 'desc' }, { over: 'desc' }],
    take: 25,
  });

  return rows.map(formatPrediction);
}

export async function getPersonalPredictionOverview(userId: string): Promise<{
  totalPoints: number;
  totalPredictions: number;
  settledPredictions: number;
  correctPredictions: number;
  accuracy: number;
  history: Array<
    FormattedPrediction & {
      matchTitle: string;
      matchSource: string;
    }
  >;
}> {
  const rows = await prisma.prediction.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 40,
    include: {
      match: {
        select: {
          teamA: true,
          teamB: true,
          source: true,
        },
      },
    },
  });

  let totalPoints = 0;
  let settledPredictions = 0;
  let correctPredictions = 0;

  for (const r of rows) {
    if (r.status === 'SETTLED') {
      settledPredictions += 1;
      totalPoints += r.points;
      if (r.actualBucket && r.bucket === r.actualBucket) {
        correctPredictions += 1;
      }
    }
  }

  return {
    totalPoints,
    totalPredictions: rows.length,
    settledPredictions,
    correctPredictions,
    accuracy:
      settledPredictions > 0
        ? Number(((correctPredictions / settledPredictions) * 100).toFixed(1))
        : 0,
    history: rows.map((r) => ({
      ...formatPrediction(r),
      matchTitle: `${r.match.teamA} vs ${r.match.teamB}`,
      matchSource: r.match.source,
    })),
  };
}
