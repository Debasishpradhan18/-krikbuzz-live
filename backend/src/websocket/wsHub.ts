import { IncomingMessage, Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { verifyAuthToken } from '../services/auth/authService.js';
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
      matchStatus?: string;
      resultText: string | null;
      scheduledStartAt?: string | null;
      staleStatusWarning?: boolean;
      inningsSummary?: {
        inningsNumber: number;
        highlights: string[];
      } | null;
      snapshot?: Record<string, unknown> | null;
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
  clientIp: string;
  userId: string | null;
  userRole: 'fan' | 'admin' | null;
  phase: 'REPLAYING' | 'LIVE';
  liveBuffer: WsOutboundEvent[];
  lastSentSeq: number;
  isAlive: boolean;
  msgTimestamps: number[];
}

const MAX_TOTAL_CLIENTS = 1000;
const MAX_CLIENTS_PER_IP = 80;
const MAX_WS_PAYLOAD_BYTES = 16 * 1024;
const MAX_MESSAGES_PER_10S = 15;
const HEARTBEAT_INTERVAL_MS = 30_000;

function isTrustedProxyAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  const normalized = addr.startsWith('::ffff:') ? addr.slice(7) : addr;
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.startsWith('10.') ||
    normalized.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(normalized) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(normalized)
  );
}

function extractWsClientIp(request: IncomingMessage): string {
  const remote = request.socket.remoteAddress || 'unknown';
  const forwarded = request.headers['x-forwarded-for'];
  if (forwarded && isTrustedProxyAddress(remote)) {
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
      .split(',')[0]
      ?.trim();
    if (first) return first;
  }
  return remote;
}

export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly matchClients = new Map<string, Set<WsClientState>>();
  private readonly allClients = new Set<WsClientState>();
  private readonly ipClients = new Map<string, number>();
  private readonly verifiedMatches = new Set<string>();
  private readonly inFlightMatchChecks = new Map<
    string,
    Promise<{ id: string; currentSequence: number } | null>
  >();
  private readonly latestKnownSeq = new Map<string, number>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private onViewerJoin?: (matchId: string) => void;

  constructor(
    private readonly options?: {
      heartbeatMs?: number;
      maxClients?: number;
      maxClientsPerIp?: number;
      maxMessagesPer10s?: number;
      maxPayloadBytes?: number;
    },
  ) {
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: options?.maxPayloadBytes ?? MAX_WS_PAYLOAD_BYTES,
    });
    this.wss.on(
      'connection',
      (
        ws: WebSocket,
        req: IncomingMessage,
        matchId: string,
        sinceSeq: number | null,
        clientIp: string,
        userId: string | null,
        userRole: 'fan' | 'admin' | null,
      ) => {
        void this.handleConnection(ws, req, matchId, sinceSeq, clientIp, userId, userRole);
      },
    );
  }

  public attach(server: HttpServer): void {
    const allowedOrigins = Array.from(
      new Set(
        [
          ...env.FRONTEND_URL.split(',').map((o) => o.trim()),
          process.env.RENDER_EXTERNAL_URL?.trim(),
          process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN.trim()}` : undefined,
        ].filter((o): o is string => Boolean(o)),
      ),
    );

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

        const clientIp = extractWsClientIp(request);
        const maxPerIp = this.options?.maxClientsPerIp ?? MAX_CLIENTS_PER_IP;
        if ((this.ipClients.get(clientIp) ?? 0) >= maxPerIp) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          socket.destroy();
          return;
        }

        let userId: string | null = null;
        let userRole: 'fan' | 'admin' | null = null;
        if (parsedUrl.searchParams.has('token')) {
          const token = parsedUrl.searchParams.get('token')?.trim() ?? '';
          if (!token) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          try {
            const decoded = verifyAuthToken(token);
            userId = decoded.sub;
            userRole = decoded.role;
          } catch {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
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
          this.wss.emit(
            'connection',
            ws,
            request,
            matchId,
            sinceSeq,
            clientIp,
            userId,
            userRole,
          );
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

  private async resolveMatch(
    matchId: string,
  ): Promise<{ id: string; currentSequence: number } | null> {
    if (this.verifiedMatches.has(matchId)) {
      return {
        id: matchId,
        currentSequence: this.latestKnownSeq.get(matchId) ?? 0,
      };
    }

    let pending = this.inFlightMatchChecks.get(matchId);
    if (!pending) {
      pending = prisma.match
        .findUnique({
          where: { id: matchId },
          select: { id: true, currentSequence: true },
        })
        .then((res) => {
          if (res) {
            this.verifiedMatches.add(matchId);
            const prev = this.latestKnownSeq.get(matchId) ?? 0;
            if (res.currentSequence > prev) {
              this.latestKnownSeq.set(matchId, res.currentSequence);
            }
          }
          return res;
        })
        .finally(() => {
          this.inFlightMatchChecks.delete(matchId);
        });
      this.inFlightMatchChecks.set(matchId, pending);
    }
    return pending;
  }

  private async handleConnection(
    ws: WebSocket,
    _req: IncomingMessage,
    matchId: string,
    sinceSeq: number | null,
    clientIp: string,
    userId: string | null,
    userRole: 'fan' | 'admin' | null,
  ): Promise<void> {
    // Register in REPLAYING state immediately BEFORE querying DB so no live events are missed
    const client: WsClientState = {
      ws,
      matchId,
      clientIp,
      userId,
      userRole,
      phase: 'REPLAYING',
      liveBuffer: [],
      lastSentSeq: sinceSeq ?? -1,
      isAlive: true,
      msgTimestamps: [],
    };

    this.addClient(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw) => {
      const now = Date.now();
      const maxMsgs = this.options?.maxMessagesPer10s ?? MAX_MESSAGES_PER_10S;
      client.msgTimestamps = client.msgTimestamps.filter((ts) => ts > now - 10_000);
      if (client.msgTimestamps.length >= maxMsgs) {
        this.sendJson(ws, { type: 'error', error: 'WebSocket message rate limit exceeded' });
        ws.close(1008, 'Rate limit exceeded');
        this.removeClient(client);
        return;
      }
      client.msgTimestamps.push(now);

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
      const matchExists = await this.resolveMatch(matchId);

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
        client.lastSentSeq = this.latestKnownSeq.get(matchId) ?? matchExists.currentSequence;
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

  public setOnViewerJoin(cb: (matchId: string) => void): void {
    this.onViewerJoin = cb;
  }

  private addClient(client: WsClientState): void {
    if (this.allClients.has(client)) return;
    this.allClients.add(client);
    this.ipClients.set(client.clientIp, (this.ipClients.get(client.clientIp) ?? 0) + 1);
    let set = this.matchClients.get(client.matchId);
    if (!set) {
      set = new Set();
      this.matchClients.set(client.matchId, set);
    }
    const wasEmpty = set.size === 0;
    set.add(client);
    if (wasEmpty && this.onViewerJoin) {
      try {
        this.onViewerJoin(client.matchId);
      } catch {
        // Non-fatal
      }
    }
  }

  private removeClient(client: WsClientState): void {
    if (!this.allClients.delete(client)) return;
    const prevCount = this.ipClients.get(client.clientIp) ?? 0;
    if (prevCount <= 1) {
      this.ipClients.delete(client.clientIp);
    } else {
      this.ipClients.set(client.clientIp, prevCount - 1);
    }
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
    this.verifiedMatches.add(event.matchId);
    const prevSeq = this.latestKnownSeq.get(event.matchId) ?? 0;
    if (event.seq > prevSeq) {
      this.latestKnownSeq.set(event.matchId, event.seq);
    }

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

  public getActiveViewerMatchIds(): string[] {
    const active: string[] = [];
    for (const [matchId, clients] of this.matchClients.entries()) {
      for (const c of clients) {
        if (c.ws.readyState === WebSocket.OPEN) {
          active.push(matchId);
          break;
        }
      }
    }
    return active;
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
    this.ipClients.clear();
    this.matchClients.clear();

    return new Promise((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}

export const wsHub = new MatchWebSocketHub();
