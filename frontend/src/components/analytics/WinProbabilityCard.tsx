'use client';

import React from 'react';
import { Gauge, Info } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getTeamMeta } from '@/lib/cricketUi';
import { MatchSummary } from '@/types';

export function WinProbabilityCard({ match }: { match: MatchSummary }) {
  const isActivePlay = match.status === 'LIVE' || match.status === 'DELAYED';
  const est = match.analytics?.winProbabilityEstimate;
  const prov = match.winProbability;

  const isAvailable = isActivePlay && Boolean(est?.available || prov);
  const team1Name = est?.team1Name || prov?.team1Name || match.teamA;
  const team2Name = est?.team2Name || prov?.team2Name || match.teamB;
  const team1Pct = est?.available ? Number(est.team1Percent ?? 50) : Number(prov?.team1Percent ?? 50);
  const team2Pct = est?.available ? Number(est.team2Percent ?? 50) : Number(prov?.team2Percent ?? 50);
  const drawPct = est?.available ? Number(est.drawPercent ?? 0) : Number(prov?.drawPercent ?? 0);

  const meta1 = getTeamMeta(team1Name);
  const meta2 = getTeamMeta(team2Name);

  return (
    <Card>
      <CardHeader className="pb-2.5 flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Gauge className="h-4 w-4 text-kb-cyan" aria-hidden="true" />
          Win Probability
        </CardTitle>
        <Badge variant={isAvailable ? (est?.source === 'statistical_model' ? 'info' : 'success') : 'muted'}>
          {!isAvailable
            ? 'Unavailable'
            : est?.source === 'statistical_model'
              ? 'Statistical Estimate'
              : 'Live Telemetry'}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-3">
        {!isAvailable ? (
          <div className="rounded-lg border border-dashed border-kb-border bg-kb-surface p-3 text-xs text-kb-muted">
            {match.status === 'COMPLETED' || match.status === 'ABANDONED'
              ? match.resultText
                ? `Match concluded: ${match.resultText}`
                : 'Match has concluded.'
              : est?.reason ||
                'Win probability estimate opens after at least 2 overs of verified live data.'}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
              <div className="min-w-0">
                <span className="block truncate text-kb-text">{team1Name}</span>
                <span className="font-score text-lg font-extrabold" style={{ color: meta1.accentColor }}>
                  {team1Pct}%
                </span>
              </div>
              {drawPct > 0 && (
                <div className="text-center">
                  <span className="block text-[10px] text-kb-muted">Draw</span>
                  <span className="font-score text-sm font-bold text-kb-muted">{drawPct}%</span>
                </div>
              )}
              <div className="text-right min-w-0">
                <span className="block truncate text-kb-text">{team2Name}</span>
                <span className="font-score text-lg font-extrabold" style={{ color: meta2.accentColor }}>
                  {team2Pct}%
                </span>
              </div>
            </div>

            <div
              role="progressbar"
              aria-label={`Win probability: ${team1Name} ${team1Pct}%, ${team2Name} ${team2Pct}%`}
              aria-valuenow={team1Pct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-kb-surface"
            >
              <div
                style={{ width: `${team1Pct}%`, backgroundColor: meta1.accentColor }}
                className="transition-all duration-300"
              />
              {drawPct > 0 && (
                <div style={{ width: `${drawPct}%` }} className="bg-kb-muted/50" />
              )}
              <div
                style={{ width: `${team2Pct}%`, backgroundColor: meta2.accentColor }}
                className="transition-all duration-300"
              />
            </div>

            <p className="flex items-start gap-1.5 text-[10px] leading-snug text-kb-muted">
              <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {est?.methodology ||
                  'Logistic estimate computed from live run-rate differential & wickets in hand.'}
              </span>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
