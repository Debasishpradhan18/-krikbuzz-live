import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

export function redactUrl(rawUrl: string): string {
  return rawUrl.replace(
    /([?&](?:token|api_key|apikey|key|secret|password|authorization)=)[^&]*/gi,
    '$1[REDACTED]',
  );
}

export function requestLoggerMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (env.NODE_ENV === 'test') {
    next();
    return;
  }

  const startedAt = Date.now();

  res.on('finish', () => {
    const pathOnly = redactUrl(req.originalUrl || req.url);
    // Keep frequent liveness polling quiet unless failing
    if (pathOnly === '/api/health' && res.statusCode < 400) {
      return;
    }

    const durationMs = Date.now() - startedAt;
    const status = res.statusCode;
    const entry = {
      ts: new Date().toISOString(),
      level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
      method: req.method,
      path: pathOnly,
      status,
      durationMs,
      ip: req.ip || 'unknown',
    };

    const line = JSON.stringify(entry);
    if (status >= 500) {
      console.error(line);
    } else if (status >= 400) {
      console.warn(line);
    } else {
      console.log(line);
    }
  });

  next();
}
