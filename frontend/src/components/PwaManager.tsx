'use client';

import React, { useEffect, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { formatTime } from '@/lib/utils';

const LAST_ONLINE_KEY = 'krikbuzz_last_online_at';
const PUSH_PREF_KEY = 'krikbuzz_wicket_push';

export function PwaManager() {
  const [isOnline, setIsOnline] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const sentNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    setIsOnline(navigator.onLine);
    const saved = window.localStorage.getItem(LAST_ONLINE_KEY);
    if (saved) {
      setLastSyncedAt(saved);
    } else if (navigator.onLine) {
      const now = new Date().toISOString();
      window.localStorage.setItem(LAST_ONLINE_KEY, now);
      setLastSyncedAt(now);
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          swRegRef.current = reg;
        })
        .catch(() => undefined);
    }

    const onOnline = () => {
      setIsOnline(true);
      const now = new Date().toISOString();
      window.localStorage.setItem(LAST_ONLINE_KEY, now);
      setLastSyncedAt(now);
      window.dispatchEvent(new CustomEvent('krikbuzz:online-resync'));
    };

    const onOffline = () => {
      setIsOnline(false);
    };

    const onNotificationEvent = (ev: Event) => {
      const custom = ev as CustomEvent<{
        id: string;
        title: string;
        detail: string;
        matchId?: string;
      }>;
      if (!custom.detail) return;

      const { id, title, detail, matchId } = custom.detail;
      if (sentNotifIdsRef.current.has(id)) return;
      sentNotifIdsRef.current.add(id);

      const now = new Date().toISOString();
      window.localStorage.setItem(LAST_ONLINE_KEY, now);
      setLastSyncedAt(now);

      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
        return;
      }
      if (window.localStorage.getItem(PUSH_PREF_KEY) === 'false') {
        return;
      }

      const url = matchId ? `/matches/${encodeURIComponent(matchId)}` : '/';
      if (swRegRef.current && 'showNotification' in swRegRef.current) {
        swRegRef.current
          .showNotification(title, {
            body: detail,
            icon: '/icon.svg',
            badge: '/icon.svg',
            tag: id,
            data: { url },
          })
          .catch(() => undefined);
      } else {
        try {
          new Notification(title, {
            body: detail,
            icon: '/icon.svg',
            tag: id,
          });
        } catch {
          // Notification constructor unsupported in restricted webviews
        }
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('krikbuzz:notification', onNotificationEvent);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('krikbuzz:notification', onNotificationEvent);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 left-3 right-3 z-40 flex items-center gap-2 rounded-xl border border-kb-warning/45 bg-kb-surface/95 px-3 py-2 text-xs text-kb-text shadow-lg sm:right-auto sm:max-w-md"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-kb-warning" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-semibold text-kb-warning">Offline — Cached Scorecard Mode</p>
        <p className="truncate text-[11px] text-kb-muted">
          {lastSyncedAt
            ? `Last synced ${formatTime(lastSyncedAt)} · Auto-syncs when reconnected`
            : 'Showing cached match snapshot · Auto-syncs when online'}
        </p>
      </div>
    </div>
  );
}
