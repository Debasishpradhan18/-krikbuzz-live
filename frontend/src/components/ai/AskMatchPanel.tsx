'use client';

import React, { useState } from 'react';
import { Bot, Loader2, Send, Sparkles } from 'lucide-react';
import { useAuth } from '@/providers/AuthProvider';
import { ApiClientError, api } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface QaItem {
  id: number;
  question: string;
  answer: string;
  isError?: boolean;
}

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'What is the current run rate?',
  'Who has taken the most wickets?',
  'How many boundaries have been scored?',
  'What happened in the last over?',
];

let qaSeq = 1;

export function AskMatchPanel({ matchId }: { matchId: string }) {
  const { token } = useAuth();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<QaItem[]>([]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setQuestion('');
    try {
      const res = await api.askMatch(matchId, trimmed, token);
      setHistory((prev) => [
        ...prev,
        { id: qaSeq++, question: trimmed, answer: res.answer },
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

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
            Ask the Match (Grounded AI Assistant)
          </CardTitle>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Verified strictly against live PostgreSQL match statistics.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-[#38BDF8]">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Grounded Q&A
        </span>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2" aria-label="Suggested match questions">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading}
              onClick={() => void submitQuestion(q)}
              className="rounded-full border border-slate-700 bg-[#111827] px-3 py-1 text-xs text-[#94A3B8] transition-colors hover:border-[#38BDF8] hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38BDF8] disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        <div
          aria-live="polite"
          className="max-h-72 space-y-3 overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] p-4"
        >
          {history.length === 0 ? (
            <p className="text-center text-xs text-[#94A3B8]">
              Ask any question about the live match score, batters, bowlers, boundaries, or recent
              overs.
            </p>
          ) : (
            history.map((item) => (
              <div key={item.id} className="space-y-1.5 border-b border-slate-800/70 pb-3 last:border-b-0 last:pb-0">
                <p className="text-xs font-semibold text-[#38BDF8]">Q: {item.question}</p>
                <p
                  className={`text-sm leading-relaxed ${
                    item.isError ? 'text-[#EF4444]' : 'text-[#F8FAFC]'
                  }`}
                >
                  {item.answer}
                </p>
              </div>
            ))
          )}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" aria-hidden="true" />
              Querying verified match statistics...
            </div>
          )}
        </div>

        <form onSubmit={handleFormSubmit} className="flex items-center gap-2">
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the match
          </label>
          <Input
            id="ask-match-input"
            type="text"
            maxLength={500}
            placeholder="Ask e.g. Who is the top scorer?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loading}
          />
          <Button type="submit" disabled={loading || !question.trim()}>
            <Send className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Ask
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
