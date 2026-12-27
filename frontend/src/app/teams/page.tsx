'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Users, ArrowRight } from 'lucide-react';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { Navbar } from '@/components/Navbar';
import { TeamBadge } from '@/components/TeamBadge';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { api } from '@/services/api';
import { MatchSummary } from '@/types';

interface TeamDirectoryEntry {
  name: string;
  logo: string | null;
  matches: MatchSummary[];
  liveCount: number;
}

export default function TeamsPage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getMatches()
      .then((res) => setMatches(res.matches.filter((m) => m.source !== 'DEMO' && !m.isSimulated)))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const teams = useMemo(() => {
    const map = new Map<string, TeamDirectoryEntry>();
    for (const m of matches) {
      const pairs: Array<[string, string | null | undefined]> = [
        [m.teamA, m.teamALogo],
        [m.teamB, m.teamBLogo],
      ];
      for (const [name, logo] of pairs) {
        const key = name.trim().toLowerCase();
        const cur = map.get(key) ?? {
          name,
          logo: logo ?? null,
          matches: [],
          liveCount: 0,
        };
        if (!cur.logo && logo) cur.logo = logo;
        cur.matches.push(m);
        if (m.status === 'LIVE') cur.liveCount += 1;
        map.set(key, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.liveCount - a.liveCount || a.name.localeCompare(b.name));
  }, [matches]);

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <LiveMatchCarousel />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-5 sm:px-5">
        <div className="rounded-xl border border-kb-border bg-kb-surface px-4 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-kb-cyan" />
            <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
              TEAMS & ACTIVE FIXTURES
            </h1>
          </div>
          <p className="mt-1 text-xs text-kb-muted sm:text-sm">
            Teams participating in synced international, domestic, and franchise fixtures.
          </p>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-xl border border-kb-border bg-kb-card" />
            ))}
          </div>
        ) : teams.length === 0 ? (
          <Card className="p-8 text-center text-xs text-kb-muted">
            No real team fixtures synced yet. Visit the Demo Sandbox or refresh matches on Home.
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
            {teams.map((t) => (
              <Card key={t.name} className="w-full min-w-0 overflow-hidden p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TeamBadge name={t.name} logoUrl={t.logo} size="md" />
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-kb-text truncate">{t.name}</h2>
                      <p className="text-[11px] text-kb-muted">
                        {t.matches.length} tracked {t.matches.length === 1 ? 'fixture' : 'fixtures'}
                      </p>
                    </div>
                  </div>
                  {t.liveCount > 0 && <Badge variant="live">{t.liveCount} Live</Badge>}
                </div>

                <div className="space-y-1.5 border-t border-kb-border/70 pt-2.5">
                  {t.matches.slice(0, 3).map((m) => (
                    <Link
                      key={m.id}
                      href={`/matches/${encodeURIComponent(m.id)}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-kb-surface px-2.5 py-2 text-xs hover:bg-kb-elevated"
                    >
                      <span className="truncate font-medium text-kb-text">
                        vs {m.teamA.toLowerCase() === t.name.toLowerCase() ? m.teamB : m.teamA}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 text-[11px] text-kb-green">
                        {m.status} <ArrowRight className="h-3 w-3" />
                      </span>
                    </Link>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
