'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles, ArrowRight } from 'lucide-react';
import { AskMatchPanel } from '@/components/ai/AskMatchPanel';
import { MatchInsightsPanel } from '@/components/ai/MatchInsightsPanel';
import { LiveMatchCarousel } from '@/components/LiveMatchCarousel';
import { Navbar } from '@/components/Navbar';
import { Button } from '@/components/ui/button';
import { api } from '@/services/api';
import { MatchSummary } from '@/types';

export default function AiAssistantHubPage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');

  useEffect(() => {
    api
      .getMatches()
      .then((res) => {
        setMatches(res.matches);
        const preferred =
          res.matches.find(
            (m) =>
              m.status === 'LIVE' &&
              m.source !== 'DEMO' &&
              /test|international|tour|super smash|ipl|big bash/i.test(
                `${m.matchType ?? ''} ${m.seriesName ?? ''}`,
              ) &&
              (m.currentSequence > 0 || Boolean(m.fieldSources && 'scorecard' in m.fieldSources)),
          ) ??
          res.matches.find((m) => m.status === 'LIVE' && m.source !== 'DEMO') ??
          res.matches[0];
        setSelectedId(preferred?.id ?? 'demo');
      })
      .catch(() => {
        setSelectedId('demo');
      });
  }, []);

  const current = matches.find((m) => m.id === selectedId);

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />
      <LiveMatchCarousel selectedMatchId={selectedId} />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-5 sm:px-5">
        <div className="rounded-xl border border-kb-border bg-kb-surface px-4 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-kb-green" />
              <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
                AI MATCH INTELLIGENCE ASSISTANT
              </h1>
            </div>
            <p className="mt-1 text-xs text-kb-muted sm:text-sm">
              Strictly grounded Gemini Q&A & automated situation insights anchored to PostgreSQL match records.
            </p>
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 md:w-auto">
            <label htmlFor="ai-match-select" className="text-xs font-medium text-kb-muted">
              Target Match:
            </label>
            <select
              id="ai-match-select"
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="h-9 w-full min-w-0 max-w-full rounded-lg border border-kb-border bg-kb-card px-3 text-xs text-kb-text focus:outline-none focus:ring-2 focus:ring-kb-cyan sm:w-auto sm:max-w-[260px]"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.teamA} vs {m.teamB} ({m.source === 'DEMO' ? 'DEMO' : m.status})
                </option>
              ))}
            </select>
            {current && (
              <Button asChild size="sm" variant="outline">
                <Link href={`/matches/${encodeURIComponent(current.id)}`}>
                  Match Centre <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
          </div>
        </div>

        {!selectedId ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="h-80 animate-pulse rounded-xl border border-kb-border bg-kb-card lg:col-span-6" />
            <div className="h-80 animate-pulse rounded-xl border border-kb-border bg-kb-card lg:col-span-6" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 [&>*]:min-w-0">
            <div className="lg:col-span-6">
              <MatchInsightsPanel
                matchId={selectedId}
                refreshTrigger={current?.currentSequence}
                lastSyncedAt={current?.lastSyncedAt}
                matchStatus={current?.status}
                battingTeam={current?.battingTeam}
                scoreRuns={current?.score.runs}
                scoreWickets={current?.score.wickets}
              />
            </div>
            <div className="lg:col-span-6">
              <AskMatchPanel matchId={selectedId} lastSyncedAt={current?.lastSyncedAt} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
