'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { formatWsUrl } from '@/lib/utils';
import {
  BallEvent,
  ChatMessageItem,
  CommentaryEvent,
  LeaderboardEntry,
  MatchSummary,
  WsConnectionStatus,
} from '@/types';

interface UseMatchSocketOptions {
  matchId: string;
  initialSeq: number;
  enabled: boolean;
  onBall: (ball: BallEvent) => void;
  onCommentary: (commentary: CommentaryEvent) => void;
  onLeaderboard: (leaderboard: LeaderboardEntry[], settledOver: number) => void;
  onChat: (message: ChatMessageItem) => void;
  onMatchState?: (payload: {
    snapshot?: MatchSummary | null;
    matchStatus?: string | null;
    scheduledStartAt?: string | null;
    staleStatusWarning?: boolean | null;
    resultText?: string | null;
    inningsSummary?: { inningsNumber: number; highlights: string[] } | null;
  }) => void;
  onResyncSnapshot: () => void;
}

const MAX_BACKOFF_MS = 15_000;

export function useMatchSocket({
  matchId,
  initialSeq,
  enabled,
  onBall,
  onCommentary,
  onLeaderboard,
  onChat,
  onMatchState,
  onResyncSnapshot,
}: UseMatchSocketOptions) {
  const [connectionStatus, setConnectionStatus] = useState<WsConnectionStatus>('synchronizing');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const lastSeqRef = useRef<number>(initialSeq);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const wsRef = useRef<WebSocket | null>(null);
  const retryCountRef = useRef<number>(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUnmountedRef = useRef<boolean>(false);

  // Keep latest callbacks in refs to avoid tearing down WS on re-renders
  const callbacksRef = useRef({
    onBall,
    onCommentary,
    onLeaderboard,
    onChat,
    onMatchState,
    onResyncSnapshot,
  });
  callbacksRef.current = {
    onBall,
    onCommentary,
    onLeaderboard,
    onChat,
    onMatchState,
    onResyncSnapshot,
  };

  useEffect(() => {
    if (initialSeq >= 0) {
      if (seenSeqsRef.current.size === 0) {
        lastSeqRef.current = initialSeq;
      } else if (initialSeq > lastSeqRef.current) {
        lastSeqRef.current = initialSeq;
      }
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(`krikbuzz_last_seq_${matchId}`, String(lastSeqRef.current));
      }
    }
  }, [initialSeq, matchId]);

  const connect = useCallback(() => {
    if (isUnmountedRef.current || !enabled) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionStatus('offline');
      return;
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      return;
    }

    setConnectionStatus((prev) => (prev === 'reconnecting' ? 'synchronizing' : 'synchronizing'));

    const since = lastSeqRef.current > 0 ? lastSeqRef.current : 0;
    const url = formatWsUrl(matchId, since);
    const socket = new WebSocket(url);
    wsRef.current = socket;

    socket.onopen = () => {
      retryCountRef.current = 0;
      setConnectionStatus('synchronizing');
    };

    socket.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data as string);
        if (msg.type === 'sync_complete') {
          setConnectionStatus('live');
          setLastUpdatedAt(new Date().toISOString());
          if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSeq;
            window.sessionStorage.setItem(`krikbuzz_last_seq_${matchId}`, String(msg.lastSeq));
          }
          return;
        }

        if (msg.type === 'ball') {
          const ball = msg as BallEvent;
          if (seenSeqsRef.current.has(ball.seq)) {
            return;
          }
          seenSeqsRef.current.add(ball.seq);
          if (ball.seq > lastSeqRef.current) {
            lastSeqRef.current = ball.seq;
            window.sessionStorage.setItem(`krikbuzz_last_seq_${matchId}`, String(ball.seq));
          }
          setLastUpdatedAt(new Date().toISOString());
          callbacksRef.current.onBall(ball);
          return;
        }

        if (msg.type === 'commentary') {
          callbacksRef.current.onCommentary(msg as CommentaryEvent);
          return;
        }

        if (msg.type === 'leaderboard') {
          callbacksRef.current.onLeaderboard(msg.leaderboard ?? [], msg.settledOver);
          callbacksRef.current.onResyncSnapshot();
          return;
        }

        if (msg.type === 'chat' && msg.message) {
          callbacksRef.current.onChat(msg.message as ChatMessageItem);
          return;
        }

        if (msg.type === 'match_state') {
          setLastUpdatedAt(new Date().toISOString());
          if ((msg.snapshot || msg.inningsSummary || msg.matchStatus || msg.resultText) && callbacksRef.current.onMatchState) {
            callbacksRef.current.onMatchState({
              snapshot: (msg.snapshot as MatchSummary) ?? null,
              matchStatus: typeof msg.matchStatus === 'string' ? msg.matchStatus : null,
              scheduledStartAt: typeof msg.scheduledStartAt === 'string' ? msg.scheduledStartAt : null,
              staleStatusWarning:
                typeof msg.staleStatusWarning === 'boolean' ? msg.staleStatusWarning : null,
              resultText: msg.resultText ?? null,
              inningsSummary: msg.inningsSummary ?? null,
            });
          } else {
            callbacksRef.current.onResyncSnapshot();
          }
        }
      } catch {
        // Ignore non-JSON frames
      }
    };

    socket.onclose = () => {
      if (isUnmountedRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionStatus('offline');
        return;
      }
      setConnectionStatus('reconnecting');
      const delay = Math.min(1000 * Math.pow(2, retryCountRef.current), MAX_BACKOFF_MS);
      retryCountRef.current += 1;
      retryTimerRef.current = setTimeout(() => {
        connect();
      }, delay);
    };

    socket.onerror = () => {
      socket.close();
    };
  }, [enabled, matchId]);

  useEffect(() => {
    isUnmountedRef.current = false;
    if (enabled) {
      connect();
    }

    const handleOnline = () => {
      retryCountRef.current = 0;
      callbacksRef.current.onResyncSnapshot();
      connect();
    };

    const handleOffline = () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
      setConnectionStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const pingInterval = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25_000);

    return () => {
      isUnmountedRef.current = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(pingInterval);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [connect, enabled]);

  const manualReconnect = useCallback(() => {
    retryCountRef.current = 0;
    if (wsRef.current) {
      wsRef.current.close();
    }
    callbacksRef.current.onResyncSnapshot();
    connect();
  }, [connect]);

  return {
    connectionStatus,
    lastUpdatedAt,
    manualReconnect,
  };
}
