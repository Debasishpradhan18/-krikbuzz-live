import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  fromPrismaBucket,
  PredictionBucketStr,
  toPrismaBucket,
} from '../simulator/cricketRules.js';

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
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Match" WHERE id = ${params.matchId} FOR UPDATE
    `;

    if (!locked || locked.length === 0) {
      throw new AppError(404, `Match '${params.matchId}' not found`);
    }

    const match = await tx.match.findUniqueOrThrow({ where: { id: params.matchId } });
    if (!match.currentCycleId) {
      throw new AppError(400, 'Match has no active cycle');
    }

    if (params.innings !== match.currentInnings) {
      throw new AppError(
        400,
        `Predictions can only be submitted for the current innings (${match.currentInnings})`,
      );
    }

    const activeInnings = await tx.innings.findFirst({
      where: {
        matchCycleId: match.currentCycleId,
        inningsNumber: params.innings,
        status: 'LIVE',
      },
    });

    if (!activeInnings) {
      throw new AppError(400, 'Target innings is not currently live');
    }

    const currentOver = Math.floor(activeInnings.legalBalls / 6);
    if (params.over < currentOver) {
      throw new AppError(400, 'Target over has already completed');
    }

    const existingBallsInTargetOver = await tx.ball.count({
      where: {
        matchCycleId: match.currentCycleId,
        innings: params.innings,
        over: params.over,
      },
    });

    if (existingBallsInTargetOver > 0) {
      throw new AppError(400, 'Predictions are locked once the target over has started');
    }

    const duplicate = await tx.prediction.findUnique({
      where: {
        userId_matchCycleId_innings_over: {
          userId: params.userId,
          matchCycleId: match.currentCycleId,
          innings: params.innings,
          over: params.over,
        },
      },
    });

    if (duplicate) {
      throw new AppError(409, 'You have already submitted a prediction for this over');
    }

    const created = await tx.prediction.create({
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
