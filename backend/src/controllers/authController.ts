import { NextFunction, Request, Response } from 'express';
import {
  getPublicUserById,
  loginUser,
  signupUser,
} from '../services/auth/authService.js';
import { loginSchema, signupSchema } from '../validators/authValidator.js';

export async function signupController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = signupSchema.parse(req.body);
    const result = await signupUser(parsed);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const parsed = loginSchema.parse(req.body);
    const result = await loginUser(parsed);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function meController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await getPublicUserById(req.user!.id);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}
