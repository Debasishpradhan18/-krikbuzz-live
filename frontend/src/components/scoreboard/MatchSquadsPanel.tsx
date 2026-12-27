'use client';

import React from 'react';
import { Shield, Users } from 'lucide-react';
import { TeamBadge } from '@/components/TeamBadge';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MatchSummary, SquadPlayerSummary } from '@/types';

export function MatchSquadsPanel({ match }: { match: MatchSummary }) {
  const xi = match.playingXi;
  const fallbackTeamA: SquadPlayerSummary[] =
    match.inningsCards
      ?.find((i) => i.battingTeam.toLowerCase() === match.teamA.toLowerCase())
      ?.battingCard.map((b) => ({
        name: b.name,
        isCaptain: b.isCaptain,
        isKeeper: b.isKeeper,
      })) ?? [];

  const fallbackTeamB: SquadPlayerSummary[] =
    match.inningsCards
      ?.find((i) => i.battingTeam.toLowerCase() === match.teamB.toLowerCase())
      ?.battingCard.map((b) => ({
        name: b.name,
        isCaptain: b.isCaptain,
        isKeeper: b.isKeeper,
      })) ?? [];

  const squadA = xi?.teamA && xi.teamA.length > 0 ? xi.teamA : fallbackTeamA;
  const squadB = xi?.teamB && xi.teamB.length > 0 ? xi.teamB : fallbackTeamB;

  if (squadA.length === 0 && squadB.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-4 w-4 text-kb-cyan" />
            Playing XI &amp; Squads
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-xl border border-dashed border-kb-border p-6 text-center text-xs text-kb-muted">
            Official Playing XI lineups have not yet been published for this match.
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 [&>*]:min-w-0">
      {[
        { team: match.teamA, logo: match.teamALogo, list: squadA },
        { team: match.teamB, logo: match.teamBLogo, list: squadB },
      ].map((side) => (
        <Card key={side.team}>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamBadge name={side.team} logoUrl={side.logo} size="sm" />
              <CardTitle className="truncate">{side.team}</CardTitle>
            </div>
            <Badge variant="muted">{side.list.length} Players</Badge>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {side.list.length === 0 ? (
              <p className="text-xs text-kb-muted py-4 text-center">Lineup pending</p>
            ) : (
              side.list.map((p, idx) => (
                <div
                  key={`${p.name}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-kb-border/60 bg-kb-surface px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-5 text-[11px] font-bold text-kb-muted tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="font-semibold text-kb-text truncate">
                      {p.name}
                    </span>
                    {p.isCaptain && (
                      <Badge variant="info" className="px-1.5 py-0 text-[10px]">
                        C
                      </Badge>
                    )}
                    {p.isKeeper && (
                      <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                        WK
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-kb-muted shrink-0">
                    {p.role || 'Squad Member'}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ))}
      <div className="md:col-span-2 flex items-center gap-1.5 text-[11px] text-kb-muted">
        <Shield className="h-3.5 w-3.5 text-kb-green shrink-0" />
        <span>Squad rosters are populated exclusively from verified lineups and stored innings data.</span>
      </div>
    </div>
  );
}
