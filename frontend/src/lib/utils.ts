import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const explicit = process.env.NEXT_PUBLIC_API_URL;
    if (explicit && explicit.trim().length > 0) {
      return explicit.replace(/\/+$/, '');
    }
    return '';
  }
  return (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:4000'
  ).replace(/\/+$/, '');
}

export function formatWsUrl(matchId: string, since?: number | null): string {
  const explicit = process.env.NEXT_PUBLIC_WS_URL;
  let base = '';
  if (explicit && explicit.trim().length > 0) {
    base = explicit.replace(/\/+$/, '');
  } else if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}`;
  } else {
    base = 'ws://localhost:4000';
  }

  const params = new URLSearchParams({ matchId });
  if (typeof since === 'number' && Number.isFinite(since)) {
    params.set('since', String(since));
  }
  return `${base}/ws?${params.toString()}`;
}
