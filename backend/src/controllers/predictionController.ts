import { NextFunction, Request, Response } from 'express';
import {
  getGlobalLeaderboard,
  getMatchLeaderboard,
} from '../services/leaderboard/leaderboardService.js';
import {
  getUserPredictionsForMatch,
  getPersonalPredictionOverview,
  submitPrediction,
} from '../services/predictions/predictionService.js';
import { submitPredictionSchema } from '../validators/predictionValidator.js';

export async function submitPredictionController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = submitPredictionSchema.parse(req.body);
    const prediction = await submitPrediction({
      userId: req.user!.id,
      matchId: req.params.id,
      innings: parsed.innings,
      over: parsed.over,
      bucket: parsed.bucket,
    });
    res.status(201).json({ prediction });
  } catch (err) {
    next(err);
  }
}

export async function getMyPredictionsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const predictions = await getUserPredictionsForMatch(req.user!.id, req.params.id);
    res.status(200).json({ predictions });
  } catch (err) {
    next(err);
  }
}

export async function getLeaderboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const leaderboard = await getMatchLeaderboard(req.params.id);
    res.status(200).json({ leaderboard });
  } catch (err) {
    next(err);
  }
}

export async function getGlobalLeaderboardController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.floor(rawLimit))) : 50;
    const scopeParam = req.query.scope;
    const scope =
      scopeParam === 'real' || scopeParam === 'demo' ? scopeParam : 'all';

    const [leaderboard, realLeaderboard, demoLeaderboard] = await Promise.all([
      getGlobalLeaderboard(limit, scope),
      getGlobalLeaderboard(limit, 'real'),
      getGlobalLeaderboard(limit, 'demo'),
    ]);
    res.status(200).json({ leaderboard, realLeaderboard, demoLeaderboard });
  } catch (err) {
    next(err);
  }
}

export async function getMyPredictionOverviewController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const overview = await getPersonalPredictionOverview(req.user!.id);
    res.status(200).json(overview);
  } catch (err) {
    next(err);
  }
}
