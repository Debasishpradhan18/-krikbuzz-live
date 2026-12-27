'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Layers, ArrowRight } from 'lucide-react';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { MatchCard } from '@/components/MatchCard';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { classifyMatchCategory } from '@/lib/cricketUi';
import { api } from '@/services/api';
import { MatchSummary } from '@/types';

export default function SeriesPage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getMatches()
      .then((res) => setMatches(res.matches.filter((m) => m.source !== 'DEMO' && !m.isSimulated)))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const seriesGroups = useMemo(() => {
    const map = new Map<string, MatchSummary[]>();
    for (const m of matches) {
      const key = m.seriesName?.trim() || 'International & Bilateral Coverage';
      const arr = map.get(key) ?? [];
      arr.push(m);
      map.set(key, arr);
    }
    return Array.from(map.entries()).map(([title, list]) => ({
      title,
      matches: list,
      liveCount: list.filter((m) => m.status === 'LIVE').length,
      category: classifyMatchCategory(list[0]),
    }));
  }, [matches]);

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <LiveMatchCarousel />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-5 sm:px-5">
        <div className="rounded-xl border border-kb-border bg-kb-surface px-4 py-4">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-kb-green" />
            <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
              ACTIVE CRICKET SERIES & TOURNAMENTS
            </h1>
          </div>
          <p className="mt-1 text-xs text-kb-muted sm:text-sm">
            Real competitions currently tracked by Krikbuzz Live grouped by series, format, and status.
          </p>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 [&>*]:min-w-0">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-44 animate-pulse rounded-xl border border-kb-border bg-kb-card" />
            ))}
          </div>
        ) : seriesGroups.length === 0 ? (
          <Card className="p-8 text-center text-xs text-kb-muted">
            No active real cricket series have been synced yet.
          </Card>
        ) : (
          <div className="space-y-6">
            {seriesGroups.map((group) => (
              <section key={group.title} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-kb-border pb-2">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-kb-text">{group.title}</h2>
                    <Badge variant="muted">{group.category}</Badge>
                    {group.liveCount > 0 && (
                      <Badge variant="live">{group.liveCount} Live</Badge>
                    )}
                  </div>
                  <Link
                    href={`/matches/${encodeURIComponent(group.matches[0].id)}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-kb-green hover:underline"
                  >
                    Open Featured Match <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                  {group.matches.map((m) => (
                    <MatchCard key={m.id} match={m} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
