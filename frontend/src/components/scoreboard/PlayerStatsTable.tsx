'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { InningsCardSummary, MatchSummary } from '@/types';

interface PlayerStatsTableProps {
  match: MatchSummary;
  compact?: boolean;
}

export function PlayerStatsTable({ match, compact = false }: PlayerStatsTableProps) {
  const inningsCards: InningsCardSummary[] =
    match.inningsCards && match.inningsCards.length > 0
      ? match.inningsCards
      : [
          {
            inningsNumber: match.currentInnings || 1,
            battingTeam: match.battingTeam,
            bowlingTeam: match.bowlingTeam,
            runs: match.score.runs,
            wickets: match.score.wickets,
            overs: match.score.overs,
            runRate: match.score.runRate,
            target: match.score.target ?? null,
            battingCard: match.battingCard ?? [],
            bowlingCard: match.bowlingCard ?? [],
          },
        ];

  const latestNum = inningsCards[inningsCards.length - 1]?.inningsNumber ?? 1;
  const [openInnings, setOpenInnings] = useState<Record<number, boolean>>({
    [latestNum]: true,
  });

  const toggleInnings = (num: number) => {
    setOpenInnings((prev) => ({ ...prev, [num]: !prev[num] }));
  };

  const hasAnyStats = inningsCards.some(
    (ic) => ic.battingCard.length > 0 || ic.bowlingCard.length > 0,
  );

  if (!hasAnyStats) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Scorecard &amp; Player Statistics</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-xl border border-dashed border-kb-border p-6 text-center text-xs text-kb-muted">
            {match.status === 'UPCOMING'
              ? 'Full batting and bowling scorecards will appear after the match begins.'
              : 'Detailed individual player statistics are currently unavailable from the active upstream feed for this match. Aggregate innings totals and live run rates are displayed above.'}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {inningsCards.map((inn) => {
        const isOpen = compact ? inn.inningsNumber === latestNum : (openInnings[inn.inningsNumber] ?? inn.inningsNumber === latestNum);
        const playedBatters = inn.battingCard.filter((b) => !b.didNotBat);
        const yetToBat =
          inn.yetToBat && inn.yetToBat.length > 0
            ? inn.yetToBat
            : inn.battingCard
                .filter((b) => b.didNotBat)
                .map((b) => ({ name: b.name, isCaptain: b.isCaptain, isKeeper: b.isKeeper }));

        return (
          <Card key={inn.inningsNumber} className="overflow-hidden">
            <button
              type="button"
              onClick={() => !compact && toggleInnings(inn.inningsNumber)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-3 border-b border-kb-border bg-kb-surface px-4 py-3 text-left transition-colors hover:bg-kb-elevated/60"
            >
              <div className="flex items-center gap-2 min-w-0">
                {!compact &&
                  (isOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-kb-green" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-kb-muted" />
                  ))}
                <span className="truncate text-sm font-bold text-kb-text">
                  {inn.battingTeam} — Innings {inn.inningsNumber}
                </span>
                <Badge variant="muted">CRR {inn.runRate.toFixed(2)}</Badge>
              </div>
              <span className="font-score text-lg font-extrabold text-kb-green tabular-nums shrink-0">
                {inn.runs}/{inn.wickets}{' '}
                <span className="text-xs font-medium text-kb-muted">({inn.overs} ov)</span>
              </span>
            </button>

            {isOpen && (
              <CardContent className="space-y-5 p-3.5 sm:p-5">
                {/* Batting Table */}
                <div className="overflow-x-auto kb-scroll-thin">
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-kb-border text-[11px] uppercase tracking-wider text-kb-muted">
                        <th className="sticky left-0 z-10 bg-kb-card py-2 pr-3">Batter</th>
                        <th className="py-2 px-2">Dismissal</th>
                        <th className="py-2 px-2 text-right">R</th>
                        <th className="py-2 px-2 text-right">B</th>
                        <th className="py-2 px-2 text-right">4s</th>
                        <th className="py-2 px-2 text-right">6s</th>
                        <th className="py-2 pl-2 text-right">SR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-kb-border/60 tabular-nums">
                      {playedBatters.map((b) => {
                        const isStriker = match.striker?.name === b.name && !b.isOut;
                        const isNonStriker = match.nonStriker?.name === b.name && !b.isOut;
                        const isAtCrease = (isStriker || isNonStriker) && inn.inningsNumber === match.currentInnings;
                        return (
                          <tr
                            key={b.id || b.name}
                            className={cn(isAtCrease && 'bg-kb-green/10')}
                          >
                            <td className="sticky left-0 z-10 bg-kb-card py-2 pr-3 font-semibold text-kb-text whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                {b.name}
                                {isStriker && (
                                  <span className="text-kb-green font-bold" title="Striker">
                                    *
                                  </span>
                                )}
                                {b.isCaptain && (
                                  <span className="rounded bg-kb-elevated px-1 text-[9px] text-kb-cyan">
                                    C
                                  </span>
                                )}
                                {b.isKeeper && (
                                  <span className="rounded bg-kb-elevated px-1 text-[9px] text-kb-muted">
                                    WK
                                  </span>
                                )}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-[11px] text-kb-muted max-w-[190px] truncate">
                              {b.isOut ? b.dismissalText || 'out' : 'not out'}
                            </td>
                            <td className="py-2 px-2 text-right font-score text-sm font-bold text-kb-text">
                              {b.runs}
                            </td>
                            <td className="py-2 px-2 text-right text-kb-muted">{b.balls}</td>
                            <td className="py-2 px-2 text-right text-kb-cyan">{b.fours}</td>
                            <td className="py-2 px-2 text-right text-kb-green">{b.sixes}</td>
                            <td className="py-2 pl-2 text-right text-kb-muted">
                              {b.strikeRate.toFixed(1)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Extras, Total & Yet to bat */}
                <div className="space-y-2 rounded-xl border border-kb-border bg-kb-surface p-3 text-xs">
                  {inn.extrasDetail && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-kb-muted">Extras</span>
                      <span className="font-medium text-kb-text tabular-nums">
                        {inn.extrasDetail.total}{' '}
                        <span className="text-[11px] text-kb-muted">
                          (b {inn.extrasDetail.byes}, lb {inn.extrasDetail.legByes}, w{' '}
                          {inn.extrasDetail.wides}, nb {inn.extrasDetail.noBalls}, p{' '}
                          {inn.extrasDetail.penalty})
                        </span>
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-kb-border/60 pt-2">
                    <span className="font-semibold text-kb-text">Total Score</span>
                    <span className="font-score text-base font-bold text-kb-text tabular-nums">
                      {inn.runs}/{inn.wickets} ({inn.overs} ov, RR {inn.runRate.toFixed(2)})
                    </span>
                  </div>

                  {yetToBat.length > 0 && (
                    <div className="border-t border-kb-border/60 pt-2 text-[11px]">
                      <span className="font-semibold text-kb-muted">Yet to bat: </span>
                      <span className="text-kb-text">
                        {yetToBat
                          .map(
                            (p) =>
                              `${p.name}${p.isCaptain ? ' (c)' : ''}${p.isKeeper ? ' (wk)' : ''}`,
                          )
                          .join(', ')}
                      </span>
                    </div>
                  )}
                </div>

                {/* Fall of Wickets */}
                {!compact && inn.fallOfWickets && inn.fallOfWickets.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-kb-muted">
                      Fall of Wickets
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {inn.fallOfWickets.map((fow) => (
                        <span
                          key={`${fow.wicket}-${fow.name}`}
                          className="rounded-lg border border-kb-border bg-kb-surface px-2.5 py-1 text-[11px] text-kb-text tabular-nums"
                        >
                          <strong className="text-kb-live">
                            {fow.wicket}-{fow.score}
                          </strong>{' '}
                          ({fow.name}, {fow.over} ov)
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Bowling Table */}
                {inn.bowlingCard.length > 0 && (
                  <div className="overflow-x-auto kb-scroll-thin">
                    <table className="w-full min-w-[460px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-kb-border text-[11px] uppercase tracking-wider text-kb-muted">
                          <th className="sticky left-0 z-10 bg-kb-card py-2 pr-3">Bowler ({inn.bowlingTeam})</th>
                          <th className="py-2 px-2 text-right">O</th>
                          <th className="py-2 px-2 text-right">M</th>
                          <th className="py-2 px-2 text-right">R</th>
                          <th className="py-2 px-2 text-right">W</th>
                          <th className="py-2 pl-2 text-right">Econ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-kb-border/60 tabular-nums">
                        {inn.bowlingCard.map((bw) => {
                          const isCurrent =
                            match.currentBowler?.name === bw.name &&
                            inn.inningsNumber === match.currentInnings;
                          return (
                            <tr
                              key={bw.id || bw.name}
                              className={cn(isCurrent && 'bg-kb-cyan/10')}
                            >
                              <td className="sticky left-0 z-10 bg-kb-card py-2 pr-3 font-semibold text-kb-text whitespace-nowrap">
                                {bw.name}
                                {isCurrent && (
                                  <span className="ml-1 text-kb-cyan font-bold">*</span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-right text-kb-text">{bw.overs}</td>
                              <td className="py-2 px-2 text-right text-kb-muted">
                                {bw.maidens ?? 0}
                              </td>
                              <td className="py-2 px-2 text-right text-kb-text">
                                {bw.runsConceded}
                              </td>
                              <td className="py-2 px-2 text-right font-score text-sm font-bold text-kb-green">
                                {bw.wickets}
                              </td>
                              <td className="py-2 pl-2 text-right text-kb-muted">
                                {bw.economy.toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Partnerships */}
                {!compact && inn.partnerships && inn.partnerships.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-kb-muted">
                      Verified Partnerships
                    </h3>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>*]:min-w-0">
                      {inn.partnerships.map((p, idx) => (
                        <div
                          key={`${p.batter1Name}-${p.batter2Name}-${idx}`}
                          className="rounded-lg border border-kb-border bg-kb-surface px-3 py-2 text-xs tabular-nums"
                        >
                          <div className="flex items-center justify-between gap-2 font-semibold text-kb-text">
                            <span className="truncate">
                              {p.batter1Name} &amp; {p.batter2Name}
                            </span>
                            <span className="text-kb-green shrink-0">
                              {p.runs} ({p.balls})
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-kb-muted">
                            {p.batter1Name} {p.batter1Runs}({p.batter1Balls}) • {p.batter2Name}{' '}
                            {p.batter2Runs}({p.batter2Balls})
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 text-[10px] text-kb-muted pt-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-kb-green shrink-0" />
                  <span>Verified strictly from database-persisted provider or simulator records.</span>
                </div>
              </CardContent>
            )}
          </Card>
        );
      })}
    </div>
  );
}
