import http from 'node:http';
import { createApp } from './app.js';
import { prisma } from './config/db.js';
import { env } from './config/env.js';
import { commentaryQueue } from './jobs/commentaryQueue.js';
import { getMatchLeaderboard } from './services/leaderboard/leaderboardService.js';
import {
  registerSimulationHooks,
  startMatchSimulator,
  stopMatchSimulator,
} from './services/simulator/matchEngine.js';
import { wsHub } from './websocket/wsHub.js';

export function setupRuntimeHooks(): void {
  registerSimulationHooks({
    onBallCommitted: (ballEvent) => {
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

  startMatchSimulator().catch((err) => {
    console.error('[Simulator] Failed to start match simulator:', err);
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    stopMatchSimulator();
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
