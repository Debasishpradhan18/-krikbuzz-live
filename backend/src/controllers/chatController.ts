import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  getRecentChatMessages,
  postChatMessage,
} from '../services/chat/chatService.js';
import { sendChatSchema } from '../validators/chatValidator.js';
import { wsHub } from '../websocket/wsHub.js';

const chatHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export async function postChatController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = sendChatSchema.parse(req.body);
    const matchId = req.params.id;
    const message = await postChatMessage({
      userId: req.user!.id,
      matchId,
      text: parsed.text,
    });

    wsHub.broadcastToMatch(matchId, {
      type: 'chat',
      matchId,
      message,
    });

    res.status(201).json({ message });
  } catch (err) {
    next(err);
  }
}

export async function getChatHistoryController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { limit } = chatHistoryQuerySchema.parse(req.query);
    const messages = await getRecentChatMessages(req.params.id, limit);
    res.status(200).json({ messages });
  } catch (err) {
    next(err);
  }
}
