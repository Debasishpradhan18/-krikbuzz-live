import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code?: string;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

function redactMessage(msg: string): string {
  return msg
    .replace(/(postgresql:\/\/)[^@\s]+@/gi, '$1***@')
    .replace(/(AIza[0-9A-Za-z_-]{20,})/g, '***REDACTED_API_KEY***')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1***');
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Route not found' });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON request body' });
    return;
  }

  const prismaErr = err as { code?: string; message?: string };
  if (prismaErr && prismaErr.code === 'P2002') {
    res.status(409).json({ error: 'Resource conflict: duplicate record' });
    return;
  }

  const rawMessage = err instanceof Error ? err.message : String(err);
  console.error('[ErrorHandler]', redactMessage(rawMessage));
  if (env.NODE_ENV === 'development' && err instanceof Error && err.stack) {
    console.error(redactMessage(err.stack));
  }

  res.status(500).json({
    error: 'Internal server error',
  });
}
