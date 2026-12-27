import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private static readonly MAX_BUCKETS = 5000;

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
    private readonly errorMessage: string,
  ) {}

  private pruneStaleBuckets(now: number): void {
    const cutoff = now - this.windowMs;
    for (const [bucketKey, tsList] of this.buckets.entries()) {
      const fresh = tsList.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        this.buckets.delete(bucketKey);
      } else if (fresh.length !== tsList.length) {
        this.buckets.set(bucketKey, fresh);
      }
    }

    // Hard memory cap eviction (FIFO oldest key)
    while (this.buckets.size >= SlidingWindowRateLimiter.MAX_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  public consume(key: string, now: number = Date.now()): void {
    const cutoff = now - this.windowMs;
    if (!this.buckets.has(key) && this.buckets.size >= SlidingWindowRateLimiter.MAX_BUCKETS) {
      this.pruneStaleBuckets(now);
    }

    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxAttempts) {
      this.buckets.set(key, timestamps);
      throw new AppError(429, this.errorMessage);
    }

    timestamps.push(now);
    // Re-insert so insertion order reflects recency for bounded eviction
    this.buckets.delete(key);
    this.buckets.set(key, timestamps);
  }

  public getBucketCount(): number {
    return this.buckets.size;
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

// Brute-force & credential stuffing protection on login/signup
export const authRateLimiter = new SlidingWindowRateLimiter(
  60,
  15 * 60_000,
  'Too many authentication attempts. Please wait 15 minutes and try again.',
);

const generalApiLimiter = new SlidingWindowRateLimiter(
  300,
  60_000,
  'Too many API requests. Please slow down.',
);

export function createIpRateLimitMiddleware(
  limiter: SlidingWindowRateLimiter,
  options?: {
    skip?: (req: Request) => boolean;
    enforceInTest?: boolean;
  },
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!options?.enforceInTest && env.NODE_ENV === 'test') {
      next();
      return;
    }
    if (options?.skip?.(req)) {
      next();
      return;
    }
    try {
      limiter.consume(req.ip || req.socket.remoteAddress || 'unknown');
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const authRateLimitMiddleware = createIpRateLimitMiddleware(authRateLimiter);

export const apiRateLimitMiddleware = createIpRateLimitMiddleware(generalApiLimiter, {
  skip: (req) => req.path === '/health' || req.path === '/health/ready',
});
