'use client';

import React, { useMemo, useState } from 'react';
import { Cpu, Sparkles } from 'lucide-react';
import { getBallPillLabel } from '@/components/scoreboard/LiveScoreboard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { BallEvent } from '@/types';

interface BallFeedProps {
  balls: BallEvent[];
  isLiveApi?: boolean;
  matchStatus?: string;
}

type CommentaryFilter = 'all' | 'boundaries' | 'wickets';

export function BallFeed({
  balls,
  isLiveApi = false,
  matchStatus = 'LIVE',
}: BallFeedProps) {
  const [filter, setFilter] = useState<CommentaryFilter>('all');
  const [autoScroll, setAutoScroll] = useState(true);

  // Deduplicate by seq and exclude any legacy synthetic snapshot markers
  const cleaned = useMemo(() => {
    const bySeq = new Map<number, BallEvent>();
    for (const b of balls) {
      if ((b as unknown as { externalBallKey?: string }).externalBallKey?.includes(':snap:')) {
        continue;
      }
      bySeq.set(b.seq, b);
    }
    const sorted = Array.from(bySeq.values()).sort((a, b) =>
      autoScroll ? b.seq - a.seq : a.seq - b.seq,
    );
    return sorted.filter((b) => {
      if (filter === 'boundaries') return b.runs === 4 || b.runs === 6;
      if (filter === 'wickets') return b.isWicket;
      return true;
    });
  }, [balls, filter, autoScroll]);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <CardTitle>Ball-by-Ball Commentary</CardTitle>
          <Badge variant="muted" className="tabular-nums">
            {cleaned.length} deliveries
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'boundaries', label: '4s & 6s' },
              { id: 'wickets', label: 'Wickets' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                'rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
                filter === f.id
                  ? 'border-kb-green/50 bg-kb-green/15 text-kb-green'
                  : 'border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text',
              )}
            >
              {f.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setAutoScroll((p) => !p)}
            aria-pressed={autoScroll}
            className={cn(
              'rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors',
              autoScroll
                ? 'border-kb-cyan/50 bg-kb-cyan/15 text-kb-cyan'
                : 'border-kb-border bg-kb-surface text-kb-muted',
            )}
          >
            {autoScroll ? 'Latest First' : 'Chronological'}
          </button>
        </div>
      </CardHeader>

      <CardContent>
        {cleaned.length === 0 ? (
          <div className="rounded-xl border border-dashed border-kb-border p-6 text-center text-xs text-kb-muted">
            {filter !== 'all'
              ? `No ${filter === 'wickets' ? 'wickets' : 'boundaries'} matching this filter yet.`
              : isLiveApi
                ? matchStatus === 'UPCOMING'
                  ? 'Match has not started yet. Ball-by-ball updates begin at first ball.'
                  : 'Verified ball-by-ball commentary events have not been emitted by the active upstream provider for this match yet. Verified aggregate scores and scorecards are kept up to date above.'
                : 'Waiting for the next delivery from the live simulator...'}
          </div>
        ) : (
          <ul
            aria-live="polite"
            className="max-h-[520px] space-y-2.5 overflow-y-auto kb-scroll-thin pr-1"
          >
            {cleaned.map((ball, idx) => {
              const pill = getBallPillLabel(ball);
              const prev = idx > 0 ? cleaned[idx - 1] : null;
              const isOverBoundary =
                filter === 'all' &&
                prev &&
                (prev.over !== ball.over || prev.innings !== ball.innings);

              return (
                <React.Fragment key={ball.seq}>
                  {isOverBoundary && (
                    <li
                      aria-hidden="true"
                      className="flex items-center gap-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-kb-muted"
                    >
                      <span className="h-px flex-1 bg-kb-border" />
                      <span>
                        Innings {ball.innings} • Over {ball.over + 1}
                      </span>
                      <span className="h-px flex-1 bg-kb-border" />
                    </li>
                  )}
                  <li className="rounded-xl border border-kb-border/80 bg-kb-surface p-3">
                    <div className="flex items-start gap-3">
                      <span
                        className={cn(
                          'mt-0.5 inline-flex h-7 min-w-[2.1rem] shrink-0 items-center justify-center rounded-full border px-2 text-xs tabular-nums',
                          pill.className,
                        )}
                      >
                        {pill.text}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-kb-text">
                            <span className="tabular-nums text-kb-cyan">
                              {ball.over}.{ball.ball}
                            </span>{' '}
                            · {ball.bowler} to {ball.batter}
                          </p>
                          <div className="flex items-center gap-1.5">
                            {ball.commentary && (
                              <Badge
                                variant={ball.commentary.source === 'ai' ? 'success' : 'muted'}
                                className="px-2 py-0 text-[10px]"
                              >
                                {ball.commentary.source === 'ai' ? (
                                  <>
                                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                                    AI
                                  </>
                                ) : isLiveApi ? (
                                  <>
                                    <Cpu className="h-2.5 w-2.5" aria-hidden="true" />
                                    Provider Feed
                                  </>
                                ) : (
                                  <>
                                    <Cpu className="h-2.5 w-2.5" aria-hidden="true" />
                                    Fallback
                                  </>
                                )}
                              </Badge>
                            )}
                            <span className="text-[11px] tabular-nums text-kb-muted">
                              #{ball.seq}
                            </span>
                          </div>
                        </div>

                        <p className="mt-1 text-xs leading-relaxed text-kb-text sm:text-sm">
                          {ball.commentary?.text ??
                            (ball.isWicket
                              ? `Wicket! ${ball.batter} dismissed by ${ball.bowler}.`
                              : `${ball.batter} vs ${ball.bowler}: ${ball.runs + ball.extras} run(s).`)}
                        </p>
                      </div>
                    </div>
                  </li>
                </React.Fragment>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
