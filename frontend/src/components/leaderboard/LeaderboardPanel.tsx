'use client';

import React, { useEffect, useState } from 'react';
import { Award, Medal } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { api } from '@/services/api';
import { LeaderboardEntry } from '@/types';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
}

export function renderMedalRank(rank: number) {
  if (rank === 1) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-yellow-400/50 bg-yellow-400/15 px-1.5 py-0.5 text-[10px] font-bold text-yellow-400">
        <Medal className="h-3 w-3" aria-hidden="true" />
        1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-slate-300/50 bg-slate-300/15 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
        <Medal className="h-3 w-3" aria-hidden="true" />
        2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-orange-400/50 bg-orange-400/15 px-1.5 py-0.5 text-[10px] font-bold text-orange-400">
        <Medal className="h-3 w-3" aria-hidden="true" />
        3
      </span>
    );
  }
  return <span className="font-semibold text-kb-cyan">{rank}</span>;
}

export function LeaderboardPanel({ entries }: LeaderboardPanelProps) {
  const { user } = useAuth();
  const [scope, setScope] = useState<'match' | 'real' | 'demo'>('match');
  const [realEntries, setRealEntries] = useState<LeaderboardEntry[]>([]);
  const [demoEntries, setDemoEntries] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    if (scope !== 'match') {
      api
        .getGlobalLeaderboard(15, scope)
        .then((res) => {
          setRealEntries(res.realLeaderboard);
          setDemoEntries(res.demoLeaderboard);
        })
        .catch(() => undefined);
    }
  }, [scope, entries]);

  const rows =
    scope === 'match' ? entries : scope === 'real' ? realEntries : demoEntries;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Award className="h-4 w-4 text-kb-cyan" aria-hidden="true" />
          Leaderboard
        </CardTitle>

        <div className="inline-flex rounded-lg border border-kb-border bg-kb-surface p-0.5 text-[10px]">
          {(
            [
              { id: 'match', label: 'Match' },
              { id: 'real', label: 'Real' },
              { id: 'demo', label: 'Demo' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setScope(t.id)}
              className={cn(
                'rounded px-2 py-0.5 font-medium transition-colors',
                scope === t.id
                  ? 'bg-kb-elevated text-kb-green'
                  : 'text-kb-muted hover:text-kb-text',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent>
        {rows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-kb-border p-4 text-center text-xs text-kb-muted">
            No settled predictions in this ranking scope yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-kb-border text-[10px] uppercase text-kb-muted">
                  <th className="py-1.5 pr-2 font-medium">#</th>
                  <th className="px-2 py-1.5 font-medium">Fan</th>
                  <th className="px-2 py-1.5 text-right font-medium">Pts</th>
                  <th className="px-2 py-1.5 text-right font-medium">Hit/Tot</th>
                  <th className="py-1.5 pl-2 text-right font-medium">Acc</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-kb-border/60 tabular-nums">
                {rows.slice(0, 10).map((entry) => {
                  const isMe = user?.id === entry.userId;
                  return (
                    <tr
                      key={entry.userId}
                      className={cn(
                        isMe && 'bg-kb-green/10',
                        entry.rank === 1 && !isMe && 'bg-yellow-400/5',
                      )}
                    >
                      <td className="py-2 pr-2">{renderMedalRank(entry.rank)}</td>
                      <td className="px-2 py-2 font-medium text-kb-text truncate max-w-[110px]">
                        {entry.name}
                        {isMe ? ' (You)' : ''}
                      </td>
                      <td className="px-2 py-2 text-right font-score text-sm font-bold text-kb-green">
                        {entry.totalPoints}
                      </td>
                      <td className="px-2 py-2 text-right text-kb-muted">
                        {entry.correctPredictions}/{entry.totalPredictions}
                      </td>
                      <td className="py-2 pl-2 text-right text-kb-text">
                        {entry.accuracy.toFixed(0)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
