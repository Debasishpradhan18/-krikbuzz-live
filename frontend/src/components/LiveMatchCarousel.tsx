'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, FlaskConical } from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import {
  formatLifecycleStatusText,
  getTeamMeta,
  getTeamScoreLine,
  isLiveOrDelayedStatus,
  isScheduledStatus,
} from '@/lib/cricketUi';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { MatchSummary } from '@/types';

interface LiveMatchCarouselProps {
  selectedMatchId?: string;
  initialMatches?: MatchSummary[];
}

export function LiveMatchCarousel({
  selectedMatchId,
  initialMatches,
}: LiveMatchCarouselProps) {
  const [matches, setMatches] = useState<MatchSummary[]>(initialMatches ?? []);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialMatches && initialMatches.length > 0) {
      setMatches(initialMatches);
    }
  }, [initialMatches]);

  useEffect(() => {
    let active = true;
    const load = () => {
      api
        .getMatches()
        .then((res) => {
          if (active) setMatches(res.matches);
        })
        .catch(() => undefined);
    };

    if (!initialMatches || initialMatches.length === 0) {
      load();
    }
    const timer = setInterval(load, 15_000);

    const onPulse = (ev: Event) => {
      const custom = ev as CustomEvent<{ match: MatchSummary }>;
      if (!custom.detail?.match) return;
      const updated = custom.detail.match;
      setMatches((prev) =>
        prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)),
      );
    };

    window.addEventListener('krikbuzz:match-pulse', onPulse);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('krikbuzz:match-pulse', onPulse);
    };
  }, [initialMatches]);

  const ordered = useMemo(() => {
    const rank = (m: MatchSummary) => {
      if (m.source === 'DEMO') return 3;
      if (isLiveOrDelayedStatus(m.status)) return 0;
      if (isScheduledStatus(m.status)) return 1;
      return 2;
    };
    return [...matches].sort((a, b) => rank(a) - rank(b));
  }, [matches]);

  if (ordered.length === 0) return null;

  const scrollByAmount = (delta: number) => {
    scrollerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="w-full overflow-x-clip border-b border-kb-border bg-kb-surface/70">
      <div className="relative mx-auto max-w-[1440px] px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => scrollByAmount(-310)}
            aria-label="Scroll matches left"
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-kb-border bg-kb-card text-kb-muted hover:text-kb-text md:inline-flex"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div
            ref={scrollerRef}
            className="flex min-w-0 flex-1 items-stretch gap-2.5 overflow-x-auto kb-scroll-thin py-0.5"
          >
            {ordered.map((m) => {
              const isSelected = selectedMatchId === m.id;
              const isDemo = m.source === 'DEMO' || m.isSimulated;
              const isLive = m.status === 'LIVE' && !isDemo;
              const metaA = getTeamMeta(m.teamA);
              const metaB = getTeamMeta(m.teamB);
              const scoreA = getTeamScoreLine(m, m.teamA);
              const scoreB = getTeamScoreLine(m, m.teamB);

              const chaseSummary = isDemo
                ? 'Isolated Demo Sandbox'
                : formatLifecycleStatusText(m);

              return (
                <Link
                  key={m.id}
                  href={`/matches/${encodeURIComponent(m.id)}`}
                  className={cn(
                    'group flex w-[245px] shrink-0 flex-col justify-between rounded-xl border px-3 py-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan sm:w-[265px]',
                    isSelected
                      ? 'border-kb-green bg-kb-elevated ring-1 ring-kb-green/40'
                      : 'border-kb-border bg-kb-card hover:border-kb-cyan/60 hover:bg-kb-elevated/60',
                  )}
                >
                  {/* Top meta */}
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate font-medium text-kb-muted">
                      {(m.matchType ?? 'T20').toUpperCase()}
                      {m.matchNumberLabel ? ` • ${m.matchNumberLabel}` : ''}
                      {m.seriesName ? ` • ${m.seriesName}` : isDemo ? ' • Demo Match' : ''}
                    </span>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-semibold uppercase tracking-wider',
                        isDemo
                          ? 'bg-kb-warning/15 text-kb-warning'
                          : isLive
                            ? 'bg-kb-live/15 text-kb-live'
                            : m.status === 'DELAYED' || m.status === 'POSTPONED' || m.staleStatusWarning
                              ? 'bg-kb-warning/15 text-kb-warning'
                              : m.status === 'UPCOMING'
                                ? 'bg-kb-cyan/15 text-kb-cyan'
                                : 'bg-kb-elevated text-kb-muted',
                      )}
                    >
                      {isDemo ? (
                        <>
                          <FlaskConical className="h-2.5 w-2.5" aria-hidden="true" />
                          DEMO
                        </>
                      ) : isLive ? (
                        <>
                          <span className="h-1.5 w-1.5 rounded-full bg-kb-live animate-pulse" />
                          LIVE
                        </>
                      ) : (
                        m.status
                      )}
                    </span>
                  </div>

                  {/* Both teams & scores */}
                  <div className="mt-1.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <TeamBadge name={m.teamA} logoUrl={m.teamALogo} size="xs" />
                        <span className="truncate text-xs font-semibold text-kb-text">
                          {metaA.code}
                        </span>
                      </div>
                      <span className="font-score text-sm font-bold text-kb-text shrink-0">
                        {scoreA ? `${scoreA.runs}/${scoreA.wickets} (${scoreA.overs})` : '--'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <TeamBadge name={m.teamB} logoUrl={m.teamBLogo} size="xs" />
                        <span className="truncate text-xs font-semibold text-kb-text">
                          {metaB.code}
                        </span>
                      </div>
                      <span className="font-score text-sm font-bold text-kb-text shrink-0">
                        {scoreB ? `${scoreB.runs}/${scoreB.wickets} (${scoreB.overs})` : '--'}
                      </span>
                    </div>
                  </div>

                  {/* Equation / Status footer */}
                  <p className="mt-1.5 truncate border-t border-kb-border/60 pt-1 text-[10px] font-medium text-kb-cyan">
                    {chaseSummary}
                  </p>
                </Link>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => scrollByAmount(310)}
            aria-label="Scroll matches right"
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-kb-border bg-kb-card text-kb-muted hover:text-kb-text md:inline-flex"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
