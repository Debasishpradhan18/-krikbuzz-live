'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BarChart3 } from 'lucide-react';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { MatchSummary } from '@/types';

interface PlayerStatLeader {
  name: string;
  team: string;
  format: string;
  matchId: string;
  matchLabel: string;
  runs?: number;
  balls?: number;
  strikeRate?: number;
  wickets?: number;
  overs?: string;
  economy?: number;
}

type FormatFilter = 'ALL' | 'T20' | 'ODI' | 'TEST';

export default function StatsPage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [detailed, setDetailed] = useState<MatchSummary[]>([]);
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('ALL');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api
      .getMatches()
      .then(async (res) => {
        if (!active) return;
        const real = res.matches.filter((m) => m.source !== 'DEMO' && !m.isSimulated);
        setMatches(real);
        const topSubset = real.slice(0, 8);
        const details = await Promise.all(
          topSubset.map((m) =>
            api
              .getMatch(m.id)
              .then((r) => r.match)
              .catch(() => null),
          ),
        );
        if (active) {
          setDetailed(details.filter((d): d is MatchSummary => Boolean(d)));
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const { topBatters, topBowlers } = useMemo(() => {
    const batters: PlayerStatLeader[] = [];
    const bowlers: PlayerStatLeader[] = [];

    for (const m of detailed) {
      const fmt = (m.matchType ?? 'T20').toUpperCase();
      const normalizedFmt: FormatFilter = fmt.includes('TEST')
        ? 'TEST'
        : fmt.includes('ODI') || fmt.includes('LIST')
          ? 'ODI'
          : 'T20';

      if (formatFilter !== 'ALL' && normalizedFmt !== formatFilter) continue;

      const label = `${m.teamA} vs ${m.teamB}`;
      for (const inn of m.inningsCards ?? []) {
        for (const b of inn.battingCard ?? []) {
          if (b.didNotBat || (b.runs === 0 && b.balls === 0)) continue;
          batters.push({
            name: b.name,
            team: inn.battingTeam,
            format: normalizedFmt,
            matchId: m.id,
            matchLabel: label,
            runs: b.runs,
            balls: b.balls,
            strikeRate: b.strikeRate,
          });
        }
        for (const bw of inn.bowlingCard ?? []) {
          if (bw.overs === '0.0' && bw.runsConceded === 0) continue;
          bowlers.push({
            name: bw.name,
            team: inn.bowlingTeam,
            format: normalizedFmt,
            matchId: m.id,
            matchLabel: label,
            wickets: bw.wickets,
            overs: bw.overs,
            economy: bw.economy,
          });
        }
      }
    }

    batters.sort((a, b) => (b.runs ?? 0) - (a.runs ?? 0) || (b.strikeRate ?? 0) - (a.strikeRate ?? 0));
    bowlers.sort((a, b) => (b.wickets ?? 0) - (a.wickets ?? 0) || (a.economy ?? 99) - (b.economy ?? 99));
    return { topBatters: batters, topBowlers: bowlers };
  }, [detailed, formatFilter]);

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <LiveMatchCarousel />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-5 sm:px-5">
        <div className="rounded-xl border border-kb-border bg-kb-surface px-4 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-kb-green" />
              <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
                CRICKET STATISTICS &amp; PERFORMERS
              </h1>
            </div>
            <p className="mt-1 text-xs text-kb-muted sm:text-sm">
              Verified batting and bowling leaders extracted strictly from synced real-match scorecards (zero synthetic figures).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <div className="inline-flex max-w-full flex-wrap rounded-lg border border-kb-border bg-kb-card p-1 text-xs">
              {(['ALL', 'T20', 'ODI', 'TEST'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormatFilter(fmt)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium transition-colors',
                    formatFilter === fmt
                      ? 'bg-kb-green text-kb-green-ink font-semibold'
                      : 'text-kb-muted hover:text-kb-text',
                  )}
                >
                  {fmt === 'ALL' ? 'All Formats' : fmt}
                </button>
              ))}
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href="/matches/demo?tab=analytics">Demo Analytics</Link>
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
            <div className="h-64 animate-pulse rounded-xl border border-kb-border bg-kb-card" />
            <div className="h-64 animate-pulse rounded-xl border border-kb-border bg-kb-card" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 [&>*]:min-w-0">
            <Card className="min-w-0">
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle>Top Batting Performances ({formatFilter})</CardTitle>
                <Badge variant="success">Runs</Badge>
              </CardHeader>
              <CardContent>
                {topBatters.length === 0 ? (
                  <p className="py-6 text-center text-xs text-kb-muted">
                    No detailed {formatFilter === 'ALL' ? '' : `${formatFilter} `}batting performances available yet ({matches.length} real matches indexed).
                  </p>
                ) : (
                  <div className="overflow-x-auto kb-scroll-thin">
                    <table className="w-full min-w-[420px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-kb-border text-[11px] uppercase text-kb-muted">
                          <th className="sticky left-0 bg-kb-card py-2 pr-3">Batter</th>
                          <th className="py-2 pr-3">Match</th>
                          <th className="py-2 px-2 text-right">R (B)</th>
                          <th className="py-2 pl-2 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-kb-border/60 tabular-nums">
                        {topBatters.slice(0, 12).map((b, i) => (
                          <tr key={`${b.matchId}-${b.name}-${i}`}>
                            <td className="sticky left-0 bg-kb-card py-2 pr-3">
                              <p className="font-semibold text-kb-text">{b.name}</p>
                              <p className="text-[10px] text-kb-muted">{b.team}</p>
                            </td>
                            <td className="py-2 pr-3">
                              <Link
                                href={`/matches/${encodeURIComponent(b.matchId)}?tab=scorecard`}
                                className="text-[11px] text-kb-cyan hover:underline"
                              >
                                {b.matchLabel}
                              </Link>
                            </td>
                            <td className="py-2 px-2 text-right font-score text-base font-bold text-kb-text">
                              {b.runs} <span className="text-xs font-normal text-kb-muted">({b.balls})</span>
                            </td>
                            <td className="py-2 pl-2 text-right text-kb-green font-medium">
                              {b.strikeRate?.toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="min-w-0">
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle>Top Bowling Figures ({formatFilter})</CardTitle>
                <Badge variant="info">Wickets</Badge>
              </CardHeader>
              <CardContent>
                {topBowlers.length === 0 ? (
                  <p className="py-6 text-center text-xs text-kb-muted">
                    No detailed {formatFilter === 'ALL' ? '' : `${formatFilter} `}bowling figures available yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto kb-scroll-thin">
                    <table className="w-full min-w-[420px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-kb-border text-[11px] uppercase text-kb-muted">
                          <th className="sticky left-0 bg-kb-card py-2 pr-3">Bowler</th>
                          <th className="py-2 pr-3">Match</th>
                          <th className="py-2 px-2 text-right">Wkts</th>
                          <th className="py-2 pl-2 text-right">Econ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-kb-border/60 tabular-nums">
                        {topBowlers.slice(0, 12).map((bw, i) => (
                          <tr key={`${bw.matchId}-${bw.name}-${i}`}>
                            <td className="sticky left-0 bg-kb-card py-2 pr-3">
                              <p className="font-semibold text-kb-text">{bw.name}</p>
                              <p className="text-[10px] text-kb-muted">{bw.team} • {bw.overs} ov</p>
                            </td>
                            <td className="py-2 pr-3">
                              <Link
                                href={`/matches/${encodeURIComponent(bw.matchId)}?tab=scorecard`}
                                className="text-[11px] text-kb-cyan hover:underline"
                              >
                                {bw.matchLabel}
                              </Link>
                            </td>
                            <td className="py-2 px-2 text-right font-score text-base font-bold text-kb-text">
                              {bw.wickets}
                            </td>
                            <td className="py-2 pl-2 text-right text-kb-cyan font-medium">
                              {bw.economy?.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        {detailed.length > 0 && (
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-kb-muted">
              Select any live or recent match to inspect interactive Win Probability History, Manhattan, Worm, and Partnership charts.
            </p>
            <Button asChild size="sm">
              <Link href={`/matches/${encodeURIComponent(detailed[0].id)}?tab=analytics`}>
                Open Match Analytics <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
          </Card>
        )}
      </main>
    </div>
  );
}
