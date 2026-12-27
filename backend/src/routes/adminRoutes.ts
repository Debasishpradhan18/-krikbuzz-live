import { Router } from 'express';
import {
  getAdminCricketStatusController,
  getAdminDashboardController,
  triggerCricketSyncController,
  triggerDemoScenarioController,
} from '../controllers/cricketDataController.js';
import { authenticateJWT, requireRole } from '../middleware/auth.js';

export const adminRouter = Router();

adminRouter.use(authenticateJWT, requireRole('admin'));
adminRouter.get('/dashboard', getAdminDashboardController);
adminRouter.get('/cricket/status', getAdminCricketStatusController);
adminRouter.post('/cricket/sync', triggerCricketSyncController);
adminRouter.post('/demo/scenario', triggerDemoScenarioController);
