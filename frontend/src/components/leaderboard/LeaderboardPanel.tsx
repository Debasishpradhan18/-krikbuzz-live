'use client';

import { Award } from 'lucide-react';
import { useAuth } from '@/providers/AuthProvider';
import { LeaderboardEntry } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface LeaderboardPanelProps {
  entries: LeaderboardEntry[];
}

export function LeaderboardPanel({ entries }: LeaderboardPanelProps) {
  const { user } = useAuth();

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2">
          <Award className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
          Prediction Leaderboard
        </CardTitle>
        <span className="text-xs text-[#94A3B8]">Top Fans</span>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-xs text-[#94A3B8]">
            No settled predictions yet. Submit an over prediction to claim #1!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[#94A3B8]">
                  <th className="py-2 pr-2 font-medium">#</th>
                  <th className="px-2 py-2 font-medium">Fan</th>
                  <th className="px-2 py-2 text-right font-medium">Pts</th>
                  <th className="px-2 py-2 text-right font-medium">Hit/Tot</th>
                  <th className="py-2 pl-2 text-right font-medium">Acc</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 tabular-nums">
                {entries.slice(0, 10).map((entry) => {
                  const isMe = user?.id === entry.userId;
                  return (
                    <tr
                      key={entry.userId}
                      className={isMe ? 'bg-emerald-500/10' : undefined}
                    >
                      <td className="py-2 pr-2 font-semibold text-[#38BDF8]">{entry.rank}</td>
                      <td className="px-2 py-2 font-medium text-[#F8FAFC]">
                        {entry.name}
                        {isMe ? ' (You)' : ''}
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-[#22C55E]">
                        {entry.totalPoints}
                      </td>
                      <td className="px-2 py-2 text-right text-[#94A3B8]">
                        {entry.correctPredictions}/{entry.totalPredictions}
                      </td>
                      <td className="py-2 pl-2 text-right text-[#F8FAFC]">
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
