'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Database,
  Lock,
  Radio,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatRelativeAge } from '@/lib/cricketUi';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { api, ApiClientError } from '@/services/api';
import { AdminDashboardPayload } from '@/types';

export default function AdminDashboardPage() {
  const { user, token, isLoading: authLoading } = useAuth();
  const { pushToast } = useToast();

  const [data, setData] = useState<AdminDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const loadDashboard = useCallback(async () => {
    if (!token || user?.role !== 'admin') {
      setLoading(false);
      return;
    }
    try {
      const res = await api.getAdminDashboard(token);
      setData(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        pushToast(err.message, 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [token, user?.role, pushToast]);

  useEffect(() => {
    if (!authLoading) {
      void loadDashboard();
    }
  }, [authLoading, loadDashboard]);

  const handleManualSync = async () => {
    if (!token) return;
    setSyncing(true);
    try {
      const res = await api.triggerCricketSync(token);
      pushToast(
        res.result.skipped
          ? `Sync skipped: ${res.result.reason ?? 'throttled'}`
          : `Synced ${res.result.synced} matches cleanly.`,
        res.result.skipped ? 'info' : 'success',
      );
      await loadDashboard();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Manual sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleDbProbe = async () => {
    if (!token) return;
    try {
      const res = await api.triggerDemoScenario(token, 'db_recovery_probe');
      pushToast(res.note, 'success');
      await loadDashboard();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'DB probe failed', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-kb-bg">
      <Navbar />

      <main className="mx-auto max-w-[1440px] space-y-5 px-3 py-5 sm:px-5">
        <div className="rounded-xl border border-kb-border bg-kb-surface px-4 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-kb-warning" />
              <h1 className="font-score text-2xl font-extrabold tracking-wide text-kb-text sm:text-3xl">
                ADMIN OPERATIONS & TELEMETRY CONSOLE
              </h1>
            </div>
            <p className="mt-1 text-xs text-kb-muted">
              Protected server-side telemetry for cricket provider failover, API credit preservation, Neon DB health, WebSockets, and Gemini quotas. Zero secrets exposed.
            </p>
          </div>
          {user?.role === 'admin' && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => void handleDbProbe()}>
                Probe Neon DB
              </Button>
              <Button size="sm" onClick={() => void handleManualSync()} disabled={syncing}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Trigger Provider Sync
              </Button>
            </div>
          )}
        </div>

        {authLoading || loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-36 animate-pulse rounded-xl border border-kb-border bg-kb-card" />
            ))}
          </div>
        ) : !user || user.role !== 'admin' ? (
          <Card className="p-8 text-center space-y-3 border-kb-warning/40">
            <Lock className="mx-auto h-8 w-8 text-kb-warning" />
            <h2 className="text-base font-bold text-kb-text">Administrator Access Required</h2>
            <p className="text-xs text-kb-muted max-w-md mx-auto">
              Provider quotas, API credits, polling telemetry, and diagnostic controls are strictly restricted to authenticated administrators.
            </p>
            <div className="flex justify-center gap-2">
              <Button asChild size="sm">
                <Link href="/login">Sign In as Admin</Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href="/">Return Home</Link>
              </Button>
            </div>
          </Card>
        ) : !data ? (
          <Card className="p-6 text-center text-xs text-kb-live">
            Unable to retrieve admin telemetry snapshot.
          </Card>
        ) : (
          <>
            {/* Top Telemetry Summary Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 [&>*]:min-w-0">
              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs uppercase text-kb-muted">Active Provider</CardTitle>
                  <Server className="h-4 w-4 text-kb-green" />
                </CardHeader>
                <CardContent className="space-y-1">
                  <p className="font-score text-2xl font-extrabold text-kb-text uppercase">
                    {data.cricket.activeProvider ?? 'DEMO ONLY'}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant={data.cricket.fallbackActive ? 'warning' : 'success'}>
                      {data.cricket.fallbackActive ? 'Failover Active' : data.cricket.pollMode}
                    </Badge>
                    <span className="text-[11px] text-kb-muted">
                      {data.cricket.creditsRemaining !== null
                        ? `${data.cricket.creditsRemaining} credits left`
                        : `${data.cricket.hitsUsedToday} hits today`}
                    </span>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs uppercase text-kb-muted">Neon PostgreSQL</CardTitle>
                  <Database className="h-4 w-4 text-kb-cyan" />
                </CardHeader>
                <CardContent className="space-y-1">
                  <p className="font-score text-2xl font-extrabold text-kb-green uppercase">
                    {data.database.status}
                  </p>
                  <p className="text-[11px] text-kb-muted">
                    Latency: {data.database.latencyMs ?? '--'} ms • Retries recovered: {data.database.retryCount}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs uppercase text-kb-muted">WebSocket Hub</CardTitle>
                  <Radio className="h-4 w-4 text-kb-live" />
                </CardHeader>
                <CardContent className="space-y-1">
                  <p className="font-score text-2xl font-extrabold text-kb-text">
                    {data.websocket.totalClients} Connected
                  </p>
                  <p className="text-[11px] text-kb-muted">
                    Active rooms: {data.websocket.activeViewerMatchIds.length} • Live matches: {data.matches.live}
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                  <CardTitle className="text-xs uppercase text-kb-muted">Gemini AI Quota</CardTitle>
                  <Sparkles className="h-4 w-4 text-kb-green" />
                </CardHeader>
                <CardContent className="space-y-1">
                  <p className="font-score text-2xl font-extrabold text-kb-text">
                    {data.ai.usedLastMinute}/{data.ai.totalRpmLimit} RPM
                  </p>
                  <p className="text-[11px] text-kb-muted">
                    Model: {data.ai.model} • Cache: {data.ai.qaCacheEntries} QA
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Provider Health Breakdown */}
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle>Cricket Data Providers & Adaptive Polling Cadence</CardTitle>
                <span className="text-[11px] text-kb-muted">
                  Sync latency: {data.cricket.lastSyncDurationMs ?? '--'} ms • Last sync:{' '}
                  {formatRelativeAge(data.cricket.lastSyncedAt)}
                </span>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-kb-border text-[11px] uppercase text-kb-muted">
                        <th className="py-2 pr-3">Provider</th>
                        <th className="py-2 px-2">State</th>
                        <th className="py-2 px-2 text-right">Hits Today</th>
                        <th className="py-2 px-2 text-right">Credits Remaining</th>
                        <th className="py-2 px-2">Last Sync</th>
                        <th className="py-2 pl-2">Error / Diagnostics</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-kb-border/60 tabular-nums">
                      {(data.cricket.providers ?? []).map((p) => (
                        <tr key={p.name}>
                          <td className="py-2.5 pr-3 font-semibold text-kb-text uppercase">
                            {p.name}
                          </td>
                          <td className="py-2.5 px-2">
                            <Badge
                              variant={
                                !p.configured
                                  ? 'muted'
                                  : p.available
                                    ? 'success'
                                    : p.quotaExhausted
                                      ? 'warning'
                                      : 'live'
                              }
                            >
                              {!p.configured
                                ? 'Not Configured'
                                : p.quotaExhausted
                                  ? 'Quota Exhausted'
                                  : p.rateLimited
                                    ? 'Rate Limited'
                                    : p.available
                                      ? 'Healthy'
                                      : 'Unavailable'}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-2 text-right text-kb-text">
                            {p.providerHitsToday ?? p.hitsUsedToday}
                            {p.providerHitsLimit || p.dailyHitLimit
                              ? ` / ${p.providerHitsLimit ?? p.dailyHitLimit}`
                              : ''}
                          </td>
                          <td className="py-2.5 px-2 text-right font-semibold text-kb-cyan">
                            {p.creditsRemaining !== null && p.creditsRemaining !== undefined
                              ? p.creditsRemaining
                              : '--'}
                          </td>
                          <td className="py-2.5 px-2 text-kb-muted">
                            {formatRelativeAge(p.lastSyncedAt)}
                          </td>
                          <td className="py-2.5 pl-2 text-kb-muted max-w-xs truncate">
                            {p.lastError || 'OK'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {data.cricket.pollIntervals && (
                  <div className="flex flex-wrap gap-3 rounded-lg border border-kb-border bg-kb-surface px-3 py-2 text-[11px] text-kb-muted">
                    <span className="flex items-center gap-1">
                      <Activity className="h-3.5 w-3.5 text-kb-green" />
                      Active Viewer Poll: {(data.cricket.pollIntervals.activeViewerMs / 1000).toFixed(0)}s
                    </span>
                    <span>Background Live: {(data.cricket.pollIntervals.backgroundLiveMs / 1000).toFixed(0)}s</span>
                    <span>Stumps/Break: {(data.cricket.pollIntervals.stumpsMs / 1000).toFixed(0)}s</span>
                    <span>Idle: {(data.cricket.pollIntervals.idleMs / 1000).toFixed(0)}s</span>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}
