import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

function buildRuntimeDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('-pooler.') && !parsed.searchParams.has('pgbouncer')) {
      parsed.searchParams.set('pgbouncer', 'true');
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', '15');
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '25');
    }
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', '10');
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: {
      db: {
        url: buildRuntimeDatabaseUrl(env.DATABASE_URL),
      },
    },
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

const dbMetrics = {
  retryCount: 0,
  totalFailures: 0,
  lastHealthyAt: null as string | null,
  lastErrorAt: null as string | null,
  lastErrorMessage: null as string | null,
  lastLatencyMs: null as number | null,
};

export function isTransientDbError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028'].includes(code)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /Can't reach database server|Error in PostgreSQL connection|Server has closed the connection|ConnectionReset|forcibly closed|10054|kind:\s*Closed|ECONNRESET|ETIMEDOUT|EPIPE|Connection terminated|Unable to start a transaction|socket hang up|DB_OPERATION_TIMEOUT/i.test(
    msg,
  );
}

/**
 * Executes a Prisma database operation with bounded exponential backoff + jitter
 * for transient Neon serverless cold starts or pooler disconnects.
 */
export async function withDbRetry<T>(
  operation: () => Promise<T>,
  options: { maxAttempts?: number; label?: string; timeoutMs?: number } = {},
): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const timeoutMs = options.timeoutMs ?? (env.NODE_ENV === 'test' ? 0 : 12_000);
  let lastErr: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const t0 = performance.now();
    try {
      const res =
        timeoutMs > 0
          ? await Promise.race([
              operation(),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('DB_OPERATION_TIMEOUT')), timeoutMs),
              ),
            ])
          : await operation();
      dbMetrics.lastHealthyAt = new Date().toISOString();
      dbMetrics.lastLatencyMs = Math.round(performance.now() - t0);
      return res;
    } catch (err) {
      lastErr = err;
      if (!isTransientDbError(err) || attempt === maxAttempts - 1) {
        dbMetrics.totalFailures += 1;
        dbMetrics.lastErrorAt = new Date().toISOString();
        dbMetrics.lastErrorMessage = 'Transient database interruption';
        throw err;
      }
      dbMetrics.retryCount += 1;
      const baseMs = 150 * Math.pow(2, attempt);
      const jitterMs = Math.floor(Math.random() * 160);
      const delayMs = Math.min(2500, baseMs + jitterMs);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastErr;
}

export async function probeDbHealth(): Promise<{
  status: 'connected' | 'degraded';
  latencyMs: number | null;
  retryCount: number;
  totalFailures: number;
  lastHealthyAt: string | null;
  lastErrorAt: string | null;
}> {
  const t0 = performance.now();
  try {
    await withDbRetry(() => prisma.$queryRaw`SELECT 1`, { maxAttempts: 2, label: 'probe' });
    dbMetrics.lastLatencyMs = Math.round(performance.now() - t0);
    dbMetrics.lastHealthyAt = new Date().toISOString();
    return {
      status: 'connected',
      latencyMs: dbMetrics.lastLatencyMs,
      retryCount: dbMetrics.retryCount,
      totalFailures: dbMetrics.totalFailures,
      lastHealthyAt: dbMetrics.lastHealthyAt,
      lastErrorAt: dbMetrics.lastErrorAt,
    };
  } catch {
    return {
      status: 'degraded',
      latencyMs: null,
      retryCount: dbMetrics.retryCount,
      totalFailures: dbMetrics.totalFailures,
      lastHealthyAt: dbMetrics.lastHealthyAt,
      lastErrorAt: dbMetrics.lastErrorAt,
    };
  }
}

export function getDbHealthMetrics() {
  return { ...dbMetrics };
}
