import { Router } from 'express';
import {
  loginController,
  meController,
  signupController,
} from '../controllers/authController.js';
import { authenticateJWT } from '../middleware/auth.js';

export const authRouter = Router();

authRouter.post('/signup', signupController);
authRouter.post('/login', loginController);
authRouter.get('/me', authenticateJWT, meController);
