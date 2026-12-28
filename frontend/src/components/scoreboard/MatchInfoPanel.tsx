'use client';

import React from 'react';
import { Calendar, CheckCircle2, Info, MapPin, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  formatLifecycleStatusText,
  formatRelativeAge,
  formatUtcToIst,
} from '@/lib/cricketUi';
import { MatchSummary } from '@/types';

export function MatchInfoPanel({ match }: { match: MatchSummary }) {
  const isDemo = match.source === 'DEMO' || match.isSimulated;
  const rows = [
    { label: 'Match', value: `${match.teamA} vs ${match.teamB}` },
    ...(match.matchNumberLabel ? [{ label: 'Fixture', value: match.matchNumberLabel }] : []),
    { label: 'Series', value: match.seriesName || (isDemo ? 'Competition Evaluation Simulator' : 'International / Domestic Fixture') },
    { label: 'Format', value: (match.matchType ?? 'T20').toUpperCase() },
    { label: 'Status', value: formatLifecycleStatusText(match) },
    ...(match.scheduledStartAt
      ? [{ label: 'Scheduled Start (IST)', value: formatUtcToIst(match.scheduledStartAt, { includeYear: true }) }]
      : []),
    ...(match.completedAt
      ? [{ label: 'Completed At (IST)', value: formatUtcToIst(match.completedAt, { includeYear: true }) }]
      : []),
    { label: 'Toss', value: match.tossText || 'Not reported by upstream feed' },
    { label: 'Venue', value: match.venue || 'Confirmed at venue' },
    { label: 'Feed Mode', value: isDemo ? 'Isolated Simulator Sandbox' : `Verified Live Provider (${match.provider ?? 'Synced'})` },
    {
      label: 'Last Synced (IST)',
      value: match.lastSyncedAt
        ? `${formatRelativeAge(match.lastSyncedAt)} (${formatUtcToIst(match.lastSyncedAt)})`
        : 'Active stream',
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="h-4 w-4 text-kb-cyan" />
            Match Information &amp; Venue Telemetry
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="divide-y divide-kb-border/60 text-xs">
            {rows.map((r) => (
              <div
                key={r.label}
                className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <dt className="font-medium text-kb-muted flex items-center gap-1.5">
                  {r.label === 'Venue' && <MapPin className="h-3.5 w-3.5" />}
                  {r.label.startsWith('Last Synced') && <Calendar className="h-3.5 w-3.5" />}
                  {r.label}
                </dt>
                <dd className="font-semibold text-kb-text text-left sm:text-right">{r.value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {match.inningsSummary && (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm">
              Innings {match.inningsSummary.inningsNumber} Verified Highlights
            </CardTitle>
            <Badge variant="success">Grounded Summary</Badge>
          </CardHeader>
          <CardContent className="space-y-2">
            {match.inningsSummary.highlights.map((h, i) => (
              <p key={i} className="flex items-start gap-2 text-xs text-kb-text">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-kb-green" />
                <span>{h}</span>
              </p>
            ))}
          </CardContent>
        </Card>
      )}

      {match.fieldSources && Object.keys(match.fieldSources).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-kb-green" />
              Field-Level Freshness Attribution
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs [&>*]:min-w-0">
              {Object.entries(match.fieldSources).map(([field, attr]) => (
                <div
                  key={field}
                  className="flex items-center justify-between rounded-lg border border-kb-border bg-kb-surface px-3 py-2"
                >
                  <span className="font-medium text-kb-text capitalize">{field}</span>
                  <span className="text-[11px] text-kb-cyan">
                    {attr.provider} • {formatRelativeAge(attr.updatedAt)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
