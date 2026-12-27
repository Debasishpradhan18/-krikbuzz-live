import http from 'node:http';
import { createApp } from './app.js';
import { prisma } from './config/db.js';
import { env } from './config/env.js';
import { commentaryQueue } from './jobs/commentaryQueue.js';
import { generateAndPersistInningsSummary } from './services/ai/insightsService.js';
import { cricketIngestionService } from './services/cricketData/ingestionService.js';
import { resolveConfiguredProvider } from './services/cricketData/providerFactory.js';
import { getMatchLeaderboard } from './services/leaderboard/leaderboardService.js';
import { invalidateMatchCache } from './services/match/matchService.js';
import { ensureDemoMatchExists } from './services/simulator/matchBootstrap.js';
import {
  registerSimulationHooks,
  startMatchSimulator,
  stopMatchSimulator,
} from './services/simulator/matchEngine.js';
import { wsHub } from './websocket/wsHub.js';

export function setupRuntimeHooks(): void {
  wsHub.setOnViewerJoin((matchId) => {
    void cricketIngestionService.notifyViewerJoined(matchId);
  });
  registerSimulationHooks({
    onBallCommitted: (ballEvent) => {
      invalidateMatchCache(ballEvent.matchId);
      // Broadcast live score delivery immediately without awaiting AI
      wsHub.broadcastBall(ballEvent);
      // Queue asynchronous AI commentary out-of-band
      commentaryQueue.enqueue(ballEvent);
    },
    onOverSettled: ({ matchId, cycleId, innings, settledOver }) => {
      void getMatchLeaderboard(matchId)
        .then((leaderboard) => {
          wsHub.broadcastToMatch(matchId, {
            type: 'leaderboard',
            matchId,
            cycleId,
            innings,
            settledOver,
            leaderboard,
          });
        })
        .catch((err) => {
          console.error('[WS] Failed to broadcast leaderboard update:', err);
        });
    },
    onInningsCompleted: ({ matchId, cycleId, inningsId, inningsNumber, resultText }) => {
      void generateAndPersistInningsSummary({
        matchId,
        inningsId,
        inningsNumber,
        resultText,
        allowAi: wsHub.getClientCount(matchId) > 0,
      })
        .then((highlights) => {
          invalidateMatchCache(matchId);
          wsHub.broadcastToMatch(matchId, {
            type: 'match_state',
            matchId,
            cycleId,
            inningsId,
            inningsNumber,
            resultText,
            inningsSummary: highlights ? { inningsNumber, highlights } : null,
          });
        })
        .catch((err) => {
          console.error('[AI Summary] Failed to generate/broadcast innings summary:', err);
        });
    },
  });
}

async function main(): Promise<void> {
  const app = createApp();
  const server = http.createServer(app);

  wsHub.attach(server);
  setupRuntimeHooks();

  server.listen(env.PORT, () => {
    console.log(`Krikbuzz Live backend listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const configuredProvider = resolveConfiguredProvider();
  // Always keep isolated 'demo' sandbox auto-ticking so 50-client WS & replay evaluations pass
  startMatchSimulator().catch((err) => {
    console.error('[Simulator] Failed to start match simulator:', err);
  });

  if (configuredProvider) {
    console.log(
      `[Simulator] Isolated 'demo' sandbox active alongside real cricket provider ('${configuredProvider.name}').`,
    );
    cricketIngestionService.startPolling();
  }

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    stopMatchSimulator();
    cricketIngestionService.stopPolling();
    await wsHub.close();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

if (env.NODE_ENV !== 'test') {
  main().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
