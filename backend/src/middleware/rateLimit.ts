import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly errorMessage: string,
  ) {}

  public consume(key: string, now: number = Date.now()): void {
    const cutoff = now - this.windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxAttempts) {
      this.buckets.set(key, timestamps);
      throw new AppError(429, this.errorMessage);
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
  }

  public reset(): void {
    this.buckets.clear();
  }
}

// M5 requirement: maximum 5 message attempts per user within a rolling 10-second window.
export const chatRateLimiter = new SlidingWindowRateLimiter(
  5,
  10_000,
  'Rate limit exceeded: maximum 5 chat messages per 10 seconds.',
);

// Protects /ask from excessive burst abuse
export const askRateLimiter = new SlidingWindowRateLimiter(
  15,
  60_000,
  'Too many match assistant requests. Please wait a moment and try again.',
);

const generalApiLimiter = new SlidingWindowRateLimiter(
  300,
  60_000,
  'Too many API requests. Please slow down.',
);

export function apiRateLimitMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  if (env.NODE_ENV === 'test' || req.path === '/health') {
    next();
    return;
  }
  try {
    generalApiLimiter.consume(req.ip || 'unknown');
    next();
  } catch (err) {
    next(err);
  }
}
