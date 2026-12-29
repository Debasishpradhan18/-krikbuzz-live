'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Bell,
  BellRing,
  Calendar,
  ChevronDown,
  FlaskConical,
  Home,
  Layers,
  LogOut,
  Menu,
  Moon,
  Search,
  Shield,
  Sparkles,
  Sun,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { TeamBadge } from '@/components/TeamBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  formatLifecycleStatusText,
  getTeamScoreLine,
  matchesSearchQuery,
  scoreMatchSearch,
} from '@/lib/cricketUi';
import { cn, formatTime } from '@/lib/utils';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';
import { api } from '@/services/api';
import { MatchSummary, WsConnectionStatus } from '@/types';

interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  matchId?: string;
}

interface NavbarProps {
  wsStatus?: WsConnectionStatus;
}

const NAV_LINKS = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/live', label: 'Live Scores', icon: Activity },
  { href: '/schedule', label: 'Schedule', icon: Calendar },
  { href: '/series', label: 'Series', icon: Layers },
  { href: '/teams', label: 'Teams', icon: Users },
  { href: '/stats', label: 'Statistics', icon: BarChart3 },
  { href: '/ai', label: 'AI Assistant', icon: Sparkles },
  { href: '/predictions', label: 'Predictions', icon: Trophy },
];

export function Navbar({ wsStatus }: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matchesIndex, setMatchesIndex] = useState<MatchSummary[]>([]);
  const [remoteSearchResults, setRemoteSearchResults] = useState<MatchSummary[] | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeResultIdx, setActiveResultIdx] = useState(0);
  const lastFetchedAtRef = useRef(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [pushPerm, setPushPerm] = useState<'default' | 'granted' | 'denied' | 'unsupported'>('default');
  const [pushEnabled, setPushEnabled] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (typeof Notification === 'undefined') {
      setPushPerm('unsupported');
      return;
    }
    setPushPerm(Notification.permission);
    setPushEnabled(window.localStorage.getItem('krikbuzz_wicket_push') !== 'false');
  }, []);

  const handleToggleWicketPush = async () => {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      setPushPerm(perm);
      const on = perm === 'granted';
      setPushEnabled(on);
      window.localStorage.setItem('krikbuzz_wicket_push', on ? 'true' : 'false');
      return;
    }
    if (Notification.permission === 'granted') {
      const next = !pushEnabled;
      setPushEnabled(next);
      window.localStorage.setItem('krikbuzz_wicket_push', next ? 'true' : 'false');
    }
  };

  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadMatchesIndex = React.useCallback(async (force = false) => {
    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await api.getMatches(force);
      lastFetchedAtRef.current = Date.now();
      setMatchesIndex(res.matches);
      const initialAlerts: NotificationItem[] = res.matches
        .filter((m) => (m.status === 'LIVE' || m.status === 'DELAYED') && m.source !== 'DEMO')
        .slice(0, 3)
        .map((m) => ({
          id: `init_${m.id}`,
          title: `${m.teamA} vs ${m.teamB}`,
          detail: m.resultText || `${m.battingTeam} ${m.score.runs}/${m.score.wickets} (${m.score.overs})`,
          time: m.lastSyncedAt ? formatTime(m.lastSyncedAt) : 'Live',
          matchId: m.id,
        }));
      setNotifications((prev) => (prev.length > 0 ? prev : initialAlerts));
    } catch {
      setSearchError('Unable to load matches right now.');
    } finally {
      setSearchLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatchesIndex(false);
  }, [pathname, loadMatchesIndex]);

  useEffect(() => {
    const onMatchesLoaded = (ev: Event) => {
      const custom = ev as CustomEvent<{ matches: MatchSummary[] }>;
      if (Array.isArray(custom.detail?.matches) && custom.detail.matches.length > 0) {
        lastFetchedAtRef.current = Date.now();
        setMatchesIndex(custom.detail.matches);
        setSearchError(null);
      }
    };
    const onPulse = (ev: Event) => {
      const custom = ev as CustomEvent<{ match: MatchSummary }>;
      if (!custom.detail?.match) return;
      const updated = custom.detail.match;
      setMatchesIndex((prev) => {
        const exists = prev.some((m) => m.id === updated.id);
        return exists ? prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m)) : prev;
      });
    };
    window.addEventListener('krikbuzz:matches-loaded', onMatchesLoaded);
    window.addEventListener('krikbuzz:match-pulse', onPulse);
    return () => {
      window.removeEventListener('krikbuzz:matches-loaded', onMatchesLoaded);
      window.removeEventListener('krikbuzz:match-pulse', onPulse);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    const onNotificationEvent = (ev: Event) => {
      const custom = ev as CustomEvent<{
        id: string;
        title: string;
        detail: string;
        matchId?: string;
      }>;
      if (!custom.detail) return;
      setNotifications((prev) => [
        {
          id: custom.detail.id,
          title: custom.detail.title,
          detail: custom.detail.detail,
          matchId: custom.detail.matchId,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev.filter((n) => n.id !== custom.detail.id).slice(0, 6),
      ]);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('krikbuzz:notification', onNotificationEvent);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('krikbuzz:notification', onNotificationEvent);
    };
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    setTimeout(() => searchInputRef.current?.focus(), 40);
    const stale = Date.now() - lastFetchedAtRef.current > 30_000;
    if (matchesIndex.length === 0 || Boolean(searchError) || stale) {
      void loadMatchesIndex(matchesIndex.length === 0 || Boolean(searchError));
    }
  }, [searchOpen, matchesIndex.length, searchError, loadMatchesIndex]);

  useEffect(() => {
    if (!searchOpen) {
      setRemoteSearchResults(null);
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setRemoteSearchResults(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearchLoading(true);
      api
        .searchMatches(q, { limit: 15, signal: controller.signal })
        .then((res) => {
          setRemoteSearchResults(res.matches);
          setSearchError(null);
        })
        .catch((err) => {
          if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') return;
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearchLoading(false);
          }
        });
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchOpen, searchQuery]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) {
      return [...matchesIndex]
        .sort((a, b) => scoreMatchSearch(b, '') - scoreMatchSearch(a, ''))
        .slice(0, 8);
    }

    const localHits = matchesIndex
      .filter((m) => matchesSearchQuery(m, q))
      .sort((a, b) => scoreMatchSearch(b, q) - scoreMatchSearch(a, q));

    if (!remoteSearchResults) {
      return localHits.slice(0, 15);
    }

    const merged = new Map<string, MatchSummary>();
    for (const m of remoteSearchResults) merged.set(m.id, m);
    for (const m of localHits) {
      if (!merged.has(m.id)) merged.set(m.id, m);
    }
    return Array.from(merged.values()).slice(0, 15);
  }, [matchesIndex, remoteSearchResults, searchQuery]);

  useEffect(() => {
    setActiveResultIdx(0);
  }, [searchQuery, searchResults.length, searchOpen]);

  const isActiveHref = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-kb-border bg-kb-surface/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-1.5 px-2.5 sm:gap-2 sm:px-5">
          {/* Left: Brand Logo */}
          <div className="flex items-center gap-2 shrink-0 min-w-0 sm:gap-3">
            <Link
              href="/"
              className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan"
            >
              <BrandLogo />
            </Link>
          </div>

          {/* Center: Desktop Primary Destinations */}
          <nav
            aria-label="Primary Navigation"
            className="hidden items-center gap-0.5 xl:flex 2xl:gap-1"
          >
            {NAV_LINKS.map((item) => {
              const active = isActiveHref(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan 2xl:px-3',
                    active
                      ? 'bg-kb-elevated text-kb-green border border-kb-green/35'
                      : 'text-kb-muted hover:bg-kb-elevated/60 hover:text-kb-text',
                  )}
                >
                  <item.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            {user?.role === 'admin' && (
              <Link
                href="/admin"
                className={cn(
                  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan',
                  isActiveHref('/admin')
                    ? 'bg-kb-elevated text-kb-warning border border-kb-warning/40'
                    : 'text-kb-warning hover:bg-kb-elevated/60',
                )}
              >
                <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Admin</span>
              </Link>
            )}
          </nav>

          {/* Right: Utilities & Profile */}
          <div className="flex items-center gap-1 shrink-0 sm:gap-1.5">
            {wsStatus && (
              <span
                className={cn(
                  'hidden items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium min-[1400px]:inline-flex',
                  wsStatus === 'live'
                    ? 'border-kb-live/40 bg-kb-live/10 text-kb-live'
                    : wsStatus === 'reconnecting' || wsStatus === 'synchronizing'
                      ? 'border-kb-warning/40 bg-kb-warning/10 text-kb-warning'
                      : 'border-kb-border bg-kb-elevated text-kb-muted',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    wsStatus === 'live'
                      ? 'animate-pulse bg-kb-live'
                      : wsStatus === 'offline'
                        ? 'bg-kb-muted'
                        : 'bg-kb-warning',
                  )}
                />
                {wsStatus === 'live'
                  ? 'Live Feed'
                  : wsStatus === 'synchronizing'
                    ? 'Syncing'
                    : wsStatus === 'reconnecting'
                      ? 'Reconnecting'
                      : 'Offline'}
              </span>
            )}

            {/* Quick Search Button */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchOpen(true);
                setNotifOpen(false);
                setProfileOpen(false);
              }}
              aria-label="Search matches, teams, and series"
              className="h-8 gap-1.5 border border-kb-border bg-kb-card/60 px-2 sm:px-2.5 text-kb-muted hover:text-kb-text"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline text-xs">Search</span>
              <kbd className="hidden rounded border border-kb-border bg-kb-surface px-1 py-0.5 text-[10px] text-kb-muted md:inline">
                ⌘K
              </kbd>
            </Button>

            {/* Notifications */}
            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                onClick={() => {
                  setNotifOpen((p) => !p);
                  setProfileOpen(false);
                }}
                className="relative h-8 w-8 border border-kb-border bg-kb-card/60"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {notifications.length > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-kb-green" />
                )}
              </Button>

              {notifOpen && (
                <div
                  role="region"
                  aria-label="Match Alerts"
                  className="fixed left-3 right-3 top-[60px] z-50 mx-auto w-[calc(100vw-24px)] max-w-[360px] rounded-xl border border-kb-border bg-kb-surface p-3 shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mx-0 sm:mt-2 sm:w-80 sm:max-w-none"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-kb-border pb-2">
                    <span className="text-xs font-semibold text-kb-text">Match Alerts</span>
                    <div className="flex items-center gap-2">
                      {pushPerm !== 'unsupported' && (
                        <button
                          type="button"
                          onClick={() => void handleToggleWicketPush()}
                          disabled={pushPerm === 'denied'}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors',
                            pushPerm === 'granted' && pushEnabled
                              ? 'border-kb-green/45 bg-kb-green/15 text-kb-green'
                              : pushPerm === 'denied'
                                ? 'border-kb-border text-kb-muted opacity-60'
                                : 'border-kb-border bg-kb-card text-kb-muted hover:border-kb-cyan hover:text-kb-text',
                          )}
                          title={
                            pushPerm === 'denied'
                              ? 'Notifications blocked in browser settings'
                              : 'Toggle browser push notifications for wickets'
                          }
                        >
                          <BellRing className="h-2.5 w-2.5" aria-hidden="true" />
                          {pushPerm === 'granted'
                            ? pushEnabled
                              ? 'Wicket Push On'
                              : 'Push Paused'
                            : pushPerm === 'denied'
                              ? 'Blocked'
                              : 'Enable Push'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-kb-muted hover:text-kb-text"
                        aria-label="Close alerts"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="py-4 text-center text-xs text-kb-muted">
                      No new match alerts yet.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto kb-scroll-thin">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            if (n.matchId) router.push(`/matches/${encodeURIComponent(n.matchId)}`);
                          }}
                          className="w-full rounded-lg border border-kb-border/70 bg-kb-card p-2.5 text-left hover:border-kb-green/50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-kb-text truncate">
                              {n.title}
                            </span>
                            <span className="text-[10px] text-kb-muted shrink-0">{n.time}</span>
                          </div>
                          <p className="mt-1 text-[11px] text-kb-muted line-clamp-2">{n.detail}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Theme Switcher */}
            <Button
              variant="ghost"
              size="icon"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
              onClick={toggleTheme}
              className="h-8 w-8 border border-kb-border bg-kb-card/60"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-kb-warning" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 text-kb-cyan" aria-hidden="true" />
              )}
            </Button>

            {/* User Profile / Auth */}
            <div className="relative hidden sm:block">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen((p) => !p);
                    setNotifOpen(false);
                  }}
                  aria-expanded={profileOpen}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-kb-border bg-kb-card px-2.5 text-xs font-medium text-kb-text hover:bg-kb-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-cyan"
                >
                  <User className="h-3.5 w-3.5 text-kb-green" aria-hidden="true" />
                  <span className="max-w-[95px] truncate">{user.name}</span>
                  <ChevronDown className="h-3 w-3 text-kb-muted" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-xs">
                    <Link href="/login">Login</Link>
                  </Button>
                  <Button asChild size="sm" className="h-8 px-3 text-xs">
                    <Link href="/signup">Sign up</Link>
                  </Button>
                </div>
              )}

              {profileOpen && user && (
                <div className="fixed left-3 right-3 top-[60px] z-50 mx-auto w-[calc(100vw-24px)] max-w-[320px] rounded-xl border border-kb-border bg-kb-surface p-2 shadow-2xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mx-0 sm:mt-2 sm:w-56 sm:max-w-none">
                  <div className="border-b border-kb-border px-2.5 py-2 mb-1">
                    <p className="text-xs font-semibold text-kb-text truncate">{user.name}</p>
                    <p className="text-[11px] text-kb-muted truncate">{user.email}</p>
                    <Badge
                      variant={user.role === 'admin' ? 'warning' : 'success'}
                      className="mt-1.5 capitalize"
                    >
                      {user.role}
                    </Badge>
                  </div>
                  <Link
                    href="/predictions"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-kb-text hover:bg-kb-elevated"
                  >
                    <Trophy className="h-3.5 w-3.5 text-kb-green" />
                    Leaderboard & Predictions
                  </Link>
                  <Link
                    href="/matches/demo"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-kb-text hover:bg-kb-elevated"
                  >
                    <FlaskConical className="h-3.5 w-3.5 text-kb-warning" />
                    Demo Sandbox
                  </Link>
                  {user.role === 'admin' && (
                    <Link
                      href="/admin"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-kb-warning hover:bg-kb-elevated"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      Admin Telemetry Console
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      logout();
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-kb-live hover:bg-kb-elevated"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>

            {/* Mobile drawer toggle */}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 xl:hidden border border-kb-border"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="border-t border-kb-border bg-kb-surface px-3 py-3 xl:hidden">
            <div className="grid grid-cols-2 gap-1.5">
              {NAV_LINKS.map((item) => {
                const active = isActiveHref(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      'flex min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium',
                      active
                        ? 'border-kb-green/40 bg-kb-elevated text-kb-green'
                        : 'border-kb-border/60 bg-kb-card text-kb-text',
                    )}
                  >
                    <item.icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
              <Link
                href="/matches/demo"
                onClick={() => setMobileOpen(false)}
                className="flex min-w-0 items-center gap-2 rounded-lg border border-kb-warning/35 bg-kb-card px-2.5 py-2 text-xs font-medium text-kb-warning"
              >
                <FlaskConical className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Demo Sandbox</span>
              </Link>
              {user?.role === 'admin' && (
                <Link
                  href="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="flex min-w-0 items-center gap-2 rounded-lg border border-kb-warning/35 bg-kb-card px-2.5 py-2 text-xs font-medium text-kb-warning"
                >
                  <Shield className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Admin Panel</span>
                </Link>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-kb-border pt-3">
              {user ? (
                <>
                  <div className="text-xs">
                    <p className="font-semibold text-kb-text">{user.name}</p>
                    <p className="text-[11px] text-kb-muted">{user.role}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      logout();
                      setMobileOpen(false);
                    }}
                    className="gap-1.5 text-xs"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </Button>
                </>
              ) : (
                <div className="flex w-full gap-2">
                  <Button asChild variant="outline" size="sm" className="flex-1">
                    <Link href="/login" onClick={() => setMobileOpen(false)}>
                      Login
                    </Link>
                  </Button>
                  <Button asChild size="sm" className="flex-1">
                    <Link href="/signup" onClick={() => setMobileOpen(false)}>
                      Sign up
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Command Search Modal */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search cricket matches"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-3 pt-16 backdrop-blur-sm sm:p-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-[calc(100vw-24px)] max-w-xl rounded-2xl border border-kb-border bg-kb-surface p-3 shadow-2xl sm:w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 rounded-xl border border-kb-border bg-kb-card px-3">
              <Search className="h-4 w-4 text-kb-muted shrink-0" />
              <input
                ref={searchInputRef}
                type="search"
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && searchResults.length > 0) {
                    e.preventDefault();
                    setActiveResultIdx((prev) => (prev + 1) % searchResults.length);
                  } else if (e.key === 'ArrowUp' && searchResults.length > 0) {
                    e.preventDefault();
                    setActiveResultIdx((prev) => (prev - 1 + searchResults.length) % searchResults.length);
                  } else if (e.key === 'Enter' && searchResults.length > 0) {
                    e.preventDefault();
                    const picked = searchResults[activeResultIdx] ?? searchResults[0];
                    setSearchOpen(false);
                    setSearchQuery('');
                    router.push(`/matches/${encodeURIComponent(picked.id)}`);
                  }
                }}
                placeholder="Search teams (e.g. IND vs SL, SL vs IND, BBL), series, or venue..."
                aria-label="Search cricket matches"
                aria-autocomplete="list"
                className="h-11 w-full bg-transparent text-sm text-kb-text placeholder:text-kb-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
              />
              {searchLoading && (
                <span className="text-[11px] font-medium text-kb-cyan shrink-0">Syncing…</span>
              )}
              {searchQuery && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium text-kb-muted hover:bg-kb-elevated hover:text-kb-text"
                    aria-label="Clear search query"
                  >
                    Clear
                  </button>
                  <span className="h-4 w-px bg-kb-border" aria-hidden="true" />
                </>
              )}
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded p-1 text-kb-muted hover:text-kb-text"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div role="listbox" aria-label="Search results" className="mt-2.5 max-h-80 overflow-y-auto space-y-1 kb-scroll-thin">
              {searchLoading && searchResults.length === 0 ? (
                <p className="py-8 text-center text-xs text-kb-muted">
                  Searching matches across database...
                </p>
              ) : searchError && searchResults.length === 0 ? (
                <div className="py-8 text-center space-y-2">
                  <p className="text-xs text-kb-live">{searchError}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void loadMatchesIndex(true)}
                  >
                    Retry
                  </Button>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="py-7 px-3 text-center space-y-2.5">
                  <p className="text-xs text-kb-muted">
                    No matches match &ldquo;{searchQuery}&rdquo;.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {['IND vs SL', 'SL vs IND', 'Ashes', 'BBL', 'T20', 'Demo'].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          setSearchQuery(sample);
                          searchInputRef.current?.focus();
                        }}
                        className="rounded-full border border-kb-border bg-kb-card px-2.5 py-1 text-[11px] font-medium text-kb-cyan hover:border-kb-cyan/60 hover:bg-kb-elevated"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                searchResults.map((m, idx) => {
                  const scoreA = getTeamScoreLine(m, m.teamA);
                  const scoreB = getTeamScoreLine(m, m.teamB);
                  const scoreText =
                    scoreA || scoreB
                      ? `${scoreA ? `${scoreA.runs}/${scoreA.wickets}` : '--'} vs ${scoreB ? `${scoreB.runs}/${scoreB.wickets}` : '--'}`
                      : formatLifecycleStatusText(m);
                  const isActive = idx === activeResultIdx;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveResultIdx(idx)}
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery('');
                        router.push(`/matches/${encodeURIComponent(m.id)}`);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                        isActive
                          ? 'border-kb-cyan/60 bg-kb-elevated'
                          : 'border-transparent hover:border-kb-border hover:bg-kb-card',
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamBadge name={m.teamA} logoUrl={m.teamALogo} size="sm" />
                        <TeamBadge name={m.teamB} logoUrl={m.teamBLogo} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-kb-text truncate">
                            {m.teamA} vs {m.teamB}
                            {m.matchNumberLabel ? (
                              <span className="ml-1.5 text-[10px] font-normal text-kb-muted">
                                • {m.matchNumberLabel}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-kb-muted truncate">
                            {scoreText}
                            {m.seriesName ? ` • ${m.seriesName}` : ''}
                          </p>
                        </div>
                      </div>
                      <Badge
                        variant={
                          m.source === 'DEMO'
                            ? 'warning'
                            : m.status === 'LIVE'
                              ? 'live'
                              : m.status === 'DELAYED' || m.status === 'POSTPONED'
                                ? 'warning'
                                : m.status === 'UPCOMING'
                                  ? 'info'
                                  : 'muted'
                        }
                        className="shrink-0"
                      >
                        {m.source === 'DEMO' ? 'DEMO' : m.status}
                      </Badge>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
