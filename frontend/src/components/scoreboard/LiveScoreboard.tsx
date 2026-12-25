'use client';

import { RefreshCw, Play, Wifi, WifiOff } from 'lucide-react';
import { BallEvent, MatchSummary, WsConnectionStatus } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { formatTime } from '@/lib/utils';

interface LiveScoreboardProps {
  match: MatchSummary;
  recentBalls: BallEvent[];
  connectionStatus: WsConnectionStatus;
  lastUpdatedAt: string | null;
  onManualReconnect: () => void;
  isAdmin: boolean;
  onAdminSimulate?: () => void;
  simulating?: boolean;
}

export function getBallPillLabel(ball: BallEvent): { text: string; className: string } {
  if (ball.isWicket) {
    return { text: 'W', className: 'bg-[#EF4444] text-white border-red-400/50' };
  }
  if (ball.extraType === 'WIDE') {
    return { text: `${ball.extras}wd`, className: 'bg-amber-500/20 text-[#F59E0B] border-amber-500/40' };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      text: `${ball.runs + ball.extras}nb`,
      className: 'bg-amber-500/20 text-[#F59E0B] border-amber-500/40',
    };
  }
  if (ball.runs === 6) {
    return { text: '6', className: 'bg-[#22C55E] text-[#052E16] border-emerald-400/50 font-bold' };
  }
  if (ball.runs === 4) {
    return { text: '4', className: 'bg-[#38BDF8] text-[#082F49] border-sky-400/50 font-bold' };
  }
  if (ball.runs === 0) {
    return { text: '•', className: 'bg-slate-800 text-[#94A3B8] border-slate-700' };
  }
  return { text: String(ball.runs), className: 'bg-slate-700/70 text-[#F8FAFC] border-slate-600' };
}

function ConnectionIndicator({
  status,
  onReconnect,
}: {
  status: WsConnectionStatus;
  onReconnect: () => void;
}) {
  if (status === 'live') {
    return (
      <Badge variant="live" aria-label="Connection status: Live">
        <span className="h-2 w-2 rounded-full bg-[#EF4444] animate-pulse" aria-hidden="true" />
        Live
      </Badge>
    );
  }
  if (status === 'synchronizing') {
    return (
      <Badge variant="info" aria-label="Connection status: Synchronizing">
        <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
        Synchronizing
      </Badge>
    );
  }
  if (status === 'reconnecting') {
    return (
      <Badge variant="warning" aria-label="Connection status: Reconnecting">
        <Wifi className="h-3 w-3" aria-hidden="true" />
        Reconnecting
      </Badge>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Badge variant="muted" aria-label="Connection status: Offline">
        <WifiOff className="h-3 w-3 text-[#EF4444]" aria-hidden="true" />
        Offline
      </Badge>
      <Button type="button" size="sm" variant="outline" onClick={onReconnect}>
        Retry
      </Button>
    </div>
  );
}

export function LiveScoreboard({
  match,
  recentBalls,
  connectionStatus,
  lastUpdatedAt,
  onManualReconnect,
  isAdmin,
  onAdminSimulate,
  simulating,
}: LiveScoreboardProps) {
  const lastSixBalls = recentBalls.slice(-6);
  const runsNeeded =
    match.score.target !== null && match.score.target !== undefined
      ? Math.max(0, match.score.target - match.score.runs)
      : null;

  return (
    <Card className="overflow-hidden border-slate-800 bg-[#111827]">
      <CardContent className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionIndicator status={connectionStatus} onReconnect={onManualReconnect} />
            <Badge variant="default">
              Cycle #{match.currentCycleNumber ?? 1} · Innings {match.currentInnings}
            </Badge>
            <span className="text-xs text-[#94A3B8]">
              T20 Match #{match.id}
              {lastUpdatedAt ? ` · Updated ${formatTime(lastUpdatedAt)}` : ''}
            </span>
          </div>

          {isAdmin && onAdminSimulate && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onAdminSimulate}
              disabled={simulating}
            >
              <Play className="mr-1.5 h-3.5 w-3.5 text-[#22C55E]" aria-hidden="true" />
              {simulating ? 'Simulating...' : 'Trigger Ball (Admin)'}
            </Button>
          )}
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-6">
            <div className="flex items-baseline justify-between gap-4 sm:justify-start">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#22C55E]">
                  Batting · {match.battingTeam}
                </p>
                <div className="mt-1 flex items-baseline gap-3">
                  <span
                    className="text-4xl font-extrabold tracking-tight tabular-nums text-[#F8FAFC] sm:text-5xl"
                    aria-live="polite"
                  >
                    {match.score.runs}/{match.score.wickets}
                  </span>
                  <span className="text-lg font-semibold tabular-nums text-[#94A3B8]">
                    ({match.score.overs} ov)
                  </span>
                </div>
              </div>

              <div className="text-right sm:ml-6 sm:text-left">
                <p className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
                  vs {match.bowlingTeam}
                </p>
                <p className="mt-1 text-sm font-semibold tabular-nums text-[#38BDF8]">
                  CRR {match.score.runRate.toFixed(2)}
                </p>
                {match.score.target !== null && match.score.target !== undefined && (
                  <p className="mt-0.5 text-xs tabular-nums text-[#F59E0B]">
                    Target {match.score.target} · Need {runsNeeded} · RRR{' '}
                    {match.score.requiredRunRate?.toFixed(2) ?? '0.00'}
                  </p>
                )}
              </div>
            </div>

            {match.resultText && (
              <p className="mt-3 text-xs text-[#94A3B8]">
                Previous Cycle: <span className="text-[#F8FAFC]">{match.resultText}</span>
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
            <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                At The Crease
              </p>
              <div className="mt-2 space-y-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[#F8FAFC]">
                    {match.striker ? `${match.striker.name} *` : 'Waiting...'}
                  </span>
                  <span className="shrink-0 tabular-nums text-[#22C55E]">
                    {match.striker ? `${match.striker.runs} (${match.striker.balls})` : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[#94A3B8]">
                  <span className="truncate">
                    {match.nonStriker ? match.nonStriker.name : '—'}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {match.nonStriker ? `${match.nonStriker.runs} (${match.nonStriker.balls})` : '—'}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#1E293B] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
                Current Bowler
              </p>
              <div className="mt-2 space-y-1.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-[#F8FAFC]">
                    {match.currentBowler?.name ?? 'Waiting...'}
                  </span>
                  <span className="shrink-0 tabular-nums text-[#38BDF8]">
                    {match.currentBowler
                      ? `${match.currentBowler.wickets}/${match.currentBowler.runsConceded}`
                      : '—'}
                  </span>
                </div>
                <p className="text-xs tabular-nums text-[#94A3B8]">
                  {match.currentBowler
                    ? `${match.currentBowler.overs} ov · Econ ${match.currentBowler.economy.toFixed(2)}`
                    : 'No balls bowled yet'}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4">
          <span className="text-xs font-medium uppercase tracking-wider text-[#94A3B8]">
            Recent Deliveries
          </span>
          {lastSixBalls.length === 0 ? (
            <span className="text-xs text-[#94A3B8]">Waiting for next delivery...</span>
          ) : (
            <div className="flex flex-wrap items-center gap-2" aria-label="Last six deliveries">
              {lastSixBalls.map((ball) => {
                const pill = getBallPillLabel(ball);
                return (
                  <span
                    key={ball.seq}
                    title={`Seq #${ball.seq} · ${ball.over}.${ball.ball} · ${ball.batter} vs ${ball.bowler}`}
                    className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-full border px-2 text-xs tabular-nums ${pill.className}`}
                  >
                    {pill.text}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
