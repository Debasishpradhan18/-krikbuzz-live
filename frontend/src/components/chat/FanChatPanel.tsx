'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, MessageSquare, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { ApiClientError, api } from '@/services/api';
import { ChatMessageItem } from '@/types';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessageItem[];
  onMessageSent?: (msg: ChatMessageItem) => void;
}

export function FanChatPanel({ matchId, messages, onMessageSent }: FanChatPanelProps) {
  const { user, token } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    const trimmed = text.trim();
    if (!trimmed) {
      setFeedback('Please enter a message before sending.');
      return;
    }
    if (trimmed.length > 500) {
      setFeedback('Message cannot exceed 500 characters.');
      return;
    }

    setSending(true);
    setFeedback(null);
    try {
      const res = await api.sendChatMessage(matchId, token, trimmed);
      setText('');
      onMessageSent?.(res.message);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setFeedback('Rate limit reached (max 5 messages per 10 seconds). Please wait.');
        } else if (err.status === 422) {
          setFeedback(`Blocked by moderation: ${err.message}`);
        } else {
          setFeedback(err.message);
        }
      } else {
        setFeedback('Failed to send message. Please try again.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <MessageSquare className="h-4 w-4 text-kb-green" aria-hidden="true" />
          Live Fan Chat
        </CardTitle>
        <span className="text-[11px] text-kb-muted">AI Moderated</span>
      </CardHeader>
      <CardContent className="space-y-3">
        <div
          aria-live="polite"
          className="h-56 space-y-2 overflow-y-auto rounded-xl border border-kb-border bg-kb-surface p-3 kb-scroll-thin"
        >
          {messages.length === 0 ? (
            <p className="py-16 text-center text-xs text-kb-muted">
              No messages yet. Start cheering for your team!
            </p>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className="rounded-lg border border-kb-border/60 bg-kb-card px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-kb-cyan">{msg.userName}</span>
                  <span className="text-[10px] text-kb-muted">{formatTime(msg.createdAt)}</span>
                </div>
                <p className="mt-1 break-words text-kb-text">{msg.text}</p>
              </div>
            ))
          )}
        </div>

        {feedback && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-kb-warning/40 bg-kb-warning/10 p-2.5 text-xs text-kb-warning"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {!user ? (
          <div className="flex items-center justify-between rounded-lg border border-kb-border bg-kb-surface px-3 py-2.5 text-xs">
            <span className="text-kb-muted">Sign in to join the live chat.</span>
            <Button asChild size="sm" variant="secondary" className="h-8 text-xs">
              <Link href="/auth">Sign In</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <label htmlFor={`fan-chat-input-${matchId}`} className="sr-only">
              Chat message
            </label>
            <Input
              id={`fan-chat-input-${matchId}`}
              type="text"
              maxLength={500}
              placeholder="Say something about the match..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={sending}
              className="h-9 text-xs"
            />
            <Button
              type="submit"
              size="icon"
              disabled={sending}
              aria-label="Send message"
              className="h-9 w-9 shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
