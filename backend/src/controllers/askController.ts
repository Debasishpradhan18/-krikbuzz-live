import { NextFunction, Request, Response } from 'express';
import {
  answerMatchQuestionWithMeta,
  askQuestionSchema,
} from '../services/ai/askMatchService.js';
import { getMatchInsights } from '../services/ai/insightsService.js';

export async function askMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { question } = askQuestionSchema.parse(req.body);
    const rateLimitKey = req.user?.id ?? req.ip ?? 'anonymous';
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
    const insights = await getMatchInsights(req.params.id);
    res.status(200).json({ insights });
  } catch (err) {
    next(err);
  }
}
