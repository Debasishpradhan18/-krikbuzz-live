'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Filter, FlaskConical, RefreshCw, Search, Trophy, X } from 'lucide-react';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { MatchCard } from '@/components/MatchCard';
import { Navbar } from '@/components/Navbar';
import { TeamBadge } from '@/components/TeamBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  classifyMatchCategory,
  formatLifecycleStatusText,
  formatRelativeAge,
  isLiveOrDelayedStatus,
  isScheduledStatus,
  isTerminalStatus,
  matchesSearchQuery,
  scoreMatchSearch,
} from '@/lib/cricketUi';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { CricketStatusInfo, MatchSummary } from '@/types';

export type ExplorerTabFilter =
  | 'all'
  | 'live'
  | 'upcoming'
  | 'completed'
  | 'international'
  | 'womens'
  | 'franchise'
  | 'domestic';

const FILTER_TABS: Array<{ id: ExplorerTabFilter; label: string }> = [
  { id: 'all', label: 'All Matches' },
  { id: 'live', label: 'Live' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'completed', label: 'Recent Results' },
  { id: 'international', label: 'International' },
  { id: 'womens', label: "Women's" },
  { id: 'franchise', label: 'Franchise Leagues' },
  { id: 'domestic', label: 'Domestic' },
];

export function MatchListExplorer({
  defaultFilter = 'all',
  pageTitle,
  pageSubtitle,
}: {
  defaultFilter?: ExplorerTabFilter;
  pageTitle?: string;
  pageSubtitle?: string;
}) {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [statusInfo, setStatusInfo] = useState<CricketStatusInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ExplorerTabFilter>(defaultFilter);
  const [query, setQuery] = useState('');
  const [remoteSearchMatches, setRemoteSearchMatches] = useState<MatchSummary[] | null>(null);
  const [searchingDb, setSearchingDb] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setRemoteSearchMatches(null);
      setSearchingDb(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchingDb(true);
      api
        .searchMatches(q, { limit: 40, signal: controller.signal })
        .then((res) => {
          setRemoteSearchMatches(res.matches.filter((m) => m.source !== 'DEMO' && !m.isSimulated));
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) setSearchingDb(false);
        });
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const loadData = async (force = false) => {
    try {
      if (force) {
        api.invalidateMatchCache();
      }
      const [mRes, cRes] = await Promise.all([
        api.getMatches(force),
        api.getCricketStatus().catch(() => null),
      ]);
      setMatches(mRes.matches);
      if (cRes) setStatusInfo(cRes);
      setError(null);
      window.dispatchEvent(
        new CustomEvent('krikbuzz:matches-loaded', { detail: { matches: mRes.matches } }),
      );
    } catch {
      setError('Unable to load live cricket centre right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(false);
    const id = setInterval(() => void loadData(true), 15_000);
    return () => clearInterval(id);
  }, []);

  const realMatches = useMemo(
    () => matches.filter((m) => m.source !== 'DEMO' && !m.isSimulated),
    [matches],
  );
  const demoMatch = useMemo(
    () => matches.find((m) => m.id === 'demo' || m.source === 'DEMO' || m.isSimulated) ?? null,
    [matches],
  );

  const featuredMatch = useMemo(() => {
    const liveReal = realMatches.find((m) => isLiveOrDelayedStatus(m.status));
    if (liveReal) return liveReal;
    return realMatches[0] ?? demoMatch;
  }, [realMatches, demoMatch]);

  const queryMatchedAllReal = useMemo(() => {
    const q = query.trim();
    if (!q) return realMatches;
    const localHits = realMatches.filter((m) => matchesSearchQuery(m, q));
    if (!remoteSearchMatches) {
      return [...localHits].sort((a, b) => scoreMatchSearch(b, q) - scoreMatchSearch(a, q));
    }
    const merged = new Map<string, MatchSummary>();
    for (const m of remoteSearchMatches) merged.set(m.id, m);
    for (const m of localHits) {
      if (!merged.has(m.id)) merged.set(m.id, m);
    }
    return Array.from(merged.values()).sort(
      (a, b) => scoreMatchSearch(b, q) - scoreMatchSearch(a, q),
    );
  }, [realMatches, remoteSearchMatches, query]);

  const filteredMatches = useMemo(() => {
    return queryMatchedAllReal.filter((m) => {
      const cat = classifyMatchCategory(m);
      switch (filter) {
        case 'live':
          return isLiveOrDelayedStatus(m.status);
        case 'upcoming':
          return isScheduledStatus(m.status);
        case 'completed':
          return isTerminalStatus(m.status);
        case 'international':
          return cat === 'International';
        case 'womens':
          return cat === 'Womens';
        case 'franchise':
          return cat === 'Franchise';
        case 'domestic':
          return cat === 'Domestic';
        default:
          return true;
      }
    });
  }, [queryMatchedAllReal, filter]);

  const crossFilterFallback =
    query.trim().length > 0 && filteredMatches.length === 0 && queryMatchedAllReal.length > 0;

  // Group matches cleanly by status stage so multi-series fixtures pack dense 3-col grids without orphan single-card rows
  const groupedSections = useMemo(() => {
    const sourceList = crossFilterFallback ? queryMatchedAllReal : filteredMatches;
    const liveList = sourceList.filter((m) => isLiveOrDelayedStatus(m.status));
    const upcomingList = sourceList.filter((m) => isScheduledStatus(m.status));
    const completedList = sourceList.filter((m) => isTerminalStatus(m.status));

    const sections: Array<{ title: string; badge: string; list: MatchSummary[] }> = [];
    if (liveList.length > 0) {
      sections.push({ title: 'Live International, Franchise & Domestic', badge: `${liveList.length} Live`, list: liveList });
    }
    if (upcomingList.length > 0) {
      sections.push({ title: 'Upcoming Fixtures', badge: `${upcomingList.length} Scheduled`, list: upcomingList });
    }
    if (completedList.length > 0) {
      sections.push({ title: 'Recent Results', badge: `${completedList.length} Completed`, list: completedList });
    }
    return sections;
  }, [crossFilterFallback, queryMatchedAllReal, filteredMatches]);

  const liveCount = realMatches.filter((m) => isLiveOrDelayedStatus(m.status)).length;
  const upcomingCount = realMatches.filter((m) => isScheduledStatus(m.status)).length;
  const completedCount = realMatches.filter((m) => isTerminalStatus(m.status)).length;

  const freshnessBadge = (() => {
    if (!statusInfo) return { label: 'Connecting', tone: 'muted' as const };
    if (statusInfo.quotaExhausted) return { label: 'Feed Delayed (Cached)', tone: 'warning' as const };
    if (statusInfo.lastSyncedAt) {
      const age = Date.now() - new Date(statusInfo.lastSyncedAt).getTime();
      if (age < 45_000) return { label: 'Live Feed Active', tone: 'success' as const };
      return {
        label: `Updated ${formatRelativeAge(statusInfo.lastSyncedAt)}`,
        tone: 'info' as const,
      };
    }
    return { label: 'Waiting for Sync', tone: 'muted' as const };
  })();

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <LiveMatchCarousel initialMatches={matches} />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-4 sm:px-5 sm:py-6">
        {/* Compact Status & Summary Strip */}
        <div className="flex flex-col gap-3 rounded-xl border border-kb-border bg-kb-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
              {pageTitle || 'MATCH CENTRE & LIVE CRICKET INTELLIGENCE'}
            </h1>
            <p className="text-xs text-kb-muted sm:text-sm">
              {pageSubtitle ||
                `${liveCount} Live • ${upcomingCount} Upcoming • ${completedCount} Completed — Real-time analytics, predictions & grounded AI insights`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={freshnessBadge.tone}>{freshnessBadge.label}</Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadData(true)}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
          </div>
        </div>

        {/* Compact Featured Live Match Spotlight */}
        {featuredMatch && defaultFilter === 'all' && !query && (
          <Card className="min-w-0 overflow-hidden border-kb-green/35 bg-gradient-to-r from-kb-card via-kb-card to-kb-elevated/60 p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={featuredMatch.source === 'DEMO' ? 'warning' : featuredMatch.status === 'LIVE' ? 'live' : 'info'}>
                    {featuredMatch.source === 'DEMO' ? 'DEMO SANDBOX SPOTLIGHT' : featuredMatch.status === 'LIVE' ? 'FEATURED LIVE MATCH' : 'FEATURED MATCH'}
                  </Badge>
                  <span className="text-xs text-kb-muted truncate">
                    {featuredMatch.seriesName || 'Live Cricket Feed'}
                    {featuredMatch.venue ? ` • ${featuredMatch.venue}` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  {[featuredMatch.teamA, featuredMatch.teamB].map((teamName) => {
                    const isBatting =
                      featuredMatch.battingTeam?.toLowerCase() === teamName.toLowerCase();
                    const sc = featuredMatch.allInningsScores?.find(
                      (s) => s.battingTeam.toLowerCase() === teamName.toLowerCase(),
                    );
                    return (
                      <div key={teamName} className="flex items-center gap-2.5">
                        <TeamBadge
                          name={teamName}
                          logoUrl={
                            teamName === featuredMatch.teamA
                              ? featuredMatch.teamALogo
                              : featuredMatch.teamBLogo
                          }
                          size="md"
                        />
                        <div>
                          <p className="text-sm font-semibold text-kb-text">{teamName}</p>
                          <p className="font-score text-xl font-extrabold text-kb-green">
                            {sc
                              ? `${sc.runs}/${sc.wickets} (${sc.overs})`
                              : isBatting
                                ? `${featuredMatch.score.runs}/${featuredMatch.score.wickets} (${featuredMatch.score.overs})`
                                : featuredMatch.status === 'UPCOMING'
                                  ? 'Scheduled'
                                  : 'Yet to bat'}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(featuredMatch.resultText || featuredMatch.scheduledStartAt || featuredMatch.staleStatusWarning) && (
                  <p className="text-xs font-medium text-kb-cyan">
                    {formatLifecycleStatusText(featuredMatch)}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button asChild size="sm" className="gap-1.5">
                  <Link href={`/matches/${encodeURIComponent(featuredMatch.id)}`}>
                    <Activity className="h-4 w-4" />
                    Open Match Centre
                  </Link>
                </Button>
                <Button asChild variant="outline" size="sm" className="gap-1.5">
                  <Link href={`/matches/${encodeURIComponent(featuredMatch.id)}?tab=analytics`}>
                    Analytics & AI
                  </Link>
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Filters + Search Toolbar */}
        <div className="flex min-w-0 flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto kb-scroll-thin pb-1">
            {FILTER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={cn(
                  'whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan',
                  filter === t.id
                    ? 'border-kb-green/50 bg-kb-green/15 text-kb-green font-semibold'
                    : 'border-kb-border bg-kb-surface text-kb-muted hover:bg-kb-elevated hover:text-kb-text',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72 shrink-0">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-kb-muted"
              aria-hidden="true"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              placeholder="Filter IND vs SL, team, series, or venue..."
              aria-label="Filter matches"
              className="h-9 pl-8 pr-14 text-xs"
            />
            {searchingDb && (
              <span className="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 text-[10px] text-kb-cyan">
                Sync
              </span>
            )}
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-kb-muted hover:text-kb-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {crossFilterFallback && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-kb-cyan/35 bg-kb-surface px-3.5 py-2 text-xs">
            <span className="text-kb-muted">
              No matches under <span className="font-semibold text-kb-text">{FILTER_TABS.find((t) => t.id === filter)?.label ?? filter}</span> — showing <span className="font-semibold text-kb-cyan">{queryMatchedAllReal.length}</span> matching {queryMatchedAllReal.length === 1 ? 'fixture' : 'fixtures'} across All Matches.
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-[11px]"
              onClick={() => setFilter('all')}
            >
              Switch to All Matches
            </Button>
          </div>
        )}

        {/* Real Matches Grouped by Series */}
        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-48 animate-pulse rounded-xl border border-kb-border bg-kb-card"
              />
            ))}
          </div>
        ) : error ? (
          <Card className="border-kb-live/40 p-6 text-center">
            <p className="text-sm font-medium text-kb-live">{error}</p>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => void loadData(true)}>
              Retry Sync
            </Button>
          </Card>
        ) : groupedSections.length === 0 ? (
          <Card className="p-8 text-center">
            <Filter className="mx-auto h-7 w-7 text-kb-muted" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-kb-text">
              No real cricket matches match this filter
            </p>
            <p className="mt-1 text-xs text-kb-muted">
              Switch tabs to view other fixtures or test live ball-by-ball mechanics in the isolated Demo Sandbox below.
            </p>
            {(filter !== 'all' || query) && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setFilter('all');
                  setQuery('');
                }}
              >
                Show All Matches
              </Button>
            )}
          </Card>
        ) : (
          <div className="space-y-6">
            {groupedSections.map((sec) => (
              <section key={sec.title} className="space-y-3">
                <div className="flex items-center justify-between border-b border-kb-border pb-1.5">
                  <h2 className="text-sm font-bold tracking-wide text-kb-text flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-kb-cyan" />
                    {sec.title}
                  </h2>
                  <span className="text-[11px] font-medium text-kb-muted">
                    {sec.badge}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                  {sec.list.map((m) => (
                    <MatchCard key={m.id} match={m} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Strictly Isolated Competition Demo Sandbox */}
        {demoMatch && (
          <section className="pt-4 border-t border-kb-border space-y-3">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-kb-warning" aria-hidden="true" />
                <h2 className="text-sm font-bold text-kb-text">
                  Competition Demo Mode (Isolated Simulator Sandbox)
                </h2>
                <Badge variant="warning">Synthetic Feed • Isolated</Badge>
              </div>
              <p className="text-xs text-kb-muted">
                Guaranteed continuous ball-by-ball stream for WebSocket replay, prediction & AI testing. Never mixed with real scores.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
              <MatchCard match={demoMatch} />
              <Card className="min-w-0 overflow-hidden p-4 flex flex-col justify-between border-dashed border-kb-border bg-kb-surface/50 sm:col-span-1 lg:col-span-2">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-kb-text">
                    <Trophy className="h-4 w-4 text-kb-green" />
                    Interactive Evaluation Capabilities
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-kb-muted">
                    Open the Demo Sandbox to test WebSocket missed-event recovery (`since=seq`), real-time over prediction locking & settlement, Gemini grounded Q&A, boundary/wicket event simulation, and failover resilience even when external API quotas pause.
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="secondary">
                    <Link href="/matches/demo">Enter Demo Sandbox</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/predictions">Global Prediction Leaderboard</Link>
                  </Button>
                </div>
              </Card>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
