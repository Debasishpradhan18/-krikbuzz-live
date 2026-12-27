'use client';

import React, { useMemo } from 'react';
import { getBallPillLabel } from '@/components/scoreboard/LiveScoreboard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { BallEvent, MatchSummary } from '@/types';

export function OverByOverPanel({
  match,
  balls,
}: {
  match: MatchSummary;
  balls: BallEvent[];
}) {
  const overGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        innings: number;
        overNumber: number;
        runs: number;
        wickets: number;
        items: BallEvent[];
      }
    >();

    const sorted = [...balls]
      .filter((b) => !(b as unknown as { externalBallKey?: string }).externalBallKey?.includes(':snap:'))
      .sort((a, b) => a.seq - b.seq);

    for (const b of sorted) {
      const key = `${b.innings}:${b.over}`;
      const cur = map.get(key) ?? {
        innings: b.innings,
        overNumber: b.over + 1,
        runs: 0,
        wickets: 0,
        items: [],
      };
      cur.runs += b.runs + b.extras;
      if (b.isWicket) cur.wickets += 1;
      cur.items.push(b);
      map.set(key, cur);
    }

    return Array.from(map.values()).reverse();
  }, [balls]);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>Over-by-Over Summary</CardTitle>
        <Badge variant="muted">{overGroups.length} tracked overs</Badge>
      </CardHeader>
      <CardContent>
        {overGroups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-kb-border p-6 text-center text-xs text-kb-muted">
            {match.recentOversText
              ? `Provider recent overs ribbon: ${match.recentOversText}`
              : 'No individual over deliveries recorded yet for this match.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {overGroups.map((og) => {
              const lastBall = og.items[og.items.length - 1];
              return (
                <div
                  key={`${og.innings}-${og.overNumber}`}
                  className="flex flex-col gap-2.5 rounded-xl border border-kb-border bg-kb-surface p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="rounded-lg border border-kb-border bg-kb-card px-2.5 py-1.5 text-center shrink-0">
                      <p className="text-[10px] uppercase text-kb-muted">Inn {og.innings}</p>
                      <p className="font-score text-base font-extrabold text-kb-text">
                        Ov {og.overNumber}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {og.items.map((b) => {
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
                  </div>

                  <div className="flex items-center justify-between gap-4 border-t border-kb-border/60 pt-2 sm:border-t-0 sm:pt-0 shrink-0 text-xs tabular-nums">
                    <span className="text-kb-muted">{lastBall?.bowler}</span>
                    <span className="font-score text-base font-bold text-kb-green">
                      {og.runs} runs{og.wickets > 0 ? ` • ${og.wickets} wkt` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
