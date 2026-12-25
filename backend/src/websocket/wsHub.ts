import { IncomingMessage, Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { getBallsSince } from '../services/match/matchService.js';
import { CommittedBallEvent } from '../services/simulator/matchEngine.js';

export type WsOutboundEvent =
  | CommittedBallEvent
  | {
      type: 'commentary';
      seq: number;
      ballId: string;
      matchId: string;
      text: string;
      source: 'ai' | 'fallback';
      createdAt: string;
    }
  | {
      type: 'leaderboard';
      matchId: string;
      cycleId: string;
      innings: number;
      settledOver: number;
      leaderboard: Array<{
        rank: number;
        userId: string;
        name: string;
        totalPoints: number;
        totalPredictions: number;
        correctPredictions: number;
        accuracy: number;
      }>;
    }
  | {
      type: 'chat';
      matchId: string;
      message: {
        id: string;
        userId: string;
        userName: string;
        text: string;
        createdAt: string;
      };
    }
  | {
      type: 'match_state';
      matchId: string;
      cycleId: string;
      inningsId: string;
      inningsNumber: number;
      resultText: string | null;
      inningsSummary?: {
        inningsNumber: number;
        highlights: string[];
      } | null;
    }
  | {
      type: 'sync_complete';
      matchId: string;
      lastSeq: number;
    }
  | {
      type: 'pong';
    }
  | {
      type: 'error';
      error: string;
    };

interface WsClientState {
  ws: WebSocket;
  matchId: string;
  phase: 'REPLAYING' | 'LIVE';
  liveBuffer: WsOutboundEvent[];
  lastSentSeq: number;
  isAlive: boolean;
}

const MAX_TOTAL_CLIENTS = 1000;
const HEARTBEAT_INTERVAL_MS = 30_000;

export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly matchClients = new Map<string, Set<WsClientState>>();
  private readonly allClients = new Set<WsClientState>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options?: { heartbeatMs?: number; maxClients?: number }) {
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on(
      'connection',
      (ws: WebSocket, req: IncomingMessage, matchId: string, sinceSeq: number | null) => {
        void this.handleConnection(ws, req, matchId, sinceSeq);
      },
    );
  }

  public attach(server: HttpServer): void {
    const allowedOrigins = env.FRONTEND_URL.split(',')
      .map((o) => o.trim())
      .filter(Boolean);

    server.on('upgrade', (request, socket, head) => {
      try {
        const parsedUrl = new URL(
          request.url ?? '/',
          `http://${request.headers.host ?? 'localhost'}`,
        );

        if (parsedUrl.pathname !== '/ws') {
          socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
          socket.destroy();
          return;
        }

        const origin = request.headers.origin;
        if (origin && env.NODE_ENV === 'production') {
          const isAllowed =
            allowedOrigins.includes(origin) ||
            origin.startsWith('http://localhost:') ||
            origin.startsWith('http://127.0.0.1:');
          if (!isAllowed) {
            socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
            socket.destroy();
            return;
          }
        }

        const maxAllowed = this.options?.maxClients ?? MAX_TOTAL_CLIENTS;
        if (this.allClients.size >= maxAllowed) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
          socket.destroy();
          return;
        }

        const matchId = parsedUrl.searchParams.get('matchId')?.trim() || 'demo';
        const sinceRaw = parsedUrl.searchParams.get('since');
        let sinceSeq: number | null = null;
        if (sinceRaw !== null && sinceRaw !== '') {
          const parsedSince = Number(sinceRaw);
          if (!Number.isInteger(parsedSince) || parsedSince < 0) {
            socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
            socket.destroy();
            return;
          }
          sinceSeq = parsedSince;
        }

        this.wss.handleUpgrade(request, socket, head, (ws) => {
          this.wss.emit('connection', ws, request, matchId, sinceSeq);
        });
      } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
      }
    });

    const intervalMs = this.options?.heartbeatMs ?? HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.allClients) {
        if (!client.isAlive) {
          client.ws.terminate();
          this.removeClient(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }, intervalMs);
  }

  private async handleConnection(
    ws: WebSocket,
    _req: IncomingMessage,
    matchId: string,
    sinceSeq: number | null,
  ): Promise<void> {
    // Register in REPLAYING state immediately BEFORE querying DB so no live events are missed
    const client: WsClientState = {
      ws,
      matchId,
      phase: 'REPLAYING',
      liveBuffer: [],
      lastSentSeq: sinceSeq ?? -1,
      isAlive: true,
    };

    this.addClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === 'ping') {
          this.sendJson(ws, { type: 'pong' });
        }
      } catch {
        // Ignore malformed non-control client messages
      }
    });

    ws.on('close', () => {
      this.removeClient(client);
    });

    ws.on('error', () => {
      this.removeClient(client);
    });

    try {
      const matchExists = await prisma.match.findUnique({
        where: { id: matchId },
        select: { id: true, currentSequence: true },
      });

      if (!matchExists) {
        this.sendJson(ws, { type: 'error', error: `Match '${matchId}' not found` });
        ws.close(1008, 'Match not found');
        this.removeClient(client);
        return;
      }

      if (sinceSeq !== null) {
        const missedBalls = await getBallsSince(matchId, sinceSeq);
        if (ws.readyState !== WebSocket.OPEN) {
          this.removeClient(client);
          return;
        }

        for (const ball of missedBalls) {
          if (ball.seq > client.lastSentSeq) {
            this.sendJson(ws, ball as unknown as WsOutboundEvent);
            client.lastSentSeq = ball.seq;
          }
        }
      } else {
        client.lastSentSeq = matchExists.currentSequence;
      }

      if (ws.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        return;
      }

      // Flush buffered live events atomically before flipping to LIVE phase
      const bufferedBalls = client.liveBuffer
        .filter((e): e is CommittedBallEvent => e.type === 'ball')
        .sort((a, b) => a.seq - b.seq);
      const bufferedOther = client.liveBuffer.filter((e) => e.type !== 'ball');

      for (const ballEvt of bufferedBalls) {
        if (ballEvt.seq > client.lastSentSeq) {
          this.sendJson(ws, ballEvt);
          client.lastSentSeq = ballEvt.seq;
        }
      }

      for (const otherEvt of bufferedOther) {
        this.sendJson(ws, otherEvt);
      }

      client.liveBuffer = [];
      client.phase = 'LIVE';

      this.sendJson(ws, {
        type: 'sync_complete',
        matchId,
        lastSeq: client.lastSentSeq,
      });
    } catch (err) {
      console.error('[WS] Replay initialization failed:', err);
      if (ws.readyState === WebSocket.OPEN) {
        this.sendJson(ws, { type: 'error', error: 'Failed to initialize stream' });
        ws.close(1011, 'Replay initialization failed');
      }
      this.removeClient(client);
    }
  }

  private addClient(client: WsClientState): void {
    this.allClients.add(client);
    let set = this.matchClients.get(client.matchId);
    if (!set) {
      set = new Set();
      this.matchClients.set(client.matchId, set);
    }
    set.add(client);
  }

  private removeClient(client: WsClientState): void {
    this.allClients.delete(client);
    client.liveBuffer = [];
    const set = this.matchClients.get(client.matchId);
    if (set) {
      set.delete(client);
      if (set.size === 0) {
        this.matchClients.delete(client.matchId);
      }
    }
  }

  private sendJson(ws: WebSocket, payload: WsOutboundEvent): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  public broadcastBall(event: CommittedBallEvent): void {
    const subscribers = this.matchClients.get(event.matchId);
    if (!subscribers) return;

    const serialized = JSON.stringify(event);
    for (const client of subscribers) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.phase === 'REPLAYING') {
        client.liveBuffer.push(event);
        continue;
      }

      if (event.seq > client.lastSentSeq) {
        client.ws.send(serialized);
        client.lastSentSeq = event.seq;
      }
    }
  }

  public broadcastToMatch(matchId: string, event: WsOutboundEvent): void {
    const subscribers = this.matchClients.get(matchId);
    if (!subscribers) return;

    const serialized = JSON.stringify(event);
    for (const client of subscribers) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.phase === 'REPLAYING') {
        client.liveBuffer.push(event);
        continue;
      }

      client.ws.send(serialized);
    }
  }

  public getClientCount(matchId?: string): number {
    if (matchId) {
      return this.matchClients.get(matchId)?.size ?? 0;
    }
    return this.allClients.size;
  }

  public close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.allClients) {
      client.ws.terminate();
    }
    this.allClients.clear();
    this.matchClients.clear();

    return new Promise((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}

export const wsHub = new MatchWebSocketHub();
