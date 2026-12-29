import { NextFunction, Request, Response } from 'express';
import {
  answerMatchQuestionWithMeta,
  askQuestionSchema,
} from '../services/ai/askMatchService.js';
import { getMatchInsights } from '../services/ai/insightsService.js';
import { cricketIngestionService } from '../services/cricketData/ingestionService.js';

export async function askMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { question } = askQuestionSchema.parse(req.body);
    const rateLimitKey = req.user?.id ?? req.ip ?? 'anonymous';
    await cricketIngestionService.ensureMatchScorecard(req.params.id).catch(() => false);
    const result = await answerMatchQuestionWithMeta({
      matchId: req.params.id,
      question,
      rateLimitKey,
    });
    res.status(200).json({
      answer: result.answer,
      meta: result.meta,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMatchInsightsController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await cricketIngestionService.ensureMatchScorecard(req.params.id).catch(() => false);
    const insights = await getMatchInsights(req.params.id);
    res.status(200).json({ insights });
  } catch (err) {
    next(err);
  }
}
