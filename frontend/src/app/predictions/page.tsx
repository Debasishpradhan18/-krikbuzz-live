'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Award, CheckCircle2, Flame, FlaskConical, Target, Trophy } from 'lucide-react';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { Navbar } from '@/components/Navbar';
import { renderMedalRank } from '@/components/leaderboard/LeaderboardPanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { api } from '@/services/api';
import { LeaderboardEntry, MatchSummary, PersonalPredictionOverview } from '@/types';

export default function PredictionsHubPage() {
  const { user, token } = useAuth();
  const [realLb, setRealLb] = useState<LeaderboardEntry[]>([]);
  const [demoLb, setDemoLb] = useState<LeaderboardEntry[]>([]);
  const [lbTab, setLbTab] = useState<'real' | 'demo'>('real');
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [personal, setPersonal] = useState<PersonalPredictionOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api
        .getGlobalLeaderboard(50, 'all')
        .catch(() => ({ leaderboard: [], realLeaderboard: [], demoLeaderboard: [] })),
      api.getMatches().catch(() => ({ matches: [] })),
    ])
      .then(([lbRes, mRes]) => {
        setRealLb(lbRes.realLeaderboard ?? []);
        setDemoLb(lbRes.demoLeaderboard ?? []);
        setMatches(mRes.matches);
        if ((lbRes.realLeaderboard?.length ?? 0) === 0 && (lbRes.demoLeaderboard?.length ?? 0) > 0) {
          setLbTab('demo');
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!token) {
      setPersonal(null);
      return;
    }
    api
      .getMyPredictionOverview(token)
      .then((res) => setPersonal(res))
      .catch(() => setPersonal(null));
  }, [token]);

  const openChallenges = matches.filter((m) => m.status === 'LIVE' && m.isPredictionOpen);
  const activeRows = lbTab === 'real' ? realLb : demoLb;

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <LiveMatchCarousel initialMatches={matches} />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-5 sm:px-5">
        <div className="rounded-xl border border-kb-border bg-kb-surface px-4 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-kb-green" />
              <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
                LIVE PREDICTION CHALLENGES &amp; LEADERBOARD
              </h1>
            </div>
            <p className="mt-1 text-xs text-kb-muted sm:text-sm">
              Strictly points-only skill competition (0–5, 6–10, 11+ runs per over; zero real-money wagering). Real-match and Demo rankings are isolated cleanly.
            </p>
          </div>
          <Button asChild size="sm">
            <Link
              href={
                openChallenges[0]
                  ? `/matches/${encodeURIComponent(openChallenges[0].id)}?tab=predictions`
                  : '/matches/demo?tab=predictions'
              }
            >
              Join Live Challenge
            </Link>
          </Button>
        </div>

        {/* Personal Prediction Summary Bar (Authenticated Fans) */}
        {user && personal && (
          <Card className="border-kb-green/35 bg-kb-surface/80">
            <CardHeader className="pb-2.5 flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Target className="h-4 w-4 text-kb-green" />
                My Prediction Performance ({user.name})
              </CardTitle>
              <Badge variant="success">Points-Only Profile</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
                <div className="rounded-xl border border-kb-border bg-kb-card p-3">
                  <p className="text-[10px] uppercase text-kb-muted">Total Points</p>
                  <p className="font-score text-2xl font-extrabold text-kb-green">
                    {personal.totalPoints}
                  </p>
                </div>
                <div className="rounded-xl border border-kb-border bg-kb-card p-3">
                  <p className="text-[10px] uppercase text-kb-muted">Accuracy</p>
                  <p className="font-score text-2xl font-extrabold text-kb-cyan">
                    {personal.accuracy}%
                  </p>
                </div>
                <div className="rounded-xl border border-kb-border bg-kb-card p-3">
                  <p className="text-[10px] uppercase text-kb-muted">Exact Hits</p>
                  <p className="font-score text-2xl font-extrabold text-kb-text">
                    {personal.correctPredictions}/{personal.settledPredictions}
                  </p>
                </div>
                <div className="rounded-xl border border-kb-border bg-kb-card p-3">
                  <p className="text-[10px] uppercase text-kb-muted">Total Picks</p>
                  <p className="font-score text-2xl font-extrabold text-kb-text">
                    {personal.totalPredictions}
                  </p>
                </div>
              </div>

              {personal.history.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-kb-muted">
                    Recent Personal Predictions
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                    {personal.history.slice(0, 6).map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-kb-border/70 bg-kb-card px-3 py-2 text-xs tabular-nums"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-kb-text">{h.matchTitle}</p>
                          <p className="text-[10px] text-kb-muted">
                            Inn {h.innings} · Ov {h.over} · Pick {h.bucket}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 font-bold',
                            h.status === 'SETTLED'
                              ? h.points === 10
                                ? 'text-kb-green'
                                : h.points === 3
                                  ? 'text-kb-cyan'
                                  : 'text-kb-muted'
                              : 'text-kb-warning',
                          )}
                        >
                          {h.status === 'SETTLED' ? `+${h.points} pts` : h.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 [&>*]:min-w-0">
          {/* Separated Real vs Demo Rankings */}
          <Card className="lg:col-span-8 min-w-0">
            <CardHeader className="flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>
                  {lbTab === 'real' ? 'Real-Match Fan Rankings' : 'Demo Sandbox Rankings'}
                </CardTitle>
                <Badge variant={lbTab === 'real' ? 'success' : 'warning'}>
                  {activeRows.length} Ranked Fans
                </Badge>
              </div>

              <div className="inline-flex max-w-full flex-wrap rounded-xl border border-kb-border bg-kb-surface p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setLbTab('real')}
                  className={cn(
                    'rounded-lg px-2.5 py-1.5 font-medium transition-colors sm:px-3',
                    lbTab === 'real'
                      ? 'bg-kb-green text-kb-green-ink font-semibold'
                      : 'text-kb-muted hover:text-kb-text',
                  )}
                >
                  Real Matches ({realLb.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLbTab('demo')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition-colors sm:px-3',
                    lbTab === 'demo'
                      ? 'bg-kb-elevated text-kb-warning font-semibold'
                      : 'text-kb-muted hover:text-kb-text',
                  )}
                >
                  <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                  Demo Sandbox ({demoLb.length})
                </button>
              </div>
            </CardHeader>

            <CardContent>
              {loading ? (
                <div className="space-y-2">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-10 animate-pulse rounded-lg bg-kb-surface" />
                  ))}
                </div>
              ) : activeRows.length === 0 ? (
                <p className="py-8 text-center text-xs text-kb-muted">
                  {lbTab === 'real'
                    ? 'No settled real-match predictions yet. Real-match challenges require verified ball-by-ball feeds.'
                    : 'No settled demo predictions yet. Try a quick over prediction in the Demo Sandbox!'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-kb-border text-[11px] uppercase text-kb-muted">
                        <th className="py-2 pr-3">Rank</th>
                        <th className="py-2 pr-3">Fan</th>
                        <th className="py-2 px-2 text-right">Points</th>
                        <th className="py-2 px-2 text-right">Exact Hits</th>
                        <th className="py-2 pl-2 text-right">Accuracy</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-kb-border/60 tabular-nums">
                      {activeRows.map((row) => {
                        const isMe = user?.id === row.userId;
                        return (
                          <tr
                            key={row.userId}
                            className={cn(
                              isMe && 'bg-kb-green/10',
                              row.rank === 1 && !isMe && 'bg-yellow-400/5',
                            )}
                          >
                            <td className="py-2.5 pr-3">{renderMedalRank(row.rank)}</td>
                            <td className="py-2.5 pr-3 font-semibold text-kb-text">
                              {row.name}
                              {isMe ? ' (You)' : ''}
                            </td>
                            <td className="py-2.5 px-2 text-right font-score text-base font-bold text-kb-green">
                              {row.totalPoints}
                            </td>
                            <td className="py-2.5 px-2 text-right text-kb-muted">
                              {row.correctPredictions}/{row.totalPredictions}
                            </td>
                            <td className="py-2.5 pl-2 text-right font-medium text-kb-cyan">
                              {row.accuracy}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Renamed: Live Prediction Challenges */}
          <Card className="lg:col-span-4 min-w-0">
            <CardHeader>
              <CardTitle>Live Prediction Challenges</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {openChallenges.length === 0 ? (
                <p className="text-xs text-kb-muted">
                  Only matches with active verified ball-by-ball feeds allow live predictions.
                </p>
              ) : (
                openChallenges.map((m) => (
                  <Link
                    key={m.id}
                    href={`/matches/${encodeURIComponent(m.id)}?tab=predictions`}
                    className="block rounded-xl border border-kb-border bg-kb-surface p-3 hover:border-kb-green/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-kb-text">
                        {m.teamA} vs {m.teamB}
                      </span>
                      <Badge variant={m.source === 'DEMO' ? 'warning' : 'live'}>
                        {m.source === 'DEMO' ? 'DEMO' : 'LIVE'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-kb-cyan">
                      Innings {m.currentInnings} · Target Over {m.nextPredictionOver} (
                      {m.nextPredictionOver}.1–{m.nextPredictionOver}.6) open
                    </p>
                  </Link>
                ))
              )}

              <div className="mt-4 rounded-xl border border-kb-border bg-kb-surface p-3 space-y-1.5 text-[11px] text-kb-muted">
                <p className="font-semibold text-kb-text flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-kb-green" /> Competitive Rules
                </p>
                <p className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3 w-3 text-kb-green" /> Exact run bucket: +10 pts
                </p>
                <p className="flex items-center gap-1.5">
                  <Flame className="h-3 w-3 text-kb-cyan" /> Adjacent bucket: +3 pts
                </p>
                <p>Strictly points-only • Locked on backend once over begins • Idempotent settlement.</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
