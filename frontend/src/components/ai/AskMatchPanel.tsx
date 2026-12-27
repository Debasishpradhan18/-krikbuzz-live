'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Bot, Clock, Loader2, Mic, MicOff, Send, ShieldCheck, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatRelativeAge } from '@/lib/cricketUi';
import { cn, formatTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { ApiClientError, api } from '@/services/api';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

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
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recognitionRef.current?.stop();
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    setHistory([]);
    setQuestion('');
    setVoiceFeedback(null);
  }, [matchId]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setQuestion('');
    setVoiceFeedback(null);
    try {
      const res = await api.askMatch(matchId, trimmed, token);
      if (ttsEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(res.answer);
        utterance.rate = 1.02;
        window.speechSynthesis.speak(utterance);
      }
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
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !ttsEnabled;
              setTtsEnabled(next);
              if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
              }
            }}
            aria-pressed={ttsEnabled}
            aria-label={ttsEnabled ? 'Mute voice answers' : 'Read answers aloud'}
            title={ttsEnabled ? 'Read aloud: On' : 'Read aloud: Off'}
            className={cn(
              'inline-flex h-6 w-6 items-center justify-center rounded-md border text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan',
              ttsEnabled
                ? 'border-kb-green/50 bg-kb-green/15 text-kb-green'
                : 'border-kb-border bg-kb-surface text-kb-muted hover:text-kb-text',
            )}
          >
            {ttsEnabled ? (
              <Volume2 className="h-3 w-3" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
          <span className="inline-flex items-center gap-1 rounded-full border border-kb-cyan/35 bg-kb-cyan/10 px-2 py-0.5 text-[10px] font-semibold text-kb-cyan">
            <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
            Grounded AI
          </span>
        </div>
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
            placeholder={listening ? 'Listening for your cricket question...' : 'Ask e.g. Who is performing best?'}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={loading}
            className="h-9 text-xs"
          />
          {speechSupported && (
            <Button
              type="button"
              size="icon"
              variant={listening ? 'default' : 'outline'}
              disabled={loading}
              aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
              aria-pressed={listening}
              title={listening ? 'Stop listening' : 'Voice Ask the Match'}
              onClick={() => {
                if (listening) {
                  recognitionRef.current?.stop();
                  setListening(false);
                  return;
                }
                const win = window as unknown as {
                  SpeechRecognition?: SpeechRecognitionCtor;
                  webkitSpeechRecognition?: SpeechRecognitionCtor;
                };
                const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
                if (!Ctor) return;

                try {
                  const rec = new Ctor();
                  rec.lang = 'en-US';
                  rec.interimResults = false;
                  rec.maxAlternatives = 1;
                  rec.onresult = (ev) => {
                    const spoken = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
                    setListening(false);
                    if (spoken) {
                      setQuestion(spoken);
                      void submitQuestion(spoken);
                    }
                  };
                  rec.onerror = () => {
                    setListening(false);
                    setVoiceFeedback('Microphone unavailable — type your question below.');
                  };
                  rec.onend = () => {
                    setListening(false);
                  };
                  recognitionRef.current = rec;
                  setVoiceFeedback(null);
                  setListening(true);
                  rec.start();
                } catch {
                  setListening(false);
                  setVoiceFeedback('Unable to start voice recognition.');
                }
              }}
              className="h-9 w-9 shrink-0"
            >
              {listening ? (
                <MicOff className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
              ) : (
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </Button>
          )}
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
        {voiceFeedback && (
          <p className="text-[11px] text-kb-muted" role="status">
            {voiceFeedback}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
