'use client';

import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, BarChart3, ShieldAlert, TrendingUp, Users } from 'lucide-react';
import { WinProbabilityCard } from '@/components/analytics/WinProbabilityCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { MatchSummary } from '@/types';

const PIE_COLORS = ['#64748B', '#38BDF8', '#00B8F5', '#00E676', '#F59E0B'];

export function MatchAnalyticsPanel({ match }: { match: MatchSummary }) {
  const analytics = match.analytics;
  const progressions = analytics?.overProgression ?? [];
  const [selectedInningsIdx, setSelectedInningsIdx] = useState(
    Math.max(0, progressions.length - 1),
  );

  const activeProg = progressions[selectedInningsIdx] ?? progressions[0] ?? null;
  const winProbHistory = analytics?.winProbabilityHistory ?? [];
  const momentumSeries = analytics?.momentumSeries ?? [];
  const wicketsTimeline = analytics?.wicketsTimeline ?? [];
  const partnerships = analytics?.partnershipsBreakdown ?? [];

  const pieData = analytics?.boundaryBreakdown
    ? [
        { name: 'Dots', value: analytics.boundaryBreakdown.dots },
        {
          name: '1s–3s',
          value:
            analytics.boundaryBreakdown.ones +
            analytics.boundaryBreakdown.twos +
            analytics.boundaryBreakdown.threes,
        },
        { name: 'Fours', value: analytics.boundaryBreakdown.fours },
        { name: 'Sixes', value: analytics.boundaryBreakdown.sixes },
        { name: 'Extras', value: analytics.boundaryBreakdown.extras },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-4">
      {/* Row 1: Current Win Probability & Pace Projection */}
      <div className="grid gap-4 lg:grid-cols-2">
        <WinProbabilityCard match={match} />

        <Card>
          <CardHeader className="pb-2.5 flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-sm">
              <TrendingUp className="h-4 w-4 text-kb-green" aria-hidden="true" />
              Pace &amp; Projection Estimate
            </CardTitle>
            <Badge variant={analytics?.projectedScore ? 'success' : 'muted'}>
              {analytics?.projectedScore ? 'Pace Estimate' : 'Not Applicable'}
            </Badge>
          </CardHeader>
          <CardContent>
            {analytics?.projectedScore ? (
              <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                <div className="rounded-xl border border-kb-border bg-kb-surface p-2.5">
                  <p className="text-[10px] uppercase text-kb-muted">Current RR</p>
                  <p className="font-score text-xl font-extrabold text-kb-cyan">
                    {analytics.projectedScore.crr.toFixed(2)}
                  </p>
                </div>
                <div className="rounded-xl border border-kb-border bg-kb-surface p-2.5">
                  <p className="text-[10px] uppercase text-kb-muted">At Curr Pace</p>
                  <p className="font-score text-xl font-extrabold text-kb-text">
                    {analytics.projectedScore.currentPace}
                  </p>
                </div>
                <div className="rounded-xl border border-kb-border bg-kb-surface p-2.5">
                  <p className="text-[10px] uppercase text-kb-muted">+1.5 RR Pace</p>
                  <p className="font-score text-xl font-extrabold text-kb-green">
                    {analytics.projectedScore.aggressivePace}
                  </p>
                </div>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-kb-border bg-kb-surface p-3 text-xs text-kb-muted">
                {match.score.target
                  ? `Chase active: ${match.battingTeam} need ${Math.max(0, match.score.target - match.score.runs)} runs to reach target ${match.score.target}.`
                  : 'First-innings projected total unlocks once at least 1 over is completed.'}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Win Probability History & Match Momentum */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2.5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-kb-cyan" aria-hidden="true" />
              Win Probability History
            </CardTitle>
            <Badge variant={winProbHistory.length > 0 ? 'info' : 'muted'}>
              {winProbHistory.length > 0 ? 'Statistical Estimate' : 'Insufficient Overs'}
            </Badge>
          </CardHeader>
          <CardContent className="h-60">
            {winProbHistory.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-kb-border p-4 text-center text-xs text-kb-muted">
                Win probability timeline requires at least 2 verified overs of limited-overs delivery telemetry.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={winProbHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                  <XAxis dataKey="overLabel" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--kb-surface)',
                      borderColor: 'var(--kb-border)',
                      color: 'var(--kb-text)',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Area
                    type="monotone"
                    dataKey="team1Percent"
                    name={`${match.teamA} %`}
                    stroke="#00B8F5"
                    fill="#00B8F5"
                    fillOpacity={0.22}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="team2Percent"
                    name={`${match.teamB} %`}
                    stroke="#00E676"
                    fill="#00E676"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2.5">
            <CardTitle className="text-sm">Match Momentum Graph (vs Par Pace)</CardTitle>
            <Badge variant={momentumSeries.length > 0 ? 'success' : 'muted'}>
              {momentumSeries.length > 0 ? 'Over Swing' : 'No Data'}
            </Badge>
          </CardHeader>
          <CardContent className="h-60">
            {momentumSeries.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-kb-border p-4 text-center text-xs text-kb-muted">
                Momentum graph populates once verified over-by-over scoring data is available.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={momentumSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                  <XAxis dataKey="overLabel" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                  <YAxis tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                  <ReferenceLine y={0} stroke="var(--kb-text-secondary)" strokeDasharray="3 3" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--kb-surface)',
                      borderColor: 'var(--kb-border)',
                      color: 'var(--kb-text)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="momentumDelta" name="Momentum Swing" radius={[4, 4, 4, 4]}>
                    {momentumSeries.map((pt, i) => (
                      <Cell
                        key={`mom-${i}`}
                        fill={pt.momentumDelta >= 0 ? '#00E676' : '#FF4757'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Runs per Over, Worm Comparison, CRR vs RRR, Distribution */}
      {progressions.length === 0 ? (
        <Card className="p-6 text-center">
          <BarChart3 className="mx-auto h-7 w-7 text-kb-muted" />
          <p className="mt-2 text-sm font-semibold text-kb-text">
            Over-by-Over Charts Awaiting Verified Deliveries
          </p>
          <p className="mt-1 text-xs text-kb-muted">
            Manhattan, Worm, and CRR/RRR charts compute strictly from verified non-snapshot deliveries. They populate automatically as ball-by-ball over data arrives.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-sm">Manhattan — Runs per Over</CardTitle>
              <div className="flex gap-1">
                {progressions.map((p, idx) => (
                  <button
                    key={p.inningsNumber}
                    type="button"
                    onClick={() => setSelectedInningsIdx(idx)}
                    className={cn(
                      'rounded px-2 py-0.5 text-[11px] font-medium border',
                      selectedInningsIdx === idx
                        ? 'border-kb-green/50 bg-kb-green/15 text-kb-green'
                        : 'border-kb-border bg-kb-surface text-kb-muted',
                    )}
                  >
                    Inn {p.inningsNumber}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="h-64">
              {activeProg && (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={activeProg.overs}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                    <XAxis dataKey="overLabel" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                    <YAxis tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--kb-surface)',
                        borderColor: 'var(--kb-border)',
                        color: 'var(--kb-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="runs" name="Runs" radius={[4, 4, 0, 0]}>
                      {activeProg.overs.map((entry, idx) => (
                        <Cell
                          key={`ov-${idx}`}
                          fill={entry.wickets > 0 ? '#FF4757' : entry.runs >= 10 ? '#00E676' : '#00B8F5'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Worm Chart — Comparative Innings Progression</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={analytics?.wormComparison ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                  <XAxis dataKey="overLabel" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                  <YAxis tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--kb-surface)',
                      borderColor: 'var(--kb-border)',
                      color: 'var(--kb-text)',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line
                    type="monotone"
                    dataKey="inn1Runs"
                    name={progressions[0]?.battingTeam ?? 'Innings 1'}
                    stroke="#00B8F5"
                    strokeWidth={2.5}
                    dot={{ r: 2 }}
                  />
                  {progressions[1] && (
                    <Line
                      type="monotone"
                      dataKey="inn2Runs"
                      name={progressions[1].battingTeam}
                      stroke="#00E676"
                      strokeWidth={2.5}
                      dot={{ r: 2 }}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Required Run Rate vs Current Run Rate</CardTitle>
            </CardHeader>
            <CardContent className="h-60">
              {activeProg && (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={activeProg.overs}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                    <XAxis dataKey="overLabel" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                    <YAxis tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--kb-surface)',
                        borderColor: 'var(--kb-border)',
                        color: 'var(--kb-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Line type="monotone" dataKey="runRate" name="Current RR" stroke="#00E676" strokeWidth={2.2} />
                    {activeProg.overs.some((o) => o.requiredRunRate !== null) && (
                      <Line
                        type="monotone"
                        dataKey="requiredRunRate"
                        name="Required RR"
                        stroke="#F59E0B"
                        strokeWidth={2.2}
                        strokeDasharray="4 4"
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          {pieData.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Scoring Distribution Breakdown</CardTitle>
              </CardHeader>
              <CardContent className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {pieData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--kb-surface)',
                        borderColor: 'var(--kb-border)',
                        color: 'var(--kb-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Row 4: Wicket Timeline & Partnership Analysis */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2.5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldAlert className="h-4 w-4 text-kb-live" aria-hidden="true" />
              Wicket Timeline
            </CardTitle>
            <Badge variant={wicketsTimeline.length > 0 ? 'live' : 'muted'}>
              {wicketsTimeline.length} Wickets
            </Badge>
          </CardHeader>
          <CardContent>
            {wicketsTimeline.length === 0 ? (
              <div className="rounded-lg border border-dashed border-kb-border p-6 text-center text-xs text-kb-muted">
                No verified wickets have fallen in recorded overs yet.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {wicketsTimeline.map((w, idx) => (
                  <div
                    key={`${w.inningsNumber}-${w.wicketNumber}-${idx}`}
                    className="rounded-xl border border-kb-live/35 bg-kb-surface px-3 py-2 text-xs tabular-nums"
                  >
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-kb-live text-[10px] font-bold text-white">
                        {w.wicketNumber}
                      </span>
                      <span className="font-bold text-kb-text">{w.batterName}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-kb-muted">
                      Inn {w.inningsNumber} • {w.scoreAtFall}/{w.wicketNumber} ({w.overLabel})
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2.5">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Users className="h-4 w-4 text-kb-green" aria-hidden="true" />
              Partnership Analysis
            </CardTitle>
            <Badge variant={partnerships.length > 0 ? 'success' : 'muted'}>
              {partnerships.length} Verified Stands
            </Badge>
          </CardHeader>
          <CardContent className="h-56">
            {partnerships.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-kb-border p-4 text-center text-xs text-kb-muted">
                Detailed batting partnership splits display when verified full-scorecard telemetry is present.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={partnerships.map((p) => ({
                    pair: `${p.batter1Name.split(' ').slice(-1)[0]} & ${p.batter2Name.split(' ').slice(-1)[0]}`,
                    runs: p.runs,
                    balls: p.balls,
                  }))}
                  layout="vertical"
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                  <XAxis type="number" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                  <YAxis
                    type="category"
                    dataKey="pair"
                    width={108}
                    tick={{ fill: 'var(--kb-text)', fontSize: 11 }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--kb-surface)',
                      borderColor: 'var(--kb-border)',
                      color: 'var(--kb-text)',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="runs" name="Partnership Runs" fill="#00E676" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 5: Player Performance Comparison */}
      {analytics && (analytics.battingComparison.length > 0 || analytics.bowlingComparison.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {analytics.battingComparison.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Player Comparison — Runs &amp; Strike Rate</CardTitle>
              </CardHeader>
              <CardContent className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.battingComparison.slice(0, 6)} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                    <XAxis type="number" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={96}
                      tick={{ fill: 'var(--kb-text)', fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--kb-surface)',
                        borderColor: 'var(--kb-border)',
                        color: 'var(--kb-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="runs" name="Runs" fill="#00E676" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="strikeRate" name="Strike Rate" fill="#00B8F5" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          {analytics.bowlingComparison.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Bowling Attack — Economy &amp; Wickets</CardTitle>
              </CardHeader>
              <CardContent className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.bowlingComparison.slice(0, 6)} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--kb-border)" />
                    <XAxis type="number" tick={{ fill: 'var(--kb-text-secondary)', fontSize: 11 }} />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={96}
                      tick={{ fill: 'var(--kb-text)', fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--kb-surface)',
                        borderColor: 'var(--kb-border)',
                        color: 'var(--kb-text)',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="economy" name="Economy" fill="#F59E0B" radius={[0, 4, 4, 0]} />
                    <Bar dataKey="wickets" name="Wickets" fill="#FF4757" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
