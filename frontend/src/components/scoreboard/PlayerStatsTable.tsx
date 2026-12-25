'use client';

import { BatterSummary, BowlerSummary } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface PlayerStatsTableProps {
  battingTeam: string;
  bowlingTeam: string;
  battingCard?: BatterSummary[];
  bowlingCard?: BowlerSummary[];
}

export function PlayerStatsTable({
  battingTeam,
  bowlingTeam,
  battingCard = [],
  bowlingCard = [],
}: PlayerStatsTableProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Player Statistics</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#22C55E]">
            {battingTeam} Batting
          </h3>
          {battingCard.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">No batting figures recorded in this innings yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[#94A3B8]">
                    <th className="py-2 pr-3 font-medium">Batter</th>
                    <th className="px-2 py-2 text-right font-medium">R</th>
                    <th className="px-2 py-2 text-right font-medium">B</th>
                    <th className="px-2 py-2 text-right font-medium">4s</th>
                    <th className="px-2 py-2 text-right font-medium">6s</th>
                    <th className="py-2 pl-2 text-right font-medium">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {battingCard.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 pr-3">
                        <span className="font-medium text-[#F8FAFC]">{b.name}</span>
                      </td>
                      <td className="px-2 py-2 text-right font-semibold text-[#F8FAFC]">{b.runs}</td>
                      <td className="px-2 py-2 text-right text-[#94A3B8]">{b.balls}</td>
                      <td className="px-2 py-2 text-right text-[#94A3B8]">{b.fours}</td>
                      <td className="px-2 py-2 text-right text-[#94A3B8]">{b.sixes}</td>
                      <td className="py-2 pl-2 text-right text-[#38BDF8]">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
            {bowlingTeam} Bowling
          </h3>
          {bowlingCard.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">No bowling figures recorded in this innings yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[#94A3B8]">
                    <th className="py-2 pr-3 font-medium">Bowler</th>
                    <th className="px-2 py-2 text-right font-medium">O</th>
                    <th className="px-2 py-2 text-right font-medium">R</th>
                    <th className="px-2 py-2 text-right font-medium">W</th>
                    <th className="py-2 pl-2 text-right font-medium">Econ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 tabular-nums">
                  {bowlingCard.map((bw) => (
                    <tr key={bw.id}>
                      <td className="py-2 pr-3 font-medium text-[#F8FAFC]">{bw.name}</td>
                      <td className="px-2 py-2 text-right text-[#94A3B8]">{bw.overs}</td>
                      <td className="px-2 py-2 text-right text-[#94A3B8]">{bw.runsConceded}</td>
                      <td className="px-2 py-2 text-right font-semibold text-[#F8FAFC]">
                        {bw.wickets}
                      </td>
                      <td className="py-2 pl-2 text-right text-[#38BDF8]">
                        {bw.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
