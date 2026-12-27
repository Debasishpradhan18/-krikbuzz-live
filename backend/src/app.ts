import cors from 'cors';
import express, { Express } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { prisma } from './config/db.js';
import { getCricketStatusController } from './controllers/cricketDataController.js';
import {
  getGlobalLeaderboardController,
  getMyPredictionOverviewController,
} from './controllers/predictionController.js';
import { authenticateJWT } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRateLimitMiddleware, authRateLimitMiddleware } from './middleware/rateLimit.js';
import { requestLoggerMiddleware } from './middleware/requestLogger.js';
import { adminRouter } from './routes/adminRoutes.js';
import { authRouter } from './routes/authRoutes.js';
import { matchRouter } from './routes/matchRoutes.js';
import { getAiHealthSnapshot } from './services/ai/aiCacheAndQuota.js';
import { cricketIngestionService } from './services/cricketData/ingestionService.js';
import { wsHub } from './websocket/wsHub.js';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  const allowedOrigins = Array.from(
    new Set(
      [
        ...env.FRONTEND_URL.split(',').map((origin) => origin.trim()),
        process.env.RENDER_EXTERNAL_URL?.trim(),
        process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim()}` : undefined,
      ].filter((o): o is string => Boolean(o)),
    ),
  );

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (
          allowedOrigins.includes(origin) ||
          (env.NODE_ENV !== 'production' &&
            (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')))
        ) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(requestLoggerMiddleware);
  app.use('/api', apiRateLimitMiddleware);

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/health/ready', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({
        status: 'ready',
        database: 'connected',
        wsClients: wsHub.getClientCount(),
        cricket: cricketIngestionService.getStatus(),
        ai: getAiHealthSnapshot(),
      });
    } catch {
      res.status(503).json({
        status: 'degraded',
        database: 'disconnected',
      });
    }
  });

  app.use('/api/auth/login', authRateLimitMiddleware);
  app.use('/api/auth/signup', authRateLimitMiddleware);
  app.use('/api/auth', authRouter);
  app.use('/api/matches', matchRouter);
  app.use('/api/admin', adminRouter);
  app.get('/api/leaderboard', getGlobalLeaderboardController);
  app.get('/api/predictions/me', authenticateJWT, getMyPredictionOverviewController);
  app.get('/api/cricket/status', getCricketStatusController);

  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
