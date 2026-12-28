import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma, probeDbHealth, withDbRetry } from '../config/db.js';
import { getAiHealthSnapshot } from '../services/ai/aiCacheAndQuota.js';
import { cricketIngestionService } from '../services/cricketData/ingestionService.js';
import { simulateNextBall } from '../services/simulator/matchEngine.js';
import { wsHub } from '../websocket/wsHub.js';

const demoScenarioSchema = z.object({
  scenario: z.enum([
    'normal',
    'boundary',
    'six',
    'wicket',
    'chase_pressure',
    'db_recovery_probe',
    'failover_status',
  ]),
});

export function getCricketStatusController(
  _req: Request,
  res: Response,
): void {
  const status = cricketIngestionService.getStatus();
  res.status(200).json({
    providerConfigured: status.providerConfigured,
    providerName: status.providerName,
    activeProvider: status.activeProvider,
    fallbackActive: status.fallbackActive,
    fallbackReason: status.fallbackReason,
    mode: status.mode,
    autoSimulatorEnabled: status.autoSimulatorEnabled,
    quotaExhausted: status.quotaExhausted,
    pollMode: status.pollMode,
    lastSyncedAt: status.lastSyncedAt,
    lastError: status.lastError,
    liveMatchesCount: status.liveMatchesCount,
    providers: status.providers.map((p) => ({
      name: p.name,
      configured: p.configured,
      available: p.available,
      quotaExhausted: p.quotaExhausted,
      isUnauthorized: p.isUnauthorized,
      rateLimited: p.rateLimited,
      pollMode: p.pollMode,
      lastSyncedAt: p.lastSyncedAt,
      lastError: p.lastError,
    })),
  });
}

export function getAdminCricketStatusController(
  _req: Request,
  res: Response,
): void {
  res.status(200).json({
    status: cricketIngestionService.getStatus(),
  });
}

export async function getAdminDashboardController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const [dbHealth, matchGroups] = await Promise.all([
      probeDbHealth(),
      withDbRetry(
        () =>
          prisma.match.groupBy({
            by: ['status', 'source'],
            _count: { _all: true },
          }),
        { label: 'adminDashboardMatchGroups' },
      ),
    ]);

    const matchSummary = {
      total: 0,
      live: 0,
      upcoming: 0,
      completed: 0,
      demo: 0,
    };

    for (const g of matchGroups) {
      const cnt = g._count._all;
      matchSummary.total += cnt;
      if (g.source === 'DEMO') {
        matchSummary.demo += cnt;
      } else if (g.status === 'LIVE' || g.status === 'DELAYED') {
        matchSummary.live += cnt;
      } else if (g.status === 'UPCOMING' || g.status === 'POSTPONED') {
        matchSummary.upcoming += cnt;
      } else if (g.status === 'COMPLETED' || g.status === 'ABANDONED') {
        matchSummary.completed += cnt;
      }
    }

    res.status(200).json({
      timestamp: new Date().toISOString(),
      cricket: cricketIngestionService.getStatus(),
      database: dbHealth,
      websocket: {
        totalClients: wsHub.getClientCount(),
        activeViewerMatchIds: wsHub.getActiveViewerMatchIds(),
      },
      ai: getAiHealthSnapshot(),
      matches: matchSummary,
    });
  } catch (err) {
    next(err);
  }
}

export async function triggerCricketSyncController(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await cricketIngestionService.syncLiveMatches({ force: true });
    res.status(200).json({
      result,
      status: cricketIngestionService.getStatus(),
    });
  } catch (err) {
    next(err);
  }
}

export async function triggerDemoScenarioController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { scenario } = demoScenarioSchema.parse(req.body);

    if (scenario === 'db_recovery_probe') {
      const database = await probeDbHealth();
      res.status(200).json({
        scenario,
        database,
        note: 'Verified PostgreSQL connectivity through bounded exponential-backoff retry layer.',
      });
      return;
    }

    if (scenario === 'failover_status') {
      const status = cricketIngestionService.getStatus();
      res.status(200).json({
        scenario,
        cricket: status,
        note: status.fallbackActive
          ? `Automatic failover active (${status.fallbackReason ?? 'primary limit reached'}).`
          : `Primary provider ${status.activeProvider ?? 'none'} healthy with automatic failover armed.`,
      });
      return;
    }

    let ball;
    let note = 'Simulated standard delivery on isolated DEMO match.';
    switch (scenario) {
      case 'boundary':
        ball = await simulateNextBall('demo', {
          runs: 4,
          extras: 0,
          extraType: 'NONE',
          isWicket: false,
          wicketType: 'NONE',
          isLegal: true,
        });
        note = 'Simulated boundary FOUR on isolated DEMO match.';
        break;
      case 'six':
        ball = await simulateNextBall('demo', {
          runs: 6,
          extras: 0,
          extraType: 'NONE',
          isWicket: false,
          wicketType: 'NONE',
          isLegal: true,
        });
        note = 'Simulated maximum SIX on isolated DEMO match.';
        break;
      case 'wicket':
        ball = await simulateNextBall('demo', {
          runs: 0,
          extras: 0,
          extraType: 'NONE',
          isWicket: true,
          wicketType: 'CAUGHT',
          isLegal: true,
        });
        note = 'Simulated WICKET dismissal on isolated DEMO match.';
        break;
      case 'chase_pressure':
        ball = await simulateNextBall('demo', {
          runs: 6,
          extras: 0,
          extraType: 'NONE',
          isWicket: false,
          wicketType: 'NONE',
          isLegal: true,
        });
        note = 'Simulated high-pressure momentum delivery on isolated DEMO match.';
        break;
      default:
        ball = await simulateNextBall('demo');
        break;
    }

    res.status(200).json({
      scenario,
      ball,
      note,
    });
  } catch (err) {
    next(err);
  }
}
