'use client';

import React, { useState } from 'react';
import {
  Database,
  Flame,
  FlaskConical,
  Play,
  ServerCrash,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { api } from '@/services/api';

type ScenarioId =
  | 'normal'
  | 'boundary'
  | 'six'
  | 'wicket'
  | 'chase_pressure'
  | 'db_recovery_probe'
  | 'failover_status';

export function DemoScenarioToolbar({
  onScenarioTriggered,
}: {
  onScenarioTriggered?: () => void;
}) {
  const { user, token } = useAuth();
  const { pushToast } = useToast();
  const [busyScenario, setBusyScenario] = useState<ScenarioId | null>(null);
  const [lastResultNote, setLastResultNote] = useState<string | null>(null);

  const runScenario = async (scenario: ScenarioId) => {
    if (!token || user?.role !== 'admin') return;
    setBusyScenario(scenario);
    try {
      const res = await api.triggerDemoScenario(token, scenario);
      setLastResultNote(res.note);
      pushToast(res.note, 'success');
      onScenarioTriggered?.();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Scenario failed', 'error');
    } finally {
      setBusyScenario(null);
    }
  };

  return (
    <Card className="border-kb-warning/40 bg-kb-surface/90 p-3.5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="warning">
              <FlaskConical className="h-3 w-3" aria-hidden="true" />
              Competition Demo Mode
            </Badge>
            <span className="text-xs font-semibold text-kb-text">
              Isolated Simulator Sandbox — Unaffected by Real API Quotas
            </span>
          </div>
          <p className="text-[11px] text-kb-muted">
            {lastResultNote ||
              'Generates deterministic/weighted cricket events continuously on a strictly isolated timeline. Never mixed with live real matches.'}
          </p>
        </div>

        {user?.role === 'admin' ? (
          <div className="flex flex-wrap gap-1.5 shrink-0">
            {(
              [
                { id: 'normal', label: 'Next Ball', icon: Play },
                { id: 'boundary', label: 'Boundary 4', icon: Zap },
                { id: 'six', label: 'Maximum 6', icon: Flame },
                { id: 'wicket', label: 'Wicket', icon: ShieldAlert },
                { id: 'chase_pressure', label: 'Chase Surge', icon: Sparkles },
                { id: 'db_recovery_probe', label: 'DB Recovery', icon: Database },
                { id: 'failover_status', label: 'Failover Status', icon: ServerCrash },
              ] as const
            ).map((btn) => (
              <Button
                key={btn.id}
                type="button"
                size="sm"
                variant={btn.id === 'wicket' ? 'destructive' : 'outline'}
                disabled={busyScenario !== null}
                onClick={() => void runScenario(btn.id)}
                className="h-7 gap-1 px-2.5 text-[11px]"
              >
                <btn.icon className="h-3 w-3" aria-hidden="true" />
                {btn.label}
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[11px] text-kb-muted shrink-0">
            <span>Auto-ticking live • Log in as Admin for manual scenario triggers</span>
          </div>
        )}
      </div>
    </Card>
  );
}
