'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { AskMatchPanel } from '@/components/ai/AskMatchPanel';
import { FanChatPanel } from '@/components/chat/FanChatPanel';
import { BallFeed } from '@/components/commentary/BallFeed';
import { LeaderboardPanel } from '@/components/leaderboard/LeaderboardPanel';
import { PredictionPanel } from '@/components/predictions/PredictionPanel';
import { LiveScoreboard } from '@/components/scoreboard/LiveScoreboard';
import { PlayerStatsTable } from '@/components/scoreboard/PlayerStatsTable';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMatchSocket } from '@/hooks/useMatchSocket';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { ApiClientError, api } from '@/services/api';
import {
  BallEvent,
  ChatMessageItem,
  CommentaryEvent,
  LeaderboardEntry,
  MatchSummary,
  PredictionRecord,
} from '@/types';

export default function MatchCentrePage() {
  const params = useParams<{ id: string }>();
  const matchId = params?.id || 'demo';

  const { user, token } = useAuth();
  const { pushToast } = useToast();

  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);

  const loadSnapshot = useCallback(
    async (showLoader = false) => {
      if (showLoader) setLoading(true);
      setError(null);
      try {
        const [matchRes, lbRes, chatRes] = await Promise.all([
          api.getMatch(matchId),
          api.getLeaderboard(matchId),
          api.getChatHistory(matchId, 50),
        ]);

        setMatch(matchRes.match);
        setBalls((prev) => {
          const map = new Map<number, BallEvent>();
          for (const b of prev) map.set(b.seq, b);
          for (const b of matchRes.match.recentBalls) map.set(b.seq, b);
          return Array.from(map.values())
            .sort((a, b) => a.seq - b.seq)
            .slice(-80);
        });
        setLeaderboard(lbRes.leaderboard);
        setChatMessages(chatRes.messages);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load match data');
      } finally {
        setLoading(false);
      }
    },
    [matchId],
  );

  const loadMyPredictions = useCallback(async () => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId, token);
      setMyPredictions(res.predictions);
    } catch {
      // Non-fatal
    }
  }, [matchId, token]);

  useEffect(() => {
    void loadSnapshot(true);
  }, [loadSnapshot]);

  useEffect(() => {
    void loadMyPredictions();
  }, [loadMyPredictions]);

  const handleBall = useCallback(
    (ball: BallEvent) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-80);
      });

      setMatch((prev) => {
        if (!prev) return prev;
        const overCompleted = ball.isLegal && ball.ball === 6;
        const nextPredictionOver = overCompleted
          ? Math.min(19, ball.over + 1)
          : Math.min(19, ball.over + 1);
        const isPredictionOpen = ball.over < 19 || overCompleted;

        return {
          ...prev,
          currentCycleNumber:
            typeof ball.cycleId === 'string' && prev.currentCycleId !== ball.cycleId
              ? (prev.currentCycleNumber ?? 1) + 1
              : prev.currentCycleNumber,
          currentCycleId:
            typeof ball.cycleId === 'string' ? ball.cycleId : prev.currentCycleId,
          currentInnings: ball.innings,
          currentSequence: ball.seq,
          currentOver: ball.over,
          nextPredictionOver,
          isPredictionOpen,
          battingTeam: ball.battingTeam ?? prev.battingTeam,
          bowlingTeam: ball.bowlingTeam ?? prev.bowlingTeam,
          score: ball.score,
        };
      });

      // Refresh detailed batter/bowler cards & settled predictions cleanly on key events
      if (ball.isWicket || (ball.isLegal && ball.ball === 6) || ball.seq % 3 === 0) {
        void loadSnapshot(false);
        void loadMyPredictions();
      }
    },
    [loadMyPredictions, loadSnapshot],
  );

  const handleCommentary = useCallback((comm: CommentaryEvent) => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === comm.seq
          ? {
              ...b,
              commentary: { text: comm.text, source: comm.source },
            }
          : b,
      ),
    );
  }, []);

  const handleLeaderboard = useCallback(
    (entries: LeaderboardEntry[], settledOver: number) => {
      setLeaderboard(entries);
      void loadMyPredictions();
      pushToast(`Over ${settledOver} predictions settled! Leaderboard updated.`, 'info');
    },
    [loadMyPredictions, pushToast],
  );

  const handleChat = useCallback((msg: ChatMessageItem) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-100);
    });
  }, []);

  const { connectionStatus, lastUpdatedAt, manualReconnect } = useMatchSocket({
    matchId,
    initialSeq: match?.currentSequence ?? 0,
    enabled: !loading && !error && Boolean(match),
    onBall: handleBall,
    onCommentary: handleCommentary,
    onLeaderboard: handleLeaderboard,
    onChat: handleChat,
    onResyncSnapshot: () => {
      void loadSnapshot(false);
      void loadMyPredictions();
    },
  });

  const handleAdminSimulate = async () => {
    if (!token || user?.role !== 'admin') return;
    setSimulating(true);
    try {
      await api.simulateBall(matchId, token);
      pushToast('Triggered manual delivery simulation.', 'success');
    } catch (err) {
      pushToast(
        err instanceof ApiClientError ? err.message : 'Simulation failed',
        'error',
      );
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120]">
      <Navbar />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {loading ? (
          <div className="space-y-6" aria-label="Loading match centre">
            <Card className="h-48 animate-pulse bg-[#111827]" />
            <div className="grid gap-6 lg:grid-cols-12">
              <Card className="h-96 animate-pulse lg:col-span-7" />
              <Card className="h-96 animate-pulse lg:col-span-5" />
            </div>
          </div>
        ) : error || !match ? (
          <Card className="border-red-500/30 bg-[#111827] p-8 text-center">
            <p className="text-sm font-medium text-[#EF4444]">
              {error ?? 'Match not found'}
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => void loadSnapshot(true)}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          </Card>
        ) : (
          <>
            <LiveScoreboard
              match={match}
              recentBalls={balls}
              connectionStatus={connectionStatus}
              lastUpdatedAt={lastUpdatedAt}
              onManualReconnect={manualReconnect}
              isAdmin={user?.role === 'admin'}
              onAdminSimulate={handleAdminSimulate}
              simulating={simulating}
            />

            {/* Mobile Tabbed View */}
            <div className="lg:hidden">
              <Tabs defaultValue="commentary">
                <TabsList className="grid grid-cols-5">
                  <TabsTrigger value="commentary">Feed</TabsTrigger>
                  <TabsTrigger value="predict">Predict</TabsTrigger>
                  <TabsTrigger value="ranks">Ranks</TabsTrigger>
                  <TabsTrigger value="chat">Chat</TabsTrigger>
                  <TabsTrigger value="ask">Ask AI</TabsTrigger>
                </TabsList>

                <TabsContent value="commentary" className="space-y-4">
                  <BallFeed balls={balls} />
                  <PlayerStatsTable
                    battingTeam={match.battingTeam}
                    bowlingTeam={match.bowlingTeam}
                    battingCard={match.battingCard}
                    bowlingCard={match.bowlingCard}
                  />
                </TabsContent>

                <TabsContent value="predict">
                  <PredictionPanel
                    matchId={match.id}
                    currentInnings={match.currentInnings}
                    targetOver={match.nextPredictionOver}
                    isPredictionOpen={match.isPredictionOpen}
                    myPredictions={myPredictions}
                    onSubmitted={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                  />
                </TabsContent>

                <TabsContent value="ranks">
                  <LeaderboardPanel entries={leaderboard} />
                </TabsContent>

                <TabsContent value="chat">
                  <FanChatPanel
                    matchId={match.id}
                    messages={chatMessages}
                    onMessageSent={handleChat}
                  />
                </TabsContent>

                <TabsContent value="ask">
                  <AskMatchPanel matchId={match.id} />
                </TabsContent>
              </Tabs>
            </div>

            {/* Desktop Grid View */}
            <div className="hidden lg:grid lg:grid-cols-12 lg:gap-6">
              <div className="space-y-6 lg:col-span-7">
                <BallFeed balls={balls} />
                <PlayerStatsTable
                  battingTeam={match.battingTeam}
                  bowlingTeam={match.bowlingTeam}
                  battingCard={match.battingCard}
                  bowlingCard={match.bowlingCard}
                />
              </div>

              <div className="space-y-6 lg:col-span-5">
                <PredictionPanel
                  matchId={match.id}
                  currentInnings={match.currentInnings}
                  targetOver={match.nextPredictionOver}
                  isPredictionOpen={match.isPredictionOpen}
                  myPredictions={myPredictions}
                  onSubmitted={(pred) => setMyPredictions((prev) => [pred, ...prev])}
                />
                <LeaderboardPanel entries={leaderboard} />
                <FanChatPanel
                  matchId={match.id}
                  messages={chatMessages}
                  onMessageSent={handleChat}
                />
              </div>

              <div className="lg:col-span-12">
                <AskMatchPanel matchId={match.id} />
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
