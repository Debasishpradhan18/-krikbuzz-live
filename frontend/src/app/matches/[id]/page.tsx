'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bot,
  FileSpreadsheet,
  Info,
  ListOrdered,
  MessageSquareText,
  Radio,
  Target,
  Users,
} from 'lucide-react';
import { MatchAnalyticsPanel } from '@/components/analytics/MatchAnalyticsPanel';
import { WinProbabilityCard } from '@/components/analytics/WinProbabilityCard';
import { AskMatchPanel } from '@/components/ai/AskMatchPanel';
import { MatchInsightsPanel } from '@/components/ai/MatchInsightsPanel';
import { FanChatPanel } from '@/components/chat/FanChatPanel';
import { BallFeed } from '@/components/commentary/BallFeed';
import { DemoScenarioToolbar } from '@/components/DemoScenarioToolbar';
import { LeaderboardPanel } from '@/components/leaderboard/LeaderboardPanel';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { Navbar } from '@/components/Navbar';
import { PredictionPanel } from '@/components/predictions/PredictionPanel';
import { LiveScoreboard } from '@/components/scoreboard/LiveScoreboard';
import { MatchInfoPanel } from '@/components/scoreboard/MatchInfoPanel';
import { MatchSquadsPanel } from '@/components/scoreboard/MatchSquadsPanel';
import { OverByOverPanel } from '@/components/scoreboard/OverByOverPanel';
import { PlayerStatsTable } from '@/components/scoreboard/PlayerStatsTable';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useMatchSocket } from '@/hooks/useMatchSocket';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { api } from '@/services/api';
import {
  BallEvent,
  ChatMessageItem,
  CommentaryEvent,
  LeaderboardEntry,
  MatchInsights,
  MatchSummary,
  PredictionRecord,
} from '@/types';

type MatchTabId =
  | 'live'
  | 'scorecard'
  | 'commentary'
  | 'overs'
  | 'analytics'
  | 'insights'
  | 'predictions'
  | 'squads'
  | 'info';

const MATCH_TABS: Array<{
  id: MatchTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'live', label: 'Live', icon: Radio },
  { id: 'scorecard', label: 'Scorecard', icon: FileSpreadsheet },
  { id: 'commentary', label: 'Commentary', icon: MessageSquareText },
  { id: 'overs', label: 'Overs', icon: ListOrdered },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'insights', label: 'AI Insights', icon: Bot },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'squads', label: 'Squads', icon: Users },
  { id: 'info', label: 'Match Info', icon: Info },
];

export default function MatchCentrePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-kb-bg">
          <Navbar />
          <div className="mx-auto max-w-[1440px] p-5">
            <div className="h-56 animate-pulse rounded-xl border border-kb-border bg-kb-card" />
          </div>
        </div>
      }
    >
      <MatchCentreContent />
    </Suspense>
  );
}

function MatchCentreContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const matchId = decodeURIComponent(params?.id || 'demo');
  const { user, token } = useAuth();
  const { pushToast } = useToast();

  const rawTab = searchParams.get('tab') as MatchTabId | null;
  const activeTab: MatchTabId = MATCH_TABS.some((t) => t.id === rawTab) ? rawTab! : 'live';

  const setActiveTab = (next: MatchTabId) => {
    const q = new URLSearchParams(searchParams.toString());
    q.set('tab', next);
    router.replace(`/matches/${encodeURIComponent(matchId)}?${q.toString()}`, { scroll: false });
  };

  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [insights, setInsights] = useState<MatchInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchSnapshot = useCallback(async (forceRefresh = false) => {
    try {
      if (forceRefresh) {
        api.invalidateMatchCache(matchId);
      }
      const [matchRes, lbRes, chatRes] = await Promise.all([
        api.getMatch(matchId, forceRefresh),
        api.getLeaderboard(matchId),
        api.getChatHistory(matchId, 50),
      ]);
      setMatch(matchRes.match);
      setBalls((prev) => {
        const merged = new Map<number, BallEvent>();
        for (const b of prev) merged.set(b.seq, b);
        for (const b of matchRes.match.recentBalls ?? []) merged.set(b.seq, b);
        return Array.from(merged.values())
          .sort((a, b) => b.seq - a.seq)
          .slice(0, 120);
      });
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);
      setLoadError(null);
      window.dispatchEvent(
        new CustomEvent('krikbuzz:match-pulse', { detail: { match: matchRes.match } }),
      );
    } catch {
      setLoadError('Unable to load match data. Check connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  const fetchInsights = useCallback(async () => {
    setInsightsLoading(true);
    try {
      const res = await api.getMatchInsights(matchId);
      setInsights(res.insights);
    } catch {
      // keep previous insights
    } finally {
      setInsightsLoading(false);
    }
  }, [matchId]);

  const fetchMyPredictions = useCallback(async () => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId, token);
      setMyPredictions(res.predictions);
    } catch {
      // ignore if unauthorized
    }
  }, [matchId, token]);

  useEffect(() => {
    setLoading(true);
    void fetchSnapshot();
    void fetchInsights();
  }, [fetchSnapshot, fetchInsights]);

  useEffect(() => {
    void fetchMyPredictions();
  }, [fetchMyPredictions]);

  const handleBall = useCallback(
    (ball: BallEvent) => {
      setBalls((prev) => {
        const withoutDup = prev.filter((item) => item.seq !== ball.seq);
        return [ball, ...withoutDup].slice(0, 120);
      });

      setMatch((prev) => {
        if (!prev) return prev;
        const completedOverTransition =
          ball.isLegal && (ball.over * 6 + ball.ball) % 6 === 0;
        const nextUpdated: MatchSummary = {
          ...prev,
          currentInnings: ball.innings,
          currentSequence: Math.max(prev.currentSequence, ball.seq),
          currentOver: ball.over,
          battingTeam: ball.battingTeam ?? prev.battingTeam,
          bowlingTeam: ball.bowlingTeam ?? prev.bowlingTeam,
          lastSyncedAt: ball.createdAt ?? new Date().toISOString(),
          score: {
            ...prev.score,
            ...ball.score,
          },
          isPredictionOpen:
            prev.source === 'LIVE_API' ? false : prev.isPredictionOpen && !ball.isLegal,
          nextPredictionOver: completedOverTransition
            ? ball.over + 1
            : prev.nextPredictionOver,
        };
        window.dispatchEvent(
          new CustomEvent('krikbuzz:match-pulse', { detail: { match: nextUpdated } }),
        );
        return nextUpdated;
      });

      if (ball.isWicket) {
        window.dispatchEvent(
          new CustomEvent('krikbuzz:notification', {
            detail: {
              id: `wkt_${ball.seq}`,
              title: `WICKET! ${ball.batter}`,
              detail: `${ball.bowler} dismisses ${ball.batter} (${ball.over}.${ball.ball})`,
              matchId: ball.matchId,
            },
          }),
        );
      }

      if (ball.isLegal && ball.ball === 1) {
        void fetchSnapshot();
        void fetchMyPredictions();
      } else if (ball.isWicket || (ball.isLegal && ball.ball === 6)) {
        void fetchSnapshot();
        void fetchInsights();
      }
    },
    [fetchSnapshot, fetchInsights, fetchMyPredictions],
  );

  const handleCommentary = useCallback((evt: CommentaryEvent) => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === evt.seq || b.id === evt.ballId
          ? { ...b, commentary: { text: evt.text, source: evt.source } }
          : b,
      ),
    );
  }, []);

  const handleLeaderboard = useCallback(
    (entries: LeaderboardEntry[], settledOver: number) => {
      setLeaderboard(entries);
      void fetchMyPredictions();
      pushToast(`Over ${settledOver} settled — leaderboard updated.`, 'info');
    },
    [fetchMyPredictions, pushToast],
  );

  const handleChat = useCallback((msg: ChatMessageItem) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-49), msg];
    });
  }, []);

  const handleMatchState = useCallback(
    (payload: {
      snapshot?: MatchSummary | null;
      matchStatus?: string | null;
      scheduledStartAt?: string | null;
      staleStatusWarning?: boolean | null;
      resultText?: string | null;
      inningsSummary?: { inningsNumber: number; highlights: string[] } | null;
    }) => {
      api.invalidateMatchCache(matchId);
      if (payload.snapshot) {
        setMatch(payload.snapshot);
        setBalls(payload.snapshot.recentBalls ?? []);
        window.dispatchEvent(
          new CustomEvent('krikbuzz:match-pulse', { detail: { match: payload.snapshot } }),
        );
      } else {
        setMatch((prev) => {
          if (!prev) return prev;
          const next = {
            ...prev,
            status: payload.matchStatus ?? prev.status,
            scheduledStartAt: payload.scheduledStartAt ?? prev.scheduledStartAt,
            staleStatusWarning:
              payload.staleStatusWarning !== undefined && payload.staleStatusWarning !== null
                ? payload.staleStatusWarning
                : prev.staleStatusWarning,
            inningsSummary: payload.inningsSummary ?? prev.inningsSummary,
            resultText: payload.resultText ?? prev.resultText,
          };
          window.dispatchEvent(
            new CustomEvent('krikbuzz:match-pulse', { detail: { match: next } }),
          );
          return next;
        });
        void fetchSnapshot(true);
      }
      void fetchInsights();
    },
    [fetchSnapshot, fetchInsights, matchId],
  );

  useEffect(() => {
    const onOnlineResync = () => {
      void fetchSnapshot(true);
      void fetchInsights();
    };
    window.addEventListener('krikbuzz:online-resync', onOnlineResync);
    return () => window.removeEventListener('krikbuzz:online-resync', onOnlineResync);
  }, [fetchSnapshot, fetchInsights]);

  const { connectionStatus, lastUpdatedAt, manualReconnect } = useMatchSocket({
    matchId,
    initialSeq: match?.currentSequence ?? 0,
    enabled: Boolean(match),
    onBall: handleBall,
    onCommentary: handleCommentary,
    onLeaderboard: handleLeaderboard,
    onChat: handleChat,
    onMatchState: handleMatchState,
    onResyncSnapshot: () => void fetchSnapshot(true),
  });

  useEffect(() => {
    if (!match || match.source !== 'LIVE_API') return;
    if (match.status === 'COMPLETED' || match.status === 'ABANDONED') return;
    const pollIntervalMs = match.status === 'LIVE' || match.status === 'DELAYED' ? 15_000 : 45_000;
    const pollId = setInterval(() => {
      void fetchSnapshot(true);
    }, pollIntervalMs);
    return () => clearInterval(pollId);
  }, [match?.source, match?.status, fetchSnapshot]);

  const isDemo = match?.source === 'DEMO' || match?.isSimulated;

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar wsStatus={connectionStatus} />
      <LiveMatchCarousel selectedMatchId={matchId} />

      <main className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 sm:px-5 sm:py-5">
        {/* Top Breadcrumb + Utility Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-kb-muted">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-lg border border-kb-border bg-kb-surface px-2.5 py-1.5 font-medium text-kb-text hover:bg-kb-elevated"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              All Matches
            </Link>
            {match && (
              <span className="truncate font-semibold text-kb-text">
                {match.teamA} vs {match.teamB}
              </span>
            )}
          </div>

          {user?.role === 'admin' && isDemo && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                if (!token) return;
                try {
                  await api.simulateBall(matchId, token);
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Simulation failed', 'error');
                }
              }}
              className="h-8 gap-1.5 text-xs"
            >
              <Activity className="h-3.5 w-3.5 text-kb-green" />
              Step Delivery
            </Button>
          )}
        </div>

        {loading ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-56 rounded-xl border border-kb-border bg-kb-card" />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 [&>*]:min-w-0">
              <div className="h-96 rounded-xl border border-kb-border bg-kb-card xl:col-span-9" />
              <div className="h-96 rounded-xl border border-kb-border bg-kb-card xl:col-span-3" />
            </div>
          </div>
        ) : loadError || !match ? (
          <div className="rounded-xl border border-kb-live/40 bg-kb-card p-8 text-center">
            <p className="text-sm font-medium text-kb-live">
              {loadError ?? 'Match not found'}
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <Button onClick={() => void fetchSnapshot()} size="sm">
                Retry
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/">Return Home</Link>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Isolated Demo Mode Controls Bar */}
            {isDemo && (
              <DemoScenarioToolbar
                onScenarioTriggered={() => {
                  void fetchSnapshot();
                  void fetchInsights();
                }}
              />
            )}

            {/* Desktop 75% / 25% Match Centre Grid (xl:grid-cols-12 -> 9 + 3) */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Main 75% Content Column */}
              <div className="space-y-4 xl:col-span-9 min-w-0">
                <LiveScoreboard
                  match={match}
                  recentBalls={balls}
                  wsStatus={connectionStatus}
                  lastUpdatedAt={lastUpdatedAt}
                  onReconnect={manualReconnect}
                />

                {/* 9 Functional Match Navigation Tabs */}
                <div
                  id="match-tabs"
                  role="tablist"
                  aria-label="Match Centre views"
                  className="flex items-center gap-1 overflow-x-auto rounded-xl border border-kb-border bg-kb-surface p-1.5 kb-scroll-thin"
                >
                  {MATCH_TABS.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveTab(tab.id)}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan',
                          active
                            ? 'bg-kb-green text-kb-green-ink font-semibold shadow-sm'
                            : 'text-kb-muted hover:bg-kb-elevated hover:text-kb-text',
                        )}
                      >
                        <tab.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Tab Views */}
                {activeTab === 'live' && (
                  <div className="space-y-4">
                    <div className="xl:hidden">
                      <WinProbabilityCard match={match} />
                    </div>
                    <BallFeed
                      balls={balls}
                      isLiveApi={match.source === 'LIVE_API'}
                      matchStatus={match.status}
                    />
                    <MatchInsightsPanel
                      insights={insights}
                      loading={insightsLoading}
                      onRefresh={() => void fetchInsights()}
                      lastSyncedAt={match.lastSyncedAt}
                      inningsSummary={match.inningsSummary}
                    />
                    <PlayerStatsTable match={match} compact />
                  </div>
                )}

                {activeTab === 'scorecard' && <PlayerStatsTable match={match} />}

                {activeTab === 'commentary' && (
                  <BallFeed
                    balls={balls}
                    isLiveApi={match.source === 'LIVE_API'}
                    matchStatus={match.status}
                  />
                )}

                {activeTab === 'overs' && <OverByOverPanel match={match} balls={balls} />}

                {activeTab === 'analytics' && <MatchAnalyticsPanel match={match} />}

                {activeTab === 'insights' && (
                  <div className="space-y-4">
                    <MatchInsightsPanel
                      insights={insights}
                      loading={insightsLoading}
                      onRefresh={() => void fetchInsights()}
                      lastSyncedAt={match.lastSyncedAt}
                      inningsSummary={match.inningsSummary}
                    />
                    <AskMatchPanel matchId={matchId} lastSyncedAt={match.lastSyncedAt} />
                  </div>
                )}

                {activeTab === 'predictions' && (
                  <div className="space-y-4">
                    <PredictionPanel
                      matchId={matchId}
                      matchSource={match.source}
                      matchStatus={match.status}
                      currentInnings={match.currentInnings}
                      targetOver={match.nextPredictionOver}
                      isPredictionOpen={match.isPredictionOpen}
                      predictionLockReason={match.predictionLockReason}
                      nextOverCountdownSeconds={match.nextOverCountdownSeconds}
                      myPredictions={myPredictions}
                      onSubmitted={(p) => setMyPredictions((prev) => [p, ...prev])}
                    />
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                      <LeaderboardPanel entries={leaderboard} />
                      <FanChatPanel
                        matchId={matchId}
                        messages={chatMessages}
                        onMessageSent={(msg) =>
                          setChatMessages((prev) =>
                            prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-49), msg],
                          )
                        }
                      />
                    </div>
                  </div>
                )}

                {activeTab === 'squads' && <MatchSquadsPanel match={match} />}

                {activeTab === 'info' && <MatchInfoPanel match={match} />}
              </div>

              {/* Right 25% AI & Engagement Sidebar (xl:col-span-3) */}
              <aside
                aria-label="Match Intelligence & Engagement Sidebar"
                className="min-w-0 space-y-4 xl:col-span-3"
              >
                <div className="hidden xl:block">
                  <WinProbabilityCard match={match} />
                </div>

                {activeTab !== 'insights' && (
                  <AskMatchPanel matchId={matchId} lastSyncedAt={match.lastSyncedAt} compact />
                )}

                {activeTab !== 'predictions' && (
                  <>
                    <PredictionPanel
                      matchId={matchId}
                      matchSource={match.source}
                      matchStatus={match.status}
                      currentInnings={match.currentInnings}
                      targetOver={match.nextPredictionOver}
                      isPredictionOpen={match.isPredictionOpen}
                      predictionLockReason={match.predictionLockReason}
                      nextOverCountdownSeconds={match.nextOverCountdownSeconds}
                      myPredictions={myPredictions}
                      onSubmitted={(p) => setMyPredictions((prev) => [p, ...prev])}
                    />
                    <LeaderboardPanel entries={leaderboard} />
                    <FanChatPanel
                      matchId={matchId}
                      messages={chatMessages}
                      onMessageSent={(msg) =>
                        setChatMessages((prev) =>
                          prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-49), msg],
                        )
                      }
                    />
                  </>
                )}
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
