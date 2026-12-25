import { NextFunction, Request, Response } from 'express';
import { getMatchLeaderboard } from '../services/leaderboard/leaderboardService.js';
import {
  getUserPredictionsForMatch,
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
