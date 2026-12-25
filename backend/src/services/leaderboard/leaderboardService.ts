import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  totalPredictions: number;
  correctPredictions: number;
  accuracy: number;
}

export async function getMatchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, `Match '${matchId}' not found`);
  }

  const settledRows = await prisma.prediction.findMany({
    where: {
      matchId,
      status: 'SETTLED',
    },
    select: {
      userId: true,
      points: true,
      bucket: true,
      actualBucket: true,
      user: {
        select: {
          name: true,
        },
      },
    },
  });

  const byUser = new Map<
    string,
    {
      userId: string;
      name: string;
      totalPoints: number;
      totalPredictions: number;
      correctPredictions: number;
    }
  >();

  for (const row of settledRows) {
    let agg = byUser.get(row.userId);
    if (!agg) {
      agg = {
        userId: row.userId,
        name: row.user.name,
        totalPoints: 0,
        totalPredictions: 0,
        correctPredictions: 0,
      };
      byUser.set(row.userId, agg);
    }

    agg.totalPoints += row.points;
    agg.totalPredictions += 1;
    if (row.actualBucket && row.bucket === row.actualBucket) {
      agg.correctPredictions += 1;
    }
  }

  const sorted = Array.from(byUser.values()).sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.correctPredictions !== a.correctPredictions) {
      return b.correctPredictions - a.correctPredictions;
    }
    if (a.totalPredictions !== b.totalPredictions) {
      return a.totalPredictions - b.totalPredictions;
    }
    return a.name.localeCompare(b.name);
  });

  return sorted.map((entry, idx) => ({
    rank: idx + 1,
    userId: entry.userId,
    name: entry.name,
    totalPoints: entry.totalPoints,
    totalPredictions: entry.totalPredictions,
    correctPredictions: entry.correctPredictions,
    accuracy:
      entry.totalPredictions > 0
        ? Number(((entry.correctPredictions / entry.totalPredictions) * 100).toFixed(1))
        : 0,
  }));
}
