import { Router } from 'express';
import {
  askMatchController,
  getMatchInsightsController,
} from '../controllers/askController.js';
import {
  getChatHistoryController,
  postChatController,
} from '../controllers/chatController.js';
import {
  getBallsSinceController,
  getMatchAnalyticsController,
  getMatchController,
  listMatchesController,
  searchMatchesController,
  simulateMatchController,
} from '../controllers/matchController.js';
import {
  getLeaderboardController,
  getMyPredictionsController,
  submitPredictionController,
} from '../controllers/predictionController.js';
import { authenticateJWT, optionalAuth, requireRole } from '../middleware/auth.js';

export const matchRouter = Router();

matchRouter.get('/', listMatchesController);
matchRouter.get('/search', searchMatchesController);
matchRouter.get('/:id', getMatchController);
matchRouter.get('/:id/analytics', getMatchAnalyticsController);
matchRouter.get('/:id/balls', getBallsSinceController);
matchRouter.post('/:id/simulate', authenticateJWT, requireRole('admin'), simulateMatchController);
matchRouter.post('/:id/predictions', authenticateJWT, submitPredictionController);
matchRouter.get('/:id/predictions/me', authenticateJWT, getMyPredictionsController);
matchRouter.get('/:id/leaderboard', getLeaderboardController);
matchRouter.get('/:id/chat', getChatHistoryController);
matchRouter.post('/:id/chat', authenticateJWT, postChatController);
matchRouter.post('/:id/ask', optionalAuth, askMatchController);
matchRouter.get('/:id/insights', getMatchInsightsController);
