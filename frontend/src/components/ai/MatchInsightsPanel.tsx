'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, Flame, Gauge, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatRelativeAge } from '@/lib/cricketUi';
import { formatTime } from '@/lib/utils';
import { api } from '@/services/api';
import { MatchInsights } from '@/types';

interface MatchInsightsPanelProps {
  matchId?: string;
  insights?: MatchInsights | null;
  loading?: boolean;
  onRefresh?: () => void;
  refreshTrigger?: number;
  lastSyncedAt?: string | null;
  inningsSummary?: { inningsNumber: number; highlights: string[] } | null;
  matchStatus?: string;
  battingTeam?: string;
  scoreRuns?: number;
  scoreWickets?: number;
}

export function MatchInsightsPanel({
  matchId,
  insights: controlledInsights,
  loading: controlledLoading,
  onRefresh,
  refreshTrigger,
  lastSyncedAt,
  inningsSummary,
}: MatchInsightsPanelProps) {
  const [localInsights, setLocalInsights] = useState<MatchInsights | null>(null);
  const [localLoading, setLocalLoading] = useState(false);

  const isControlled = controlledInsights !== undefined;

  const fetchSelf = useCallback(async () => {
    if (!matchId || isControlled) return;
    setLocalLoading(true);
    try {
      const res = await api.getMatchInsights(matchId);
      setLocalInsights(res.insights);
    } catch {
      // keep previous
    } finally {
      setLocalLoading(false);
    }
  }, [matchId, isControlled]);

  useEffect(() => {
    if (!isControlled && matchId) {
      void fetchSelf();
    }
  }, [isControlled, matchId, refreshTrigger, fetchSelf]);

  const insights = isControlled ? controlledInsights : localInsights;
  const loading = isControlled ? Boolean(controlledLoading) : localLoading;
  const handleRefresh = onRefresh ?? fetchSelf;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <TrendingUp className="h-4 w-4 text-kb-green" aria-hidden="true" />
            AI Match Intelligence &amp; Tactical Insights
          </CardTitle>
          <p className="mt-0.5 text-[11px] text-kb-muted">
            {insights?.groundedScore
              ? `Snapshot: ${insights.groundedScore} · As of ${formatTime(insights.groundedAsOf || insights.generatedAt)}`
              : lastSyncedAt
                ? `Synced ${formatRelativeAge(lastSyncedAt)} • Grounded in PostgreSQL`
                : 'Verified telemetry grounded in PostgreSQL match state.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {insights && (
            <Badge variant={insights.source === 'ai' ? 'success' : 'muted'}>
              {insights.source === 'ai' ? (
                <>
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  AI Verified
                </>
              ) : (
                <>
                  <Cpu className="h-3 w-3" aria-hidden="true" />
                  Verified Facts
                </>
              )}
            </Badge>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={loading}
            aria-label="Refresh match insights"
            className="h-8 px-2.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {loading && !insights ? (
          <div className="space-y-2.5 animate-pulse">
            <div className="h-4 w-3/4 rounded bg-kb-elevated" />
            <div className="h-4 w-2/3 rounded bg-kb-elevated" />
            <div className="h-4 w-1/2 rounded bg-kb-elevated" />
          </div>
        ) : !insights ? (
          <p className="text-xs text-kb-muted">
            Insights will populate as soon as match records are synchronized.
          </p>
        ) : (
          <>
            <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-kb-cyan">
                  Match Situation (Verified Fact)
                </p>
                <span className="text-[10px] text-kb-muted">PostgreSQL Grounded</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-kb-text sm:text-sm">
                {insights.situationSummary}
              </p>
              {insights.chaseAnalysis && (
                <p className="mt-1.5 text-xs font-medium text-kb-warning">
                  {insights.chaseAnalysis}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
              <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-green">
                  Key Batting Performer
                </p>
                <p className="mt-1 text-xs leading-relaxed text-kb-text">
                  {insights.topBatterInsight}
                </p>
              </div>
              <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-cyan">
                  Key Bowling Performer
                </p>
                <p className="mt-1 text-xs leading-relaxed text-kb-text">
                  {insights.topBowlerInsight}
                </p>
              </div>

              {insights.turningPoints && (
                <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
                  <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-kb-warning">
                    <Flame className="h-3 w-3" aria-hidden="true" />
                    Turning Points
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-kb-text">
                    {insights.turningPoints}
                  </p>
                </div>
              )}

              {insights.pressureAnalysis && (
                <div className="rounded-xl border border-kb-border bg-kb-surface p-3">
                  <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-kb-cyan">
                    <Gauge className="h-3 w-3" aria-hidden="true" />
                    Pressure Analysis
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-kb-text">
                    {insights.pressureAnalysis}
                  </p>
                </div>
              )}
            </div>

            {insights.possibleOutcomes && (
              <div className="rounded-xl border border-kb-cyan/30 bg-kb-cyan/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-kb-cyan">
                    <Activity className="h-3 w-3" aria-hidden="true" />
                    Possible Outcomes
                  </p>
                  {insights.isEstimateOutcome && (
                    <Badge variant="info" className="px-1.5 py-0 text-[9px]">
                      AI / Statistical Estimate
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-kb-text">
                  {insights.possibleOutcomes}
                </p>
              </div>
            )}

            {insights.highlights.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-kb-border/70 bg-kb-surface/60 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-muted">
                  Verified Key Highlights
                </p>
                <ul className="space-y-1 text-xs text-kb-text">
                  {insights.highlights.map((h, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-kb-green" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {inningsSummary && inningsSummary.highlights.length > 0 && (
              <div className="space-y-1.5 rounded-xl border border-kb-green/35 bg-kb-green/5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-kb-green">
                    Innings {inningsSummary.inningsNumber} AI Completion Summary
                  </p>
                  <Badge variant="success" className="px-1.5 py-0 text-[9px]">
                    3 Grounded Highlights
                  </Badge>
                </div>
                <ul className="space-y-1 text-xs text-kb-text">
                  {inningsSummary.highlights.slice(0, 3).map((h, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-kb-cyan" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
