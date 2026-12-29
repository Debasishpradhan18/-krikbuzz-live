'use client';

import React from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Clock,
  FlaskConical,
  MapPin,
  Radio,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  formatLifecycleStatusText,
  formatRelativeAge,
  getDataFreshnessState,
  getTeamMeta,
  getTeamScoreLine,
} from '@/lib/cricketUi';
import { cn } from '@/lib/utils';
import { BallEvent, MatchSummary, WsConnectionStatus } from '@/types';

export function getBallPillLabel(ball: BallEvent): {
  text: string;
  className: string;
} {
  if (ball.isWicket) {
    return {
      text: ball.runs > 0 ? `W+${ball.runs}` : 'W',
      className: 'bg-kb-live text-white border-kb-live font-bold',
    };
  }
  if (ball.extraType === 'WIDE') {
    const total = ball.runs + ball.extras;
    return {
      text: total > 1 ? `WD+${total - 1}` : 'WD',
      className: 'bg-kb-warning/20 text-kb-warning border-kb-warning/45 font-semibold',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    const total = ball.runs + ball.extras;
    return {
      text: total > 1 ? `NB+${total - 1}` : 'NB',
      className: 'bg-kb-warning/20 text-kb-warning border-kb-warning/45 font-semibold',
    };
  }
  if (ball.extras > 0 && ball.runs === 0) {
    return {
      text: `E${ball.extras}`,
      className: 'bg-kb-warning/20 text-kb-warning border-kb-warning/45 font-semibold',
    };
  }
  if (ball.runs === 6) {
    return {
      text: '6',
      className: 'bg-kb-green/20 text-kb-green border-kb-green/50 font-bold',
    };
  }
  if (ball.runs === 4) {
    return {
      text: '4',
      className: 'bg-kb-cyan/20 text-kb-cyan border-kb-cyan/50 font-bold',
    };
  }
  if (ball.runs === 0) {
    return {
      text: '•',
      className: 'bg-kb-elevated text-kb-muted border-kb-border font-medium',
    };
  }
  return {
    text: String(ball.runs),
    className: 'bg-sky-500/15 text-sky-400 border-sky-500/35 font-semibold',
  };
}

interface LiveScoreboardProps {
  match: MatchSummary;
  recentBalls: BallEvent[];
  wsStatus: WsConnectionStatus;
  lastUpdatedAt: string | null;
  onReconnect: () => void;
}

export function LiveScoreboard({
  match,
  recentBalls,
  wsStatus,
  lastUpdatedAt,
  onReconnect,
}: LiveScoreboardProps) {
  const isDemo = match.source === 'DEMO' || match.isSimulated;
  const freshness = getDataFreshnessState(match);
  const metaA = getTeamMeta(match.teamA);
  const metaB = getTeamMeta(match.teamB);
  const scoreA = getTeamScoreLine(match, match.teamA);
  const scoreB = getTeamScoreLine(match, match.teamB);

  const runsRemaining =
    match.score.target && match.score.target > 0
      ? Math.max(0, match.score.target - match.score.runs)
      : null;

  const isBattingA = match.battingTeam?.toLowerCase() === match.teamA.toLowerCase();
  const isBattingB = match.battingTeam?.toLowerCase() === match.teamB.toLowerCase();

  const verifiedRecent = recentBalls
    .filter((b) => !(b as unknown as { externalBallKey?: string }).externalBallKey?.includes(':snap:'))
    .slice(0, 12);

  const latestBall = verifiedRecent[verifiedRecent.length - 1] ?? null;
  const latestEventCallout =
    latestBall && match.status === 'LIVE'
      ? latestBall.isWicket
        ? { label: `WICKET · ${latestBall.batter}`, tone: 'wicket' as const, seq: latestBall.seq }
        : latestBall.runs === 6
          ? { label: `MAXIMUM SIX · ${latestBall.batter}`, tone: 'six' as const, seq: latestBall.seq }
          : latestBall.runs === 4
            ? { label: `BOUNDARY FOUR · ${latestBall.batter}`, tone: 'four' as const, seq: latestBall.seq }
            : null
      : null;

  // Deduplicate crease batters strictly by id + normalized name
  const creaseBatters: NonNullable<typeof match.striker>[] = [];
  if (match.status === 'LIVE') {
    const seenCreaseKeys = new Set<string>();
    for (const candidate of [match.striker, match.nonStriker]) {
      if (!candidate || candidate.isOut) continue;
      const key = `${candidate.id}|${candidate.name.trim().toLowerCase()}`;
      if (seenCreaseKeys.has(candidate.id) || seenCreaseKeys.has(candidate.name.trim().toLowerCase())) {
        continue;
      }
      seenCreaseKeys.add(candidate.id);
      seenCreaseKeys.add(candidate.name.trim().toLowerCase());
      seenCreaseKeys.add(key);
      creaseBatters.push(candidate);
    }
  }

  const connLabel = (() => {
    if (wsStatus === 'offline') return { text: 'Offline', variant: 'muted' as const };
    if (wsStatus === 'reconnecting') return { text: 'Reconnecting', variant: 'warning' as const };
    if (wsStatus === 'synchronizing') return { text: 'Updating', variant: 'info' as const };
    return { text: freshness.label, variant: freshness.tone === 'live' ? ('live' as const) : freshness.tone === 'green' ? ('success' as const) : freshness.tone === 'warning' ? ('warning' as const) : freshness.tone === 'cyan' ? ('info' as const) : ('muted' as const) };
  })();

  const verifiedSyncTime = match.lastSyncedAt || lastUpdatedAt;

  return (
    <Card className="overflow-hidden border-kb-border">
      {/* Subtle dual-team top accent bar */}
      <div
        className="h-1 w-full"
        style={{
          background: `linear-gradient(90deg, ${metaA.accentColor}, ${metaB.accentColor})`,
        }}
      />

      <div className="p-3 sm:p-5 space-y-4">
        {/* Top Meta Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Badge variant={connLabel.variant}>
              {wsStatus === 'offline' ? (
                <WifiOff className="h-3 w-3" aria-hidden="true" />
              ) : isDemo ? (
                <FlaskConical className="h-3 w-3" aria-hidden="true" />
              ) : wsStatus === 'live' ? (
                <Radio className="h-3 w-3 animate-pulse" aria-hidden="true" />
              ) : (
                <Activity className="h-3 w-3" aria-hidden="true" />
              )}
              {connLabel.text}
            </Badge>

            <span className="rounded bg-kb-elevated px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-kb-cyan border border-kb-border">
              {(match.matchType ?? 'T20').toUpperCase()}
            </span>

            {match.matchNumberLabel && (
              <span className="rounded bg-kb-surface px-2 py-0.5 text-[11px] font-medium text-kb-text border border-kb-border">
                {match.matchNumberLabel}
              </span>
            )}

            {match.seriesName && (
              <span className="text-xs font-medium text-kb-muted truncate">
                {match.seriesName}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-kb-muted flex-wrap">
            {latestEventCallout && (
              <motion.span
                key={`callout-${latestEventCallout.seq}`}
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.22 }}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                  latestEventCallout.tone === 'wicket'
                    ? 'border-kb-live bg-kb-live/20 text-kb-live'
                    : latestEventCallout.tone === 'six'
                      ? 'border-kb-green bg-kb-green/20 text-kb-green'
                      : 'border-kb-cyan bg-kb-cyan/20 text-kb-cyan',
                )}
              >
                {latestEventCallout.label}
              </motion.span>
            )}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {verifiedSyncTime ? `Updated ${formatRelativeAge(verifiedSyncTime)}` : freshness.detail}
            </span>
            {(wsStatus === 'offline' || wsStatus === 'reconnecting') && (
              <Button size="sm" variant="outline" onClick={onReconnect} className="h-7 px-2 text-[11px]">
                <RefreshCw className="mr-1 h-3 w-3" />
                Reconnect
              </Button>
            )}
          </div>
        </div>

        {/* Dual-Team Main Scoreboard */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-kb-border bg-kb-surface/90 p-2.5 sm:grid-cols-2 sm:gap-4 sm:p-4 [&>*]:min-w-0">
          {[
            { name: match.teamA, logo: match.teamALogo, score: scoreA, active: isBattingA, meta: metaA },
            { name: match.teamB, logo: match.teamBLogo, score: scoreB, active: isBattingB, meta: metaB },
          ].map((team) => (
            <div
              key={team.name}
              className={cn(
                'flex min-w-0 items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-colors sm:gap-3 sm:px-3.5 sm:py-3',
                team.active && match.status === 'LIVE'
                  ? 'border-kb-green/45 bg-kb-elevated/70'
                  : 'border-kb-border/60 bg-kb-card/60',
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <TeamBadge name={team.name} logoUrl={team.logo} size="lg" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold text-kb-text truncate sm:text-base">
                      {team.name}
                    </span>
                    {team.active && match.status === 'LIVE' && (
                      <span className="rounded bg-kb-green/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-kb-green">
                        Batting
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-kb-muted">
                    {team.meta.code}
                    {team.score && team.active
                      ? ` • CRR ${match.score.runRate.toFixed(2)}`
                      : ''}
                  </p>
                </div>
              </div>

              <motion.div
                key={`${team.name}-${team.score?.runs ?? 'x'}-${team.score?.wickets ?? 'x'}-${team.score?.overs ?? 'x'}`}
                initial={{ opacity: 0.7, y: -2 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="text-right shrink-0"
              >
                {team.score ? (
                  <>
                    <p className="font-score text-3xl font-extrabold leading-none tracking-tight text-kb-text sm:text-4xl">
                      {team.score.runs}/{team.score.wickets}
                    </p>
                    <p className="mt-1 font-score text-sm font-semibold text-kb-muted">
                      {team.score.overs} ov
                    </p>
                  </>
                ) : (
                  <p className="text-xs font-medium text-kb-muted">
                    {match.status === 'UPCOMING' ? 'Scheduled' : 'Yet to bat'}
                  </p>
                )}
              </motion.div>
            </div>
          ))}
        </div>

        {/* Equation / Rate KPI Strip & Match Status */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-kb-border/80 bg-kb-surface px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-kb-cyan sm:text-sm">
              {isDemo && !match.resultText
                ? `Demo Simulator Cycle #${match.currentCycleNumber ?? 1} • Innings ${match.currentInnings}`
                : formatLifecycleStatusText(match)}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-kb-muted">
              {match.tossText && <span>{match.tossText}</span>}
              {match.venue && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {match.venue}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 tabular-nums">
            <div className="rounded-lg border border-kb-border bg-kb-card px-2.5 py-1 text-center">
              <p className="text-[10px] uppercase text-kb-muted">CRR</p>
              <p className="font-score text-sm font-bold text-kb-green">
                {match.score.runRate.toFixed(2)}
              </p>
            </div>
            {match.score.target && (
              <div className="rounded-lg border border-kb-border bg-kb-card px-2.5 py-1 text-center">
                <p className="text-[10px] uppercase text-kb-muted">Target</p>
                <p className="font-score text-sm font-bold text-kb-text">
                  {match.score.target}
                </p>
              </div>
            )}
            {(match.status === 'LIVE' || match.status === 'DELAYED') &&
              match.score.requiredRunRate !== null &&
              match.score.requiredRunRate !== undefined && (
                <div className="rounded-lg border border-kb-border bg-kb-card px-2.5 py-1 text-center">
                  <p className="text-[10px] uppercase text-kb-muted">RRR</p>
                  <p className="font-score text-sm font-bold text-kb-warning">
                    {match.score.requiredRunRate.toFixed(2)}
                  </p>
                </div>
              )}
            {(match.status === 'LIVE' || match.status === 'DELAYED') &&
              match.remainingBalls !== null &&
              match.remainingBalls !== undefined && (
                <div className="rounded-lg border border-kb-border bg-kb-card px-2.5 py-1 text-center">
                  <p className="text-[10px] uppercase text-kb-muted">Balls Left</p>
                  <p className="font-score text-sm font-bold text-kb-cyan">
                    {match.remainingBalls}
                  </p>
                </div>
              )}
          </div>
        </div>

        {/* Crease Trio: Current Batters & Bowler */}
        {(creaseBatters.length > 0 || match.currentBowler) && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 [&>*]:min-w-0">
            {/* Batters at crease */}
            <div className="min-w-0 rounded-xl border border-kb-border bg-kb-surface p-2.5 sm:p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-kb-muted">
                <span>At The Crease</span>
                <span className="tabular-nums">R (B) • 4s / 6s • SR</span>
              </div>
              <div className="space-y-1.5">
                {creaseBatters.length === 0 ? (
                  <p className="text-xs text-kb-muted">Innings break or batters unavailable.</p>
                ) : (
                  creaseBatters.map((batter, idx) => (
                    <div
                      key={batter.id || batter.name}
                      className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs"
                    >
                      <span className="min-w-0 truncate font-semibold text-kb-text">
                        {batter.name}
                        {idx === 0 && (
                          <span className="ml-1 text-kb-green" title="On strike">
                            *
                          </span>
                        )}
                      </span>
                      <span className="font-score text-sm font-bold text-kb-text tabular-nums shrink-0">
                        {batter.runs}{' '}
                        <span className="font-sans text-[10px] sm:text-[11px] font-normal text-kb-muted">
                          ({batter.balls}) · {batter.fours}x4 · {batter.sixes}x6 ·{' '}
                          {batter.strikeRate.toFixed(1)}
                        </span>
                      </span>
                    </div>
                  ))
                )}
              </div>
              {(match.partnership || match.lastWicketText) && (
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-kb-border/60 pt-1.5 text-[11px] text-kb-muted">
                  {match.partnership && (
                    <span>
                      Partnership:{' '}
                      <strong className="text-kb-text">
                        {match.partnership.runs} ({match.partnership.balls})
                      </strong>
                    </span>
                  )}
                  {match.lastWicketText && <span>Last Wkt: {match.lastWicketText}</span>}
                </div>
              )}
            </div>

            {/* Active Bowler */}
            <div className="min-w-0 rounded-xl border border-kb-border bg-kb-surface p-2.5 sm:p-3 flex flex-col justify-between">
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-kb-muted">
                  <span>Current Bowling Attack</span>
                  <span className="tabular-nums">O-M-R-W • Econ</span>
                </div>
                <div className="space-y-1.5">
                  {[match.currentBowler, match.otherBowler].filter(Boolean).map((bw, idx) => (
                    <div
                      key={bw!.id || bw!.name}
                      className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs"
                    >
                      <span className="min-w-0 truncate font-semibold text-kb-text">
                        {bw!.name}
                        {idx === 0 && <span className="ml-1 text-kb-cyan">*</span>}
                      </span>
                      <span className="font-score text-sm font-bold text-kb-text tabular-nums shrink-0">
                        {bw!.overs}-{bw!.maidens ?? 0}-{bw!.runsConceded}-{bw!.wickets}{' '}
                        <span className="font-sans text-[10px] sm:text-[11px] font-normal text-kb-muted">
                          (Econ {bw!.economy.toFixed(2)})
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Recent Deliveries Strip */}
        {(verifiedRecent.length > 0 || match.recentOversText) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-kb-border/70 pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-kb-muted shrink-0">
              Recent Balls
            </span>
            {verifiedRecent.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {verifiedRecent.map((b) => {
                  const pill = getBallPillLabel(b);
                  return (
                    <span
                      key={b.seq}
                      title={`${b.over}.${b.ball} • ${b.bowler} to ${b.batter}`}
                      className={cn(
                        'inline-flex h-7 min-w-[1.85rem] items-center justify-center rounded-full border px-1.5 text-[11px] tabular-nums',
                        pill.className,
                      )}
                    >
                      {pill.text}
                    </span>
                  );
                })}
              </div>
            ) : (
              <span className="font-mono text-xs text-kb-text">{match.recentOversText}</span>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
