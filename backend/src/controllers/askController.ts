import { NextFunction, Request, Response } from 'express';
import {
  answerMatchQuestion,
  askQuestionSchema,
} from '../services/ai/askMatchService.js';

export async function askMatchController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { question } = askQuestionSchema.parse(req.body);
    const rateLimitKey = req.user?.id ?? req.ip ?? 'anonymous';
    const answer = await answerMatchQuestion({
      matchId: req.params.id,
      question,
      rateLimitKey,
    });
    res.status(200).json({ answer });
  } catch (err) {
    next(err);
  }
}
