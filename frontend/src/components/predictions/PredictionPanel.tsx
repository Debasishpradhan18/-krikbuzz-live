'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Lock, Target, Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { ApiClientError, api } from '@/services/api';
import { PredictionBucket, PredictionRecord } from '@/types';

interface PredictionPanelProps {
  matchId: string;
  matchSource?: 'DEMO' | 'LIVE_API';
  matchStatus?: string;
  currentInnings: number;
  targetOver: number;
  isPredictionOpen: boolean;
  predictionLockReason?: string | null;
  nextOverCountdownSeconds?: number | null;
  myPredictions: PredictionRecord[];
  onSubmitted: (prediction: PredictionRecord) => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; sub: string }> = [
  { value: '0-5', label: '0–5 Runs', sub: 'Tight over' },
  { value: '6-10', label: '6–10 Runs', sub: 'Balanced' },
  { value: '11+', label: '11+ Runs', sub: 'Big over' },
];

export function PredictionPanel({
  matchId,
  matchSource = 'DEMO',
  matchStatus = 'LIVE',
  currentInnings,
  targetOver,
  isPredictionOpen,
  predictionLockReason,
  nextOverCountdownSeconds,
  myPredictions,
  onSubmitted,
}: PredictionPanelProps) {
  const { user, token } = useAuth();
  const { pushToast } = useToast();

  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const existingForTarget = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === targetOver,
  );

  const handleSubmit = async () => {
    if (!token) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, token, {
        innings: currentInnings,
        over: targetOver,
        bucket: selectedBucket,
      });
      onSubmitted(res.prediction);
      pushToast(
        `Prediction "${selectedBucket}" locked for Innings ${currentInnings}, Over ${targetOver}.`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not submit prediction';
      setError(msg);
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Target className="h-4 w-4 text-kb-green" aria-hidden="true" />
            Next Over Prediction
          </CardTitle>
          <p className="mt-0.5 text-[11px] text-kb-muted">
            Innings {currentInnings} · Over {targetOver} ({targetOver}.1–{targetOver}.6)
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge variant={isPredictionOpen ? 'success' : 'warning'}>
            {isPredictionOpen ? 'Open' : 'Locked'}
          </Badge>
          {isPredictionOpen &&
            typeof nextOverCountdownSeconds === 'number' &&
            nextOverCountdownSeconds > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-kb-cyan tabular-nums">
                <Timer className="h-2.5 w-2.5" aria-hidden="true" />
                ~{nextOverCountdownSeconds}s left
              </span>
            )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {!user ? (
          <div className="rounded-xl border border-kb-border bg-kb-surface p-3.5 text-center">
            <p className="text-xs text-kb-muted">
              Sign in to predict next-over runs and compete on points (zero real-money betting).
            </p>
            <Button asChild size="sm" className="mt-2.5 h-8 text-xs">
              <Link href="/auth">Sign In to Predict</Link>
            </Button>
          </div>
        ) : existingForTarget ? (
          <div className="flex items-center justify-between rounded-xl border border-kb-green/35 bg-kb-green/10 p-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-kb-green" aria-hidden="true" />
              <span className="text-xs font-medium text-kb-text">
                Locked <strong className="text-kb-green">{existingForTarget.bucket}</strong> (Over{' '}
                {targetOver})
              </span>
            </div>
            <Badge variant="info">{existingForTarget.status}</Badge>
          </div>
        ) : !isPredictionOpen ? (
          <div className="flex items-start gap-2 rounded-xl border border-kb-warning/35 bg-kb-warning/10 p-3 text-xs text-kb-warning">
            <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {predictionLockReason ||
                (matchSource === 'LIVE_API'
                  ? matchStatus === 'COMPLETED'
                    ? 'Over predictions are closed because this match has completed.'
                    : matchStatus === 'UPCOMING'
                      ? 'Over predictions open after match start.'
                      : 'Predictions are locked until verified ball-by-ball telemetry is active.'
                  : `Predictions for Over ${targetOver} are locked because play is underway.`)}
            </span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Prediction run buckets">
              {BUCKETS.map((b) => {
                const active = selectedBucket === b.value;
                return (
                  <button
                    key={b.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedBucket(b.value)}
                    className={`rounded-xl border p-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan sm:p-2.5 ${
                      active
                        ? 'border-kb-green bg-kb-green/15 text-kb-text'
                        : 'border-kb-border bg-kb-surface text-kb-muted hover:border-kb-cyan/60 hover:text-kb-text'
                    }`}
                  >
                    <p className="font-score text-sm font-bold tabular-nums sm:text-base">{b.label}</p>
                    <p className="mt-0.5 text-[10px] opacity-80">{b.sub}</p>
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="text-xs text-kb-live">
                {error}
              </p>
            )}

            <Button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="h-9 w-full text-xs"
            >
              {submitting ? 'Submitting...' : `Lock Prediction (${selectedBucket})`}
            </Button>
          </>
        )}

        <div className="border-t border-kb-border/70 pt-2.5">
          <div className="flex items-center justify-between text-[10px] text-kb-muted">
            <span>Exact +10 pts · Adjacent +3 pts</span>
            <Link href="/predictions" className="font-medium text-kb-cyan hover:underline">
              Global Rankings
            </Link>
          </div>
          {myPredictions.length > 0 && (
            <ul className="mt-2.5 space-y-1.5">
              {myPredictions.slice(0, 4).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-kb-border/60 bg-kb-surface px-2.5 py-1.5 text-[11px]"
                >
                  <span className="text-kb-muted">
                    Inn {p.innings} · Ov {p.over} ·{' '}
                    <span className="font-semibold text-kb-text">{p.bucket}</span>
                  </span>
                  <span className="tabular-nums">
                    {p.status === 'SETTLED' ? (
                      <span
                        className={
                          p.points === 10
                            ? 'font-bold text-kb-green'
                            : p.points === 3
                              ? 'font-semibold text-kb-cyan'
                              : 'text-kb-muted'
                        }
                      >
                        +{p.points} pts ({p.actualBucket})
                      </span>
                    ) : (
                      <span className="text-kb-warning">{p.status}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
