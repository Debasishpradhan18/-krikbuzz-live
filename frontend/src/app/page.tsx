'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw, Radio, Trophy, Sparkles } from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { getBallPillLabel } from '@/components/scoreboard/LiveScoreboard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { api } from '@/services/api';
import { MatchSummary } from '@/types';

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = useCallback(async () => {
    setError(null);
    try {
      const res = await api.getMatches();
      setMatches(res.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live matches');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
    const timer = setInterval(() => void loadMatches(), 5000);
    return () => clearInterval(timer);
  }, [loadMatches]);

  return (
    <div className="min-h-screen bg-[#0B1120]">
      <Navbar />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <section className="mb-8 flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-[#111827] p-6 sm:flex-row sm:items-center">
          <div>
            <Badge variant="success" className="mb-2">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              AI-Powered Real-Time Match Centre
            </Badge>
            <h1 className="text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-3xl">
              Live Cricket Matches
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-[#94A3B8]">
              Follow ball-by-ball updates via native WebSockets, lock over predictions, climb the
              leaderboard, and ask our grounded AI assistant.
            </p>
          </div>
          <Button asChild size="lg" className="shrink-0">
            <Link href="/matches/demo">
              Open Demo Match
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </section>

        {loading ? (
          <div className="grid gap-5 md:grid-cols-2" aria-label="Loading live matches">
            {[1, 2].map((idx) => (
              <Card key={idx} className="animate-pulse p-6">
                <div className="h-4 w-28 rounded bg-slate-700" />
                <div className="mt-4 h-8 w-52 rounded bg-slate-700" />
                <div className="mt-3 h-4 w-40 rounded bg-slate-700" />
                <div className="mt-6 h-10 w-full rounded bg-slate-700" />
              </Card>
            ))}
          </div>
        ) : error ? (
          <Card className="border-red-500/30 bg-[#111827] p-8 text-center">
            <p className="text-sm font-medium text-[#EF4444]">{error}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => {
                setLoading(true);
                void loadMatches();
              }}
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          </Card>
        ) : matches.length === 0 ? (
          <Card className="p-8 text-center">
            <Trophy className="mx-auto h-8 w-8 text-[#94A3B8]" aria-hidden="true" />
            <p className="mt-3 text-sm text-[#94A3B8]">No active matches available right now.</p>
          </Card>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {matches.map((match) => (
              <Card
                key={match.id}
                className="overflow-hidden border-slate-800 bg-[#1E293B] transition-colors hover:border-slate-700"
              >
                <CardContent className="p-6">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="live">
                      <Radio className="h-3 w-3 animate-pulse" aria-hidden="true" />
                      {match.status}
                    </Badge>
                    <span className="text-xs font-medium text-[#94A3B8]">
                      Cycle #{match.currentCycleNumber ?? 1} · Innings {match.currentInnings}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#22C55E]">
                        {match.battingTeam} vs {match.bowlingTeam}
                      </p>
                      <p className="mt-1 text-3xl font-extrabold tabular-nums text-[#F8FAFC]">
                        {match.score.runs}/{match.score.wickets}
                        <span className="ml-2 text-base font-medium text-[#94A3B8]">
                          ({match.score.overs} ov)
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-[#94A3B8]">Run Rate</p>
                      <p className="text-lg font-bold tabular-nums text-[#38BDF8]">
                        {match.score.runRate.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  {match.score.target !== null && match.score.target !== undefined && (
                    <p className="mt-2 text-xs text-[#F59E0B]">
                      Target: {match.score.target} · RRR{' '}
                      {match.score.requiredRunRate?.toFixed(2) ?? '0.00'}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    {match.recentBalls.slice(-6).map((b) => {
                      const pill = getBallPillLabel(b);
                      return (
                        <span
                          key={b.seq}
                          className={`inline-flex h-7 min-w-[1.75rem] items-center justify-center rounded-full border px-1.5 text-xs tabular-nums ${pill.className}`}
                        >
                          {pill.text}
                        </span>
                      );
                    })}
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-700/70 pt-4">
                    <span className="text-xs text-[#94A3B8]">
                      {match.striker
                        ? `${match.striker.name} ${match.striker.runs} (${match.striker.balls})`
                        : 'Live simulator active'}
                    </span>
                    <Button asChild size="sm">
                      <Link href={`/matches/${match.id}`}>
                        View Match
                        <ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
