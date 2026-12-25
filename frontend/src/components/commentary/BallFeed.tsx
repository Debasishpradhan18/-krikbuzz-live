'use client';

import { Sparkles, Cpu } from 'lucide-react';
import { BallEvent } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getBallPillLabel } from '@/components/scoreboard/LiveScoreboard';

interface BallFeedProps {
  balls: BallEvent[];
}

export function BallFeed({ balls }: BallFeedProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle>Ball-by-Ball Commentary</CardTitle>
        <Badge variant="muted" className="tabular-nums">
          {ordered.length} deliveries
        </Badge>
      </CardHeader>
      <CardContent>
        {ordered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-[#94A3B8]">
            Waiting for the next delivery from the live simulator...
          </div>
        ) : (
          <ul
            aria-live="polite"
            className="max-h-[480px] space-y-3 overflow-y-auto pr-1"
          >
            {ordered.map((ball) => {
              const pill = getBallPillLabel(ball);
              return (
                <li
                  key={ball.seq}
                  className="rounded-xl border border-slate-800 bg-[#111827] p-3.5"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 inline-flex h-7 min-w-[2.1rem] shrink-0 items-center justify-center rounded-full border px-2 text-xs tabular-nums ${pill.className}`}
                    >
                      {pill.text}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#F8FAFC]">
                          <span className="tabular-nums text-[#38BDF8]">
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
                              ) : (
                                <>
                                  <Cpu className="h-2.5 w-2.5" aria-hidden="true" />
                                  Fallback
                                </>
                              )}
                            </Badge>
                          )}
                          <span className="text-[11px] tabular-nums text-[#94A3B8]">
                            #{ball.seq}
                          </span>
                        </div>
                      </div>

                      <p className="mt-1.5 text-sm leading-relaxed text-[#E2E8F0]">
                        {ball.commentary?.text ??
                          (ball.isWicket
                            ? `Wicket! ${ball.batter} dismissed by ${ball.bowler}.`
                            : `${ball.batter} vs ${ball.bowler}: ${ball.runs + ball.extras} run(s).`)}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
