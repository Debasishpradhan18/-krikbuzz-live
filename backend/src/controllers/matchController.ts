import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  buildMatchSnapshot,
  getBallsSince,
  getMatchAnalytics,
  listMatches,
} from '../services/match/matchService.js';
import { simulateNextBall } from '../services/simulator/matchEngine.js';

const sinceQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

export async function listMatchesController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matches = await listMatches();
    res.status(200).json({ matches });
  } catch (err) {
    next(err);
  }
}

export async function getMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matchId = req.params.id;
    const match = await buildMatchSnapshot(matchId, true);
    res.status(200).json({ match });
  } catch (err) {
    next(err);
  }
}

export async function getBallsSinceController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matchId = req.params.id;
    const { since } = sinceQuerySchema.parse(req.query);
    const balls = await getBallsSince(matchId, since);
    res.status(200).json({ balls });
  } catch (err) {
    next(err);
  }
}

export async function simulateMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const matchId = req.params.id;
    const ball = await simulateNextBall(matchId);
    res.status(200).json({ ball });
  } catch (err) {
    next(err);
  }
}

export async function getMatchAnalyticsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const analytics = await getMatchAnalytics(req.params.id);
    res.status(200).json({ analytics });
  } catch (err) {
    next(err);
  }
}
