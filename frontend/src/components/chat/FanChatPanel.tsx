'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { MessageSquare, Send, AlertCircle } from 'lucide-react';
import { useAuth } from '@/providers/AuthProvider';
import { ApiClientError, api } from '@/services/api';
import { ChatMessageItem } from '@/types';
import { formatTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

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
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#22C55E]" aria-hidden="true" />
          Live Fan Chat
        </CardTitle>
        <span className="text-[11px] text-[#94A3B8]">AI Moderated</span>
      </CardHeader>
      <CardContent className="space-y-3">
        <div
          aria-live="polite"
          className="h-60 space-y-2 overflow-y-auto rounded-xl border border-slate-800 bg-[#111827] p-3"
        >
          {messages.length === 0 ? (
            <p className="py-16 text-center text-xs text-[#94A3B8]">
              No messages yet. Start cheering for your team!
            </p>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="rounded-lg bg-[#1E293B]/70 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#38BDF8]">{msg.userName}</span>
                  <span className="text-[10px] text-[#94A3B8]">{formatTime(msg.createdAt)}</span>
                </div>
                <p className="mt-1 break-words text-[#F8FAFC]">{msg.text}</p>
              </div>
            ))
          )}
        </div>

        {feedback && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-200"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {!user ? (
          <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#111827] px-3 py-2.5 text-xs">
            <span className="text-[#94A3B8]">Sign in to join the live chat.</span>
            <Button asChild size="sm" variant="secondary">
              <Link href="/auth">Sign In</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <label htmlFor="fan-chat-input" className="sr-only">
              Chat message
            </label>
            <Input
              id="fan-chat-input"
              type="text"
              maxLength={500}
              placeholder="Say something about the match..."
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={sending}
            />
            <Button type="submit" size="icon" disabled={sending} aria-label="Send message">
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
