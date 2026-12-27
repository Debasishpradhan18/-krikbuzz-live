'use client';

import React, { useEffect, useState } from 'react';
import { Bot, Clock, Loader2, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatRelativeAge } from '@/lib/cricketUi';
import { cn, formatTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { ApiClientError, api } from '@/services/api';

interface QaItem {
  id: number;
  question: string;
  answer: string;
  scoreSummary?: string;
  asOf?: string;
  source?: 'ai' | 'deterministic' | 'refusal';
  isError?: boolean;
}

const SUGGESTED_QUESTIONS = [
  'Who is performing best?',
  'What is the current match situation?',
  'Which bowler is most effective?',
  'What is the turning point?',
  'What does the batting team need to win?',
  'Compare both teams',
  'Predict the possible final score',
];

let qaSeq = 1;

export function AskMatchPanel({
  matchId,
  lastSyncedAt,
  compact = false,
}: {
  matchId: string;
  lastSyncedAt?: string | null;
  compact?: boolean;
}) {
  const { token } = useAuth();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<QaItem[]>([]);

  useEffect(() => {
    setHistory([]);
    setQuestion('');
  }, [matchId]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setQuestion('');
    try {
      const res = await api.askMatch(matchId, trimmed, token);
      setHistory((prev) => [
        ...prev,
        {
          id: qaSeq++,
          question: trimmed,
          answer: res.answer,
          scoreSummary: res.meta?.scoreSummary,
          asOf: res.meta?.asOf,
          source: res.meta?.source,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to fetch grounded answer right now.';
      setHistory((prev) => [
        ...prev,
        { id: qaSeq++, question: trimmed, answer: msg, isError: true },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const questionsToShow = compact ? SUGGESTED_QUESTIONS.slice(0, 4) : SUGGESTED_QUESTIONS;

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Bot className="h-4 w-4 text-kb-cyan" aria-hidden="true" />
            AI Match Assistant
          </CardTitle>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-kb-muted">
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>
              {lastSyncedAt
                ? `Verified data · Updated ${formatRelativeAge(lastSyncedAt)}`
                : 'Grounded strictly in PostgreSQL stats'}
            </span>
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-kb-cyan/35 bg-kb-cyan/10 px-2 py-0.5 text-[10px] font-semibold text-kb-cyan">
          <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
          Grounded AI
        </span>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap gap-1.5" aria-label="Suggested match questions">
          {questionsToShow.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading}
              onClick={() => void submitQuestion(q)}
              className="rounded-full border border-kb-border bg-kb-surface px-2.5 py-1 text-[11px] text-kb-muted transition-colors hover:border-kb-cyan hover:text-kb-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        <div
          aria-live="polite"
          className={cn(
            'space-y-2.5 overflow-y-auto rounded-xl border border-kb-border bg-kb-surface p-3 kb-scroll-thin',
            compact ? 'max-h-56' : 'max-h-80',
          )}
        >
          {history.length === 0 ? (
            <p className="py-4 text-center text-xs text-kb-muted">
              Ask about top performers, score equation, projections, turning points, or comparisons. Answers always show the exact snapshot score and timestamp used.
            </p>
          ) : (
            history.map((item) => (
              <div
                key={item.id}
                className="space-y-1.5 border-b border-kb-border/60 pb-2.5 last:border-b-0 last:pb-0"
              >
                <p className="text-[11px] font-semibold text-kb-cyan">Q: {item.question}</p>
                <p
                  className={cn(
                    'text-xs leading-relaxed',
                    item.isError ? 'text-kb-live' : 'text-kb-text',
                  )}
                >
                  {item.answer}
                </p>
                {item.scoreSummary && (
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-kb-muted">
                    <span className="inline-flex items-center gap-1 rounded bg-kb-elevated px-1.5 py-0.5 font-medium text-kb-green">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      {item.source === 'ai'
                        ? 'AI Grounded Fact'
                        : item.source === 'refusal'
                          ? 'Boundary Check'
                          : 'Verified Stats'}
                    </span>
                    <span className="tabular-nums">
                      Score: {item.scoreSummary}
                      {item.asOf ? ` · ${formatTime(item.asOf)}` : ''}
                    </span>
                  </div>
                )}
              </div>
            ))
          )}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-kb-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-kb-cyan" aria-hidden="true" />
              Verifying stats &amp; generating grounded answer...
            </div>
          )}
        </div>

        <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
          <label htmlFor={`ask-match-input-${matchId}`} className="sr-only">
            Ask a question about the match
          </label>
          <Input
            id={`ask-match-input-${matchId}`}
            type="text"
            maxLength={500}
            placeholder="Ask e.g. Who is performing best?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loading}
            className="h-9 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            disabled={loading || !question.trim()}
            className="h-9 shrink-0 px-3 text-xs"
          >
            <Send className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            Ask
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
