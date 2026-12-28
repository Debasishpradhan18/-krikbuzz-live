'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, FlaskConical, MapPin } from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  classifyMatchCategory,
  formatLifecycleStatusText,
  getDataFreshnessState,
  getTeamScoreLine,
} from '@/lib/cricketUi';
import { cn } from '@/lib/utils';
import { MatchSummary } from '@/types';

export function MatchCard({ match }: { match: MatchSummary }) {
  const isDemo = match.source === 'DEMO' || match.isSimulated;
  const isLive = match.status === 'LIVE' && !isDemo;
  const category = classifyMatchCategory(match);
  const freshness = getDataFreshnessState(match);
  const scoreA = getTeamScoreLine(match, match.teamA);
  const scoreB = getTeamScoreLine(match, match.teamB);

  const chaseText = formatLifecycleStatusText(match);

  return (
    <Link
      href={`/matches/${encodeURIComponent(match.id)}`}
      className="group block w-full min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan rounded-xl"
    >
      <Card
        className={cn(
          'flex h-full w-full min-w-0 flex-col justify-between overflow-hidden p-3.5 sm:p-4 transition-all group-hover:border-kb-green/60 group-hover:bg-kb-elevated/40',
          isDemo && 'border-kb-warning/40',
        )}
      >
        {/* Top bar */}
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="rounded bg-kb-elevated px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-kb-cyan border border-kb-border">
                {(match.matchType ?? 'T20').toUpperCase()}
              </span>
              {match.matchNumberLabel && (
                <span className="rounded bg-kb-surface px-1.5 py-0.5 text-[10px] font-medium text-kb-text border border-kb-border/70">
                  {match.matchNumberLabel}
                </span>
              )}
              {category !== 'Demo' && (
                <span className="text-[10px] font-medium text-kb-muted">{category}</span>
              )}
            </div>
            <p className="mt-1 text-xs font-medium text-kb-muted truncate">
              {match.seriesName || (isDemo ? 'Competition Evaluation Sandbox' : 'Bilateral Series')}
            </p>
          </div>

          <Badge
            variant={
              isDemo
                ? 'warning'
                : isLive
                  ? 'live'
                  : match.status === 'DELAYED' || match.status === 'POSTPONED' || match.staleStatusWarning
                    ? 'warning'
                    : match.status === 'UPCOMING'
                      ? 'info'
                      : 'muted'
            }
            className="shrink-0"
          >
            {isDemo ? (
              <>
                <FlaskConical className="h-3 w-3" aria-hidden="true" />
                DEMO
              </>
            ) : isLive ? (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-kb-live animate-pulse" />
                LIVE
              </>
            ) : match.staleStatusWarning && match.status === 'UPCOMING' ? (
              'PENDING'
            ) : (
              match.status
            )}
          </Badge>
        </div>

        {/* Both Teams */}
        <div className="mt-3.5 space-y-2.5">
          {[
            { name: match.teamA, logo: match.teamALogo, score: scoreA },
            { name: match.teamB, logo: match.teamBLogo, score: scoreB },
          ].map((team) => {
            const isBattingNow =
              match.status === 'LIVE' &&
              match.battingTeam?.toLowerCase() === team.name.toLowerCase();
            return (
              <div key={team.name} className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <TeamBadge name={team.name} logoUrl={team.logo} size="sm" />
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={cn(
                        'truncate text-sm font-semibold',
                        isBattingNow ? 'text-kb-text' : 'text-kb-muted',
                      )}
                    >
                      {team.name}
                    </span>
                    {isBattingNow && (
                      <span
                        title="Currently batting"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-kb-green"
                      />
                    )}
                  </div>
                </div>
                <span
                  className={cn(
                    'font-score text-lg font-bold tracking-tight shrink-0',
                    isBattingNow ? 'text-kb-text' : 'text-kb-muted',
                  )}
                >
                  {team.score ? (
                    <>
                      {team.score.runs}/{team.score.wickets}{' '}
                      <span className="text-xs font-medium text-kb-muted">
                        ({team.score.overs})
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-normal text-kb-muted">Yet to bat</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* Venue & Status */}
        <div className="mt-3.5 space-y-1.5 border-t border-kb-border/70 pt-2.5">
          <p
            className={cn(
              'text-xs font-medium line-clamp-1',
              isLive ? 'text-kb-green' : 'text-kb-cyan',
            )}
          >
            {chaseText}
          </p>
          <div className="flex items-center justify-between gap-2 text-[11px] text-kb-muted">
            <span className="inline-flex items-center gap-1 truncate min-w-0">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{match.venue || 'Venue confirmed by match centre'}</span>
            </span>
            <span className="inline-flex items-center gap-1 shrink-0 font-medium text-kb-muted group-hover:text-kb-green transition-colors">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>{freshness.detail}</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
