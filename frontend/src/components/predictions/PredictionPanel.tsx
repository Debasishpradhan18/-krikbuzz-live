'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Lock, CheckCircle2, Target } from 'lucide-react';
import { useAuth } from '@/providers/AuthProvider';
import { useToast } from '@/providers/ToastProvider';
import { ApiClientError, api } from '@/services/api';
import { PredictionBucket, PredictionRecord } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface PredictionPanelProps {
  matchId: string;
  currentInnings: number;
  targetOver: number;
  isPredictionOpen: boolean;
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
  currentInnings,
  targetOver,
  isPredictionOpen,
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
        `Prediction "${selectedBucket}" locked in for Innings ${currentInnings}, Over ${targetOver}!`,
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
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[#22C55E]" aria-hidden="true" />
            Next Over Prediction
          </CardTitle>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Innings {currentInnings} · Target Over {targetOver} ({targetOver}.1–{targetOver}.6)
          </p>
        </div>
        <Badge variant={isPredictionOpen ? 'success' : 'warning'}>
          {isPredictionOpen ? 'Open' : 'Locked'}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-4">
        {!user ? (
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 text-center">
            <p className="text-xs text-[#94A3B8]">
              Sign in to predict runs for the next over and climb the leaderboard.
            </p>
            <Button asChild size="sm" className="mt-3">
              <Link href="/auth">Sign In to Predict</Link>
            </Button>
          </div>
        ) : existingForTarget ? (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[#22C55E]" aria-hidden="true" />
              <span className="text-sm font-medium text-[#F8FAFC]">
                Predicted <span className="text-[#22C55E]">{existingForTarget.bucket}</span> for
                Over {targetOver}
              </span>
            </div>
            <Badge variant="info">{existingForTarget.status}</Badge>
          </div>
        ) : !isPredictionOpen ? (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            <Lock className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <span>
              Predictions for Over {targetOver} are locked because the over is already underway.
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
                    className={`rounded-xl border p-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] ${
                      active
                        ? 'border-[#22C55E] bg-emerald-500/15 text-[#F8FAFC]'
                        : 'border-slate-700 bg-[#111827] text-[#94A3B8] hover:border-slate-500 hover:text-[#F8FAFC]'
                    }`}
                  >
                    <p className="text-sm font-bold tabular-nums">{b.label}</p>
                    <p className="mt-0.5 text-[11px] opacity-80">{b.sub}</p>
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="text-xs text-[#EF4444]">
                {error}
              </p>
            )}

            <Button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="w-full"
            >
              {submitting ? 'Submitting...' : `Lock Prediction (${selectedBucket})`}
            </Button>
          </>
        )}

        <div className="border-t border-slate-800 pt-3">
          <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
            <span>Scoring: Exact +10 pts · Adjacent +3 pts</span>
            <span>Incomplete overs: VOID</span>
          </div>
          {myPredictions.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {myPredictions.slice(0, 4).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-[#111827] px-3 py-1.5 text-xs"
                >
                  <span className="text-[#94A3B8]">
                    Inn {p.innings} · Over {p.over} ·{' '}
                    <span className="font-medium text-[#F8FAFC]">{p.bucket}</span>
                  </span>
                  <span className="tabular-nums">
                    {p.status === 'SETTLED' ? (
                      <span
                        className={
                          p.points === 10
                            ? 'font-bold text-[#22C55E]'
                            : p.points === 3
                              ? 'font-semibold text-[#38BDF8]'
                              : 'text-[#94A3B8]'
                        }
                      >
                        +{p.points} pts ({p.actualBucket})
                      </span>
                    ) : (
                      <span className="text-[#F59E0B]">{p.status}</span>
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
