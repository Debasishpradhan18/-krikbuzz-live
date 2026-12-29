import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma, withDbRetry } from '../../config/db.js';
import { env } from '../../config/env.js';
import {
  isMatchPastExpectedCompletion,
  isScheduledStartOverdue,
  parseProviderUtcDate,
} from '../../utils/dateTime.js';
import { wsHub } from '../../websocket/wsHub.js';
import { invalidateLeaderboardCache } from '../leaderboard/leaderboardService.js';
import { buildMatchSnapshot, invalidateMatchCache } from '../match/matchService.js';
import {
  calculateOversString,
  calculatePredictionPoints,
  calculateRequiredRunRate,
  calculateRunRate,
  classifyPredictionBucket,
  fromPrismaBucket,
  toPrismaBucket,
} from '../simulator/cricketRules.js';
import { CommittedBallEvent, ScoreAfterDelivery } from '../simulator/matchEngine.js';
import { resolveConfiguredProvider, resolveConfiguredProviders } from './providerFactory.js';
import {
  CricketDataProvider,
  MatchLifecycleStatus,
  NormalizedBallEvent,
  NormalizedInningsSnapshot,
  NormalizedLiveMatch,
  canonicalPlayerKey,
  canonicalPlayerName,
  isTerminalLifecycleStatus,
  redactProviderSecrets,
  sanitizeNonNeg,
} from './types.js';

export type CricketProviderName = 'cricketdata' | 'apish' | 'sportmonks';

export type CricketPollMode =
  | 'live'
  | 'stumps_idle'
  | 'conserve'
  | 'idle'
  | 'paused_quota'
  | 'demo_only';

export interface ProviderHealthStatus {
  name: CricketProviderName;
  configured: boolean;
  available: boolean;
  quotaExhausted: boolean;
  isUnauthorized: boolean;
  rateLimited: boolean;
  rateLimitedUntil: string | null;
  pollMode: CricketPollMode;
  hitsUsedToday: number;
  dailyHitLimit: number | null;
  providerHitsToday: number | null;
  providerHitsLimit: number | null;
  creditsRemaining: number | null;
  creditsTotalLimit: number | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface CricketIngestionStatus {
  providerConfigured: boolean;
  providerName: string | null;
  activeProvider: string | null;
  fallbackActive: boolean;
  fallbackReason: string | null;
  mode: 'demo_only' | 'real_api_with_demo_sandbox';
  autoSimulatorEnabled: boolean;
  quotaExhausted: boolean;
  pollMode: CricketPollMode;
  hitsUsedToday: number;
  dailyHitLimit: number;
  providerHitsToday: number | null;
  providerHitsLimit: number | null;
  creditsRemaining: number | null;
  creditsTotalLimit: number | null;
  lastSyncedAt: string | null;
  lastSyncDurationMs?: number | null;
  lastError: string | null;
  liveMatchesCount: number;
  pollIntervals?: {
    activeViewerMs: number;
    backgroundLiveMs: number;
    stumpsMs: number;
    idleMs: number;
  };
  providers: ProviderHealthStatus[];
}

interface ProviderRuntimeState {
  provider: CricketProviderName;
  dateUtc: string;
  hitsUsedToday: number;
  providerHitsToday: number | null;
  providerHitsLimit: number | null;
  creditsRemaining: number | null;
  creditsTotalLimit: number | null;
  lastStatus: number | null;
  rateLimitedUntil: string | null;
  isUnauthorized: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

const TEAM_ABBR_MAP: Record<string, string> = {
  sa: 'south africa',
  rsa: 'south africa',
  eng: 'england',
  aus: 'australia',
  nz: 'new zealand',
  ind: 'india',
  pak: 'pakistan',
  sl: 'sri lanka',
  wi: 'west indies',
  ban: 'bangladesh',
  afg: 'afghanistan',
  ire: 'ireland',
  zim: 'zimbabwe',
  ned: 'netherlands',
  sco: 'scotland',
  nam: 'namibia',
  uae: 'united arab emirates',
  usa: 'united states',
  sys: 'sydney sixers',
  brh: 'brisbane heat',
  mls: 'melbourne stars',
  mlr: 'melbourne renegades',
  prs: 'perth scorchers',
  ads: 'adelaide strikers',
  hbh: 'hobart hurricanes',
  syt: 'sydney thunder',
};

function normalizeTeamName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return TEAM_ABBR_MAP[cleaned] ?? cleaned;
}

function canonicalTeamPair(teamA: string, teamB: string): string {
  return [normalizeTeamName(teamA), normalizeTeamName(teamB)].sort().join('::');
}

function canonicalFormat(matchType: string): string {
  const up = (matchType || '').toUpperCase().trim();
  if (up.includes('T20') || up === 'IT20') return 'T20';
  if (up.includes('ODI') || up.includes('LIST A')) return 'ODI';
  if (up.includes('TEST') || up.includes('FIRST CLASS') || up.includes('FC')) return 'TEST';
  if (up.includes('T10')) return 'T10';
  return up || 'MATCH';
}

function parseProviderErrorStatus(err: unknown): {
  status: number | null;
  message: string;
  isDbError: boolean;
} {
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'External cricket API error');
  if (/prisma\.|Can't reach database server|P1\d{3}|neon\.tech/i.test(rawMessage)) {
    return {
      status: null,
      message: 'Temporary database connectivity interruption during sync; retrying automatically.',
      isDbError: true,
    };
  }
  const message = redactProviderSecrets(rawMessage, [
    env.CRICKET_API_KEY ?? '',
    env.APISH_API_KEY ?? '',
    env.SPORTMONKS_API_TOKEN ?? '',
  ]);

  if (
    err &&
    typeof err === 'object' &&
    'httpStatus' in err &&
    typeof (err as { httpStatus: unknown }).httpStatus === 'number'
  ) {
    return { status: (err as { httpStatus: number }).httpStatus, message, isDbError: false };
  }

  const httpMatch = message.match(/\bHTTP\s+(401|402|403|404|429|500|502|503|504)\b/i);
  if (httpMatch) {
    return { status: Number.parseInt(httpMatch[1], 10), message, isDbError: false };
  }

  return { status: null, message, isDbError: false };
}

class CricketIngestionService {
  private static readonly IDLE_POLL_INTERVAL_MS = 15 * 60_000;
  private static readonly STUMPS_POLL_INTERVAL_MS = 10 * 60_000;
  private static readonly CONSERVE_POLL_INTERVAL_MS = 3 * 60_000;
  private static readonly FULL_DISCOVERY_INTERVAL_MS = 10 * 60_000;
  private static readonly CRICKETDATA_SCORECARD_COOLDOWN_MS = 180_000;
  private static readonly APISH_DETAIL_COOLDOWN_MS = 180_000;
  private static readonly HOT_VIEWER_POLL_INTERVAL_MS = 14_000;
  private static readonly HOT_VIEWER_CREDIT_FLOOR = 140;
  private static readonly HOT_VIEWER_FULL_CARD_COOLDOWN_MS = 45_000;
  private static readonly APISH_EMERGENCY_CREDIT_FLOOR = 15;
  private static readonly APISH_FORCE_CREDIT_FLOOR = 3;
  private static readonly APISH_DETAIL_CREDIT_FLOOR = 140;

  private readonly providerStates = new Map<CricketProviderName, ProviderRuntimeState>();
  private readonly externalPlayerCache = new Map<string, string>();
  private activeProviderName: CricketProviderName | null = null;
  private fallbackActive = false;
  private fallbackReason: string | null = null;
  private lastSyncedAt: string | null = null;
  private lastSyncDurationMs: number | null = null;
  private lastError: string | null = null;
  private liveMatchesCount = 0;
  private hasActiveLivePlay = false;
  private quotaHydrated = false;
  private lastFullDiscoveryAt = 0;
  private readonly liveScorecardFetchedAt = new Map<string, number>();
  private readonly lastMatchSignature = new Map<string, string>();
  private readonly pausedMatchIds = new Set<string>();
  private readonly scorecardInFlight = new Map<string, Promise<boolean>>();
  private readonly scorecardAttemptedAt = new Map<string, number>();
  private syncInFlight: Promise<{ synced: number; skipped: boolean; reason?: string }> | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private viewerPollTimer: NodeJS.Timeout | null = null;
  private viewerSyncInFlight = false;
  private isShuttingDown = false;

  private getOrInitState(providerName: CricketProviderName): ProviderRuntimeState {
    const today = new Date().toISOString().slice(0, 10);
    let state = this.providerStates.get(providerName);
    if (!state) {
      state = {
        provider: providerName,
        dateUtc: today,
        hitsUsedToday: 0,
        providerHitsToday: null,
        providerHitsLimit: null,
        creditsRemaining: null,
        creditsTotalLimit: null,
        lastStatus: null,
        rateLimitedUntil: null,
        isUnauthorized: false,
        lastSyncedAt: null,
        lastError: null,
      };
      this.providerStates.set(providerName, state);
    } else if (state.dateUtc !== today) {
      state.dateUtc = today;
      state.hitsUsedToday = 0;
      state.providerHitsToday = null;
      if (!state.isUnauthorized) {
        state.lastError = null;
      }
    }
    return state;
  }

  private getEffectiveCricketDataUsed(state: ProviderRuntimeState): number {
    return Math.max(state.hitsUsedToday, state.providerHitsToday ?? 0);
  }

  private getEffectiveCricketDataLimit(state: ProviderRuntimeState): number {
    return Math.min(
      env.CRICKET_DAILY_HIT_LIMIT,
      state.providerHitsLimit ?? env.CRICKET_DAILY_HIT_LIMIT,
    );
  }

  private isApishCreditExhausted(state: ProviderRuntimeState, force = false): boolean {
    const floor = force
      ? CricketIngestionService.APISH_FORCE_CREDIT_FLOOR
      : CricketIngestionService.APISH_EMERGENCY_CREDIT_FLOOR;

    if (state.creditsRemaining !== null && state.creditsRemaining <= floor) {
      return true;
    }

    if (!force && state.creditsTotalLimit !== null && state.creditsRemaining !== null) {
      const spent = Math.max(0, state.creditsTotalLimit - state.creditsRemaining);
      if (spent >= env.APISH_MONTHLY_CREDIT_LIMIT) {
        return true;
      }
    }

    return state.lastStatus === 402;
  }

  private isProviderExhausted(
    providerName: CricketProviderName,
    state: ProviderRuntimeState,
    force = false,
  ): boolean {
    if (providerName === 'cricketdata') {
      return (
        this.getEffectiveCricketDataUsed(state) >=
        this.getEffectiveCricketDataLimit(state)
      );
    }
    if (providerName === 'apish') {
      return this.isApishCreditExhausted(state, force);
    }
    return state.lastStatus === 402;
  }

  private buildQuotaExhaustedMessage(
    providerName: CricketProviderName,
    state: ProviderRuntimeState,
  ): string {
    if (providerName === 'apish') {
      const rem = state.creditsRemaining ?? 0;
      const total = state.creditsTotalLimit ?? env.APISH_MONTHLY_CREDIT_LIMIT;
      return `API.SH credit ceiling reached (${rem} credits remaining of ${total}; configured safety budget ${env.APISH_MONTHLY_CREDIT_LIMIT}). Live polling paused to preserve credits.`;
    }
    const used = this.getEffectiveCricketDataUsed(state);
    const budget = this.getEffectiveCricketDataLimit(state);
    const providerInfo =
      state.providerHitsToday !== null && state.providerHitsLimit !== null
        ? `; provider reported ${state.providerHitsToday}/${state.providerHitsLimit} hits today`
        : '';
    return `Daily CricketData.org API limit reached (${used}/${budget} configured budget${providerInfo}). Live score polling is paused until daily UTC reset.`;
  }

  private checkProviderEligibility(
    provider: CricketDataProvider,
    options?: { force?: boolean },
  ): { eligible: boolean; reason?: string } {
    const state = this.getOrInitState(provider.name);

    if (!provider.isConfigured()) {
      return { eligible: false, reason: `${provider.name} credentials not configured` };
    }

    if (state.isUnauthorized) {
      return {
        eligible: false,
        reason: state.lastError || `${provider.name} authentication rejected (HTTP 401/403)`,
      };
    }

    if (state.rateLimitedUntil && new Date(state.rateLimitedUntil).getTime() > Date.now()) {
      return {
        eligible: false,
        reason: state.lastError || `${provider.name} temporarily rate-limited until ${state.rateLimitedUntil}`,
      };
    }

    if (provider.name === 'cricketdata') {
      const providerHardCapReached =
        state.providerHitsLimit !== null &&
        (state.providerHitsToday ?? 0) >= state.providerHitsLimit;
      const budgetReached = this.isProviderExhausted('cricketdata', state);
      if (providerHardCapReached || (!options?.force && budgetReached)) {
        return {
          eligible: false,
          reason: this.buildQuotaExhaustedMessage('cricketdata', state),
        };
      }
      // Also prevent force sync on cricketdata when force requested over another available fallback
      if (options?.force && budgetReached) {
        return {
          eligible: false,
          reason: this.buildQuotaExhaustedMessage('cricketdata', state),
        };
      }
    } else if (this.isProviderExhausted(provider.name, state, options?.force)) {
      return {
        eligible: false,
        reason: this.buildQuotaExhaustedMessage(provider.name, state),
      };
    }

    return { eligible: true };
  }

  private getProviderPollMode(
    provider: CricketDataProvider | null,
    state?: ProviderRuntimeState,
  ): CricketPollMode {
    if (!provider || !state) return 'demo_only';
    if (
      state.isUnauthorized ||
      this.isProviderExhausted(provider.name, state) ||
      (state.rateLimitedUntil && new Date(state.rateLimitedUntil).getTime() > Date.now())
    ) {
      return 'paused_quota';
    }
    if (this.liveMatchesCount === 0) return 'idle';
    if (!this.hasActiveLivePlay) return 'stumps_idle';
    if (provider.name === 'apish') {
      if (
        state.creditsRemaining !== null &&
        state.creditsTotalLimit !== null &&
        state.creditsTotalLimit - state.creditsRemaining >= env.APISH_MONTHLY_CREDIT_LIMIT - 120
      ) {
        return 'conserve';
      }
      return 'live';
    }
    const remaining = Math.max(
      0,
      this.getEffectiveCricketDataLimit(state) - this.getEffectiveCricketDataUsed(state),
    );
    return remaining < 30 ? 'conserve' : 'live';
  }

  private resolveActiveCandidates(
    providerOverride?: CricketDataProvider | null,
    providersOverride?: CricketDataProvider[],
  ): CricketDataProvider[] {
    if (providersOverride) return providersOverride;
    if (providerOverride === null) return [];
    if (providerOverride !== undefined) return [providerOverride];
    return resolveConfiguredProviders();
  }

  private selectBestProvider(
    candidates: CricketDataProvider[],
    options?: { force?: boolean },
  ): {
    selected: CricketDataProvider | null;
    fallbackActive: boolean;
    fallbackReason: string | null;
    blockedReason: string | null;
  } {
    if (candidates.length === 0) {
      return {
        selected: null,
        fallbackActive: false,
        fallbackReason: null,
        blockedReason: 'No external cricket API provider is configured',
      };
    }

    let primaryReason: string | null = null;
    const blockedReasons: string[] = [];
    for (let idx = 0; idx < candidates.length; idx++) {
      const candidate = candidates[idx];
      const check = this.checkProviderEligibility(candidate, options);
      if (check.eligible) {
        const isFallback = idx > 0 && primaryReason !== null;
        return {
          selected: candidate,
          fallbackActive: isFallback,
          fallbackReason: isFallback
            ? `Primary provider unavailable (${primaryReason}); automatically using ${candidate.name}.`
            : null,
          blockedReason: null,
        };
      }
      const r = check.reason ?? `${candidate.name} unavailable`;
      blockedReasons.push(r);
      if (idx === 0) {
        primaryReason = r;
      }
    }

    return {
      selected: null,
      fallbackActive: false,
      fallbackReason: null,
      blockedReason:
        blockedReasons.join(' | ') ||
        'All configured cricket providers are currently unavailable or exhausted',
    };
  }

  public async hydrateQuotaStateFromDb(
    providerOverride?: CricketDataProvider | null,
    providersOverride?: CricketDataProvider[],
  ): Promise<void> {
    const candidates = this.resolveActiveCandidates(providerOverride, providersOverride);
    if (candidates.length === 0) {
      this.quotaHydrated = true;
      return;
    }

    const today = new Date().toISOString().slice(0, 10);

    for (const provider of candidates) {
      const state = this.getOrInitState(provider.name);

      if (typeof prisma.cricketQuotaState?.findUnique === 'function') {
        try {
          const saved = await prisma.cricketQuotaState.findUnique({
            where: { provider: provider.name },
          });

          if (saved) {
            if (
              saved.lastSyncedAt &&
              (!this.lastSyncedAt || saved.lastSyncedAt.toISOString() > this.lastSyncedAt)
            ) {
              this.lastSyncedAt = saved.lastSyncedAt.toISOString();
            }
            if (
              saved.lastSyncedAt &&
              (!state.lastSyncedAt || saved.lastSyncedAt.toISOString() > state.lastSyncedAt)
            ) {
              state.lastSyncedAt = saved.lastSyncedAt.toISOString();
            }

            if (saved.creditsRemaining !== null && saved.creditsRemaining !== undefined) {
              state.creditsRemaining = saved.creditsRemaining;
            }
            if (saved.creditsTotalLimit !== null && saved.creditsTotalLimit !== undefined) {
              state.creditsTotalLimit = saved.creditsTotalLimit;
            }
            if (saved.lastStatus !== null && saved.lastStatus !== undefined) {
              state.lastStatus = saved.lastStatus;
            }
            if (saved.isUnauthorized) {
              state.isUnauthorized = true;
            }
            if (saved.rateLimitedUntil && saved.rateLimitedUntil.getTime() > Date.now()) {
              state.rateLimitedUntil = saved.rateLimitedUntil.toISOString();
            }

            if (saved.dateUtc === today) {
              state.hitsUsedToday = Math.max(state.hitsUsedToday, saved.hitsUsedToday);
              if (saved.providerHitsToday !== null && saved.providerHitsToday !== undefined) {
                state.providerHitsToday = Math.max(
                  state.providerHitsToday ?? 0,
                  saved.providerHitsToday,
                );
              }
              if (saved.providerHitsLimit !== null && saved.providerHitsLimit !== undefined) {
                state.providerHitsLimit = saved.providerHitsLimit;
              }
              const safeSavedError =
                saved.lastError && /prisma\.|Can't reach database server|neon\.tech/i.test(saved.lastError)
                  ? null
                  : saved.lastError;
              state.lastError = this.isProviderExhausted(provider.name, state)
                ? safeSavedError || this.buildQuotaExhaustedMessage(provider.name, state)
                : state.isUnauthorized
                  ? safeSavedError
                  : null;
            }
          }
        } catch {
          // Non-fatal if DB unavailable during bootstrap
        }
      }

      // Sync free /v1/account balance once during startup hydration (0 credits)
      if (
        env.NODE_ENV !== 'test' &&
        provider.fetchAccountBalance &&
        provider.isConfigured() &&
        !state.isUnauthorized
      ) {
        try {
          const bal = await provider.fetchAccountBalance();
          if (bal.creditsRemaining !== null) {
            state.creditsRemaining = bal.creditsRemaining;
          }
          if (bal.creditsTotalLimit !== null) {
            state.creditsTotalLimit = bal.creditsTotalLimit;
          }
          if (bal.todaySpend !== null && provider.name === 'apish') {
            state.hitsUsedToday = Math.max(state.hitsUsedToday, bal.todaySpend);
          }
          state.lastStatus = 200;
          await this.persistQuotaStateToDb(provider.name);
        } catch (err) {
          const parsed = parseProviderErrorStatus(err);
          state.lastStatus = parsed.status;
          if (parsed.status === 401 || parsed.status === 403) {
            state.isUnauthorized = true;
            state.lastError = parsed.message;
            await this.persistQuotaStateToDb(provider.name);
          }
        }
      }
    }

    const selection = this.selectBestProvider(candidates);
    this.activeProviderName = selection.selected?.name ?? null;
    this.fallbackActive = selection.fallbackActive;
    this.fallbackReason = selection.fallbackReason;
    if (!selection.selected && selection.blockedReason) {
      this.lastError = selection.blockedReason;
    }

    this.quotaHydrated = true;
  }

  private async persistQuotaStateToDb(providerName: CricketProviderName): Promise<void> {
    if (typeof prisma.cricketQuotaState?.upsert !== 'function') return;
    const state = this.getOrInitState(providerName);
    try {
      await prisma.cricketQuotaState.upsert({
        where: { provider: providerName },
        update: {
          dateUtc: state.dateUtc,
          hitsUsedToday: state.hitsUsedToday,
          providerHitsToday: state.providerHitsToday,
          providerHitsLimit: state.providerHitsLimit,
          creditsRemaining: state.creditsRemaining,
          creditsTotalLimit: state.creditsTotalLimit,
          lastStatus: state.lastStatus,
          rateLimitedUntil: state.rateLimitedUntil ? new Date(state.rateLimitedUntil) : null,
          isUnauthorized: state.isUnauthorized,
          lastSyncedAt: state.lastSyncedAt ? new Date(state.lastSyncedAt) : null,
          lastError: state.lastError,
        },
        create: {
          provider: providerName,
          dateUtc: state.dateUtc,
          hitsUsedToday: state.hitsUsedToday,
          providerHitsToday: state.providerHitsToday,
          providerHitsLimit: state.providerHitsLimit,
          creditsRemaining: state.creditsRemaining,
          creditsTotalLimit: state.creditsTotalLimit,
          lastStatus: state.lastStatus,
          rateLimitedUntil: state.rateLimitedUntil ? new Date(state.rateLimitedUntil) : null,
          isUnauthorized: state.isUnauthorized,
          lastSyncedAt: state.lastSyncedAt ? new Date(state.lastSyncedAt) : null,
          lastError: state.lastError,
        },
      });
    } catch {
      // Non-fatal
    }
  }

  public getStatus(
    providerOverride?: CricketDataProvider | null,
    providersOverride?: CricketDataProvider[],
  ): CricketIngestionStatus {
    const candidates = this.resolveActiveCandidates(providerOverride, providersOverride);
    for (const p of candidates) {
      this.getOrInitState(p.name);
    }

    const selection = this.selectBestProvider(candidates);
    const active = selection.selected ?? candidates[0] ?? null;
    const activeState = active ? this.getOrInitState(active.name) : null;

    const providerStatuses: ProviderHealthStatus[] = candidates.map((p) => {
      const st = this.getOrInitState(p.name);
      const exhausted = this.isProviderExhausted(p.name, st);
      const rateLimited = Boolean(
        st.rateLimitedUntil && new Date(st.rateLimitedUntil).getTime() > Date.now(),
      );
      const available = p.isConfigured() && !st.isUnauthorized && !exhausted && !rateLimited;
      return {
        name: p.name,
        configured: p.isConfigured(),
        available,
        quotaExhausted: exhausted,
        isUnauthorized: st.isUnauthorized,
        rateLimited,
        rateLimitedUntil: st.rateLimitedUntil,
        pollMode: this.getProviderPollMode(p, st),
        hitsUsedToday: st.hitsUsedToday,
        dailyHitLimit: p.name === 'cricketdata' ? env.CRICKET_DAILY_HIT_LIMIT : null,
        providerHitsToday: st.providerHitsToday,
        providerHitsLimit: st.providerHitsLimit,
        creditsRemaining: st.creditsRemaining,
        creditsTotalLimit: st.creditsTotalLimit,
        lastSyncedAt: st.lastSyncedAt,
        lastError: st.lastError,
      };
    });

    const quotaExhausted =
      candidates.length > 0 && selection.selected === null && Boolean(selection.blockedReason);
    const effectiveLastError = quotaExhausted
      ? selection.blockedReason || activeState?.lastError || this.lastError
      : this.lastError || activeState?.lastError || null;

    return {
      providerConfigured: candidates.length > 0,
      providerName: selection.selected?.name ?? active?.name ?? null,
      activeProvider: selection.selected?.name ?? null,
      fallbackActive: selection.fallbackActive,
      fallbackReason: selection.fallbackReason,
      mode: candidates.length > 0 ? 'real_api_with_demo_sandbox' : 'demo_only',
      autoSimulatorEnabled: !env.DISABLE_AUTO_SIMULATOR,
      quotaExhausted,
      pollMode: selection.selected
        ? this.getProviderPollMode(selection.selected, this.getOrInitState(selection.selected.name))
        : candidates.length > 0
          ? 'paused_quota'
          : 'demo_only',
      hitsUsedToday: activeState?.hitsUsedToday ?? 0,
      dailyHitLimit:
        active?.name === 'cricketdata'
          ? env.CRICKET_DAILY_HIT_LIMIT
          : env.APISH_MONTHLY_CREDIT_LIMIT,
      providerHitsToday: activeState?.providerHitsToday ?? null,
      providerHitsLimit: activeState?.providerHitsLimit ?? null,
      creditsRemaining: activeState?.creditsRemaining ?? null,
      creditsTotalLimit: activeState?.creditsTotalLimit ?? null,
      lastSyncedAt: this.lastSyncedAt ?? activeState?.lastSyncedAt ?? null,
      lastSyncDurationMs: this.lastSyncDurationMs,
      lastError: effectiveLastError,
      liveMatchesCount: this.liveMatchesCount,
      pollIntervals: {
        activeViewerMs: CricketIngestionService.HOT_VIEWER_POLL_INTERVAL_MS,
        backgroundLiveMs: Math.max(45_000, env.APISH_POLL_INTERVAL_MS),
        stumpsMs: CricketIngestionService.STUMPS_POLL_INTERVAL_MS,
        idleMs: CricketIngestionService.IDLE_POLL_INTERVAL_MS,
      },
      providers: providerStatuses,
    };
  }

  public async syncLiveMatches(options?: {
    force?: boolean;
    forceFullDiscovery?: boolean;
    includeScorecard?: boolean;
    providerOverride?: CricketDataProvider | null;
    providersOverride?: CricketDataProvider[];
  }): Promise<{ synced: number; skipped: boolean; reason?: string }> {
    if (this.syncInFlight) {
      return this.syncInFlight;
    }

    this.syncInFlight = this.executeSync(options).finally(() => {
      this.syncInFlight = null;
    });
    return this.syncInFlight;
  }

  private async executeSync(options?: {
    force?: boolean;
    forceFullDiscovery?: boolean;
    includeScorecard?: boolean;
    providerOverride?: CricketDataProvider | null;
    providersOverride?: CricketDataProvider[];
  }): Promise<{ synced: number; skipped: boolean; reason?: string }> {
    const candidates = this.resolveActiveCandidates(
      options?.providerOverride,
      options?.providersOverride,
    );

    if (candidates.length === 0) {
      return {
        synced: 0,
        skipped: true,
        reason: 'No external cricket API provider is configured',
      };
    }

    if (!this.quotaHydrated || options?.providerOverride !== undefined || options?.providersOverride !== undefined) {
      await this.hydrateQuotaStateFromDb(options?.providerOverride, options?.providersOverride);
    }

    const attempted = new Set<CricketProviderName>();
    let lastFailureReason: string | null = null;

    while (attempted.size < candidates.length) {
      const remainingCandidates = candidates.filter((c) => !attempted.has(c.name));
      const selection = this.selectBestProvider(remainingCandidates, { force: options?.force });

      if (!selection.selected) {
        const reason = lastFailureReason || selection.blockedReason || 'All cricket providers unavailable';
        this.activeProviderName = null;
        this.lastError = reason;
        return {
          synced: 0,
          skipped: true,
          reason,
        };
      }

      const provider = selection.selected;
      attempted.add(provider.name);
      const state = this.getOrInitState(provider.name);

      // Recompute fallback flag relative to primary index 0
      const primary = candidates[0];
      const primaryCheck = this.checkProviderEligibility(primary, { force: options?.force });
      const isFallback = provider.name !== primary.name;
      this.activeProviderName = provider.name;
      this.fallbackActive = isFallback;
      this.fallbackReason = isFallback
        ? `Primary provider ${primary.name} unavailable (${primaryCheck.reason}); automatically using ${provider.name}.`
        : null;

      try {
        const syncRes = await this.syncWithSingleProvider(provider, state, options);
        return syncRes;
      } catch (err) {
        const parsed = parseProviderErrorStatus(err);
        if (parsed.isDbError) {
          this.lastError = parsed.message;
          console.warn(`[CricketIngestion] ${parsed.message}`);
          return { synced: 0, skipped: false, reason: parsed.message };
        }
        state.lastStatus = parsed.status;
        state.lastError = parsed.message;

        if (
          parsed.status === 401 ||
          parsed.status === 403 ||
          /invalid api key|unauthorized/i.test(parsed.message)
        ) {
          state.isUnauthorized = true;
          state.rateLimitedUntil = new Date(Date.now() + 15 * 60_000).toISOString();
        } else if (parsed.status === 402 || /quota|credit|limit reached/i.test(parsed.message)) {
          if (provider.name === 'apish') {
            state.creditsRemaining = 0;
          } else {
            state.hitsUsedToday = this.getEffectiveCricketDataLimit(state);
          }
        } else if (
          parsed.status === 429 ||
          parsed.status === 500 ||
          parsed.status === 502 ||
          parsed.status === 503 ||
          parsed.status === 504
        ) {
          const backoffMs = parsed.status === 429 ? 5 * 60_000 : 3 * 60_000;
          state.rateLimitedUntil = new Date(Date.now() + backoffMs).toISOString();
        }

        await this.persistQuotaStateToDb(provider.name);
        lastFailureReason = parsed.message;
        this.lastError = parsed.message;
        console.error(`[CricketIngestion] Provider '${provider.name}' failed:`, parsed.message);

        // If caller explicitly overrode to a single provider, do not fall back
        if (options?.providerOverride !== undefined) {
          return { synced: 0, skipped: false, reason: parsed.message };
        }
      }
    }

    return {
      synced: 0,
      skipped: false,
      reason: lastFailureReason || 'External cricket API sync failed across all configured providers',
    };
  }

  private async syncWithSingleProvider(
    provider: CricketDataProvider,
    state: ProviderRuntimeState,
    options?: {
      force?: boolean;
      forceFullDiscovery?: boolean;
      includeScorecard?: boolean;
    },
  ): Promise<{ synced: number; skipped: boolean; reason?: string }> {
    const syncStartMs = performance.now();
    const nowMs = Date.now();
    const existingRows =
      typeof prisma.match?.findMany === 'function'
        ? await prisma.match.findMany({
            where: { source: 'LIVE_API' },
            orderBy: [{ createdAt: 'asc' }],
            select: {
              id: true,
              teamA: true,
              teamB: true,
              status: true,
              matchType: true,
              matchNumberLabel: true,
              scheduledStartAt: true,
              scheduledEndAt: true,
              provider: true,
              externalMatchId: true,
              providerIds: true,
              currentCycleId: true,
              teamALogo: true,
              playingXi: true,
              fieldSources: true,
              lastSyncedAt: true,
            },
          })
        : [];
    const existingRealCount = existingRows.length;
    const existingById = new Map(existingRows.map((r) => [r.id, r]));

    const nowDate = new Date(nowMs);
    const hasOverdueUpcomingInDb = existingRows.some((r) => {
      if (r.status !== 'UPCOMING') return false;
      const inferredStart = parseProviderUtcDate(r.scheduledStartAt, null, nowDate);
      return isScheduledStartOverdue(inferredStart, nowMs, 10 * 60_000) ||
        (r.lastSyncedAt ? nowMs - r.lastSyncedAt.getTime() > 4 * 60 * 60_000 : false);
    });
    const hasActiveDbMatches = existingRows.some(
      (r) => r.status === 'LIVE' || r.status === 'DELAYED',
    );

    const shouldDiscoverAll =
      options?.forceFullDiscovery === true ||
      options?.force === true ||
      existingRealCount === 0 ||
      hasOverdueUpcomingInDb ||
      nowMs - this.lastFullDiscoveryAt >= CricketIngestionService.FULL_DISCOVERY_INTERVAL_MS;

    let remainingBudget = 100;
    if (provider.name === 'cricketdata') {
      const hardCap = state.providerHitsLimit ?? env.CRICKET_DAILY_HIT_LIMIT;
      const effectiveCap = options?.force
        ? Math.max(this.getEffectiveCricketDataLimit(state), hardCap - 1)
        : this.getEffectiveCricketDataLimit(state);
      remainingBudget = Math.max(0, effectiveCap - this.getEffectiveCricketDataUsed(state));
    } else if (provider.name === 'apish') {
      const avail =
        state.creditsRemaining !== null
          ? Math.max(
              0,
              state.creditsRemaining -
                (options?.force
                  ? CricketIngestionService.APISH_FORCE_CREDIT_FLOOR
                  : CricketIngestionService.APISH_EMERGENCY_CREDIT_FLOOR),
            )
          : env.APISH_MONTHLY_CREDIT_LIMIT;
      remainingBudget = avail;
    }

    const useLowCostScoreFeed =
      !shouldDiscoverAll &&
      existingRealCount > 0 &&
      typeof provider.fetchLiveScoreUpdates === 'function';

    let listRes = useLowCostScoreFeed
      ? await provider.fetchLiveScoreUpdates!()
      : await provider.fetchCurrentMatches({
          remainingDailyBudget: remainingBudget,
          includeUpcoming:
            provider.name === 'apish' &&
            shouldDiscoverAll &&
            ((state.creditsRemaining ?? 999) > 150 || isNaN(Number(state.creditsRemaining)) || existingRealCount === 0),
          includeRecent: provider.name === 'apish' && shouldDiscoverAll,
        });

    state.hitsUsedToday += listRes.hitsConsumed;
    if (listRes.hitsToday !== undefined) state.providerHitsToday = listRes.hitsToday;
    if (listRes.hitsLimit !== undefined) state.providerHitsLimit = listRes.hitsLimit;
    if (provider.name === 'apish' && state.creditsRemaining !== null) {
      state.creditsRemaining = Math.max(0, state.creditsRemaining - listRes.hitsConsumed);
    }
    state.lastStatus = 200;

    // If low-cost live-only poll saw active DB matches disappear (e.g. just finished!), fetch ?status=recent (1 credit) to reconcile
    if (useLowCostScoreFeed && hasActiveDbMatches && provider.name === 'apish') {
      const returnedExtIds = new Set(listRes.matches.map((m) => m.externalMatchId));
      const disappearedActive = existingRows.some((r) => {
        if (r.status !== 'LIVE' && r.status !== 'DELAYED') return false;
        const pMap =
          r.providerIds && typeof r.providerIds === 'object'
            ? (r.providerIds as Record<string, string>)
            : {};
        const apishExt = pMap.apish ?? (r.provider === 'apish' ? r.externalMatchId : null);
        return apishExt ? !returnedExtIds.has(apishExt) : false;
      });
      const canFetchRecent =
        state.creditsRemaining === null ||
        state.creditsRemaining - 2 >= CricketIngestionService.APISH_EMERGENCY_CREDIT_FLOOR;

      if (disappearedActive && canFetchRecent) {
        const reconciledList = await provider.fetchCurrentMatches({
          remainingDailyBudget: remainingBudget - listRes.hitsConsumed,
          includeUpcoming: false,
          includeRecent: true,
        });
        state.hitsUsedToday += reconciledList.hitsConsumed;
        if (state.creditsRemaining !== null) {
          state.creditsRemaining = Math.max(0, state.creditsRemaining - reconciledList.hitsConsumed);
        }
        const mergedMap = new Map<string, NormalizedLiveMatch>();
        for (const rm of reconciledList.matches) mergedMap.set(rm.externalMatchId, rm);
        for (const lm of listRes.matches) mergedMap.set(lm.externalMatchId, lm);
        listRes = {
          matches: Array.from(mergedMap.values()),
          hitsConsumed: listRes.hitsConsumed + reconciledList.hitsConsumed,
          hitsToday: listRes.hitsToday,
          hitsLimit: listRes.hitsLimit,
        };
        this.lastFullDiscoveryAt = nowMs;
      }
    }

    if (shouldDiscoverAll) {
      this.lastFullDiscoveryAt = nowMs;
    }

    // Reconcile stale/overdue non-terminal DB matches from this provider that were absent from list endpoints
    const seenListExtIds = new Set(listRes.matches.map((m) => m.externalMatchId));
    if (provider.fetchQuickMatchSummary && shouldDiscoverAll) {
      const overdueMissing = existingRows
        .filter((r) => {
          if (isTerminalLifecycleStatus(r.status)) return false;
          const pMap =
            r.providerIds && typeof r.providerIds === 'object'
              ? (r.providerIds as Record<string, string>)
              : {};
          const extId =
            pMap[provider.name] ??
            (r.provider === provider.name ? r.externalMatchId : null);
          if (!extId || seenListExtIds.has(extId)) return false;
          const overdueStart = isScheduledStartOverdue(r.scheduledStartAt, nowMs, 15 * 60_000);
          const staleLive =
            (r.status === 'LIVE' || r.status === 'DELAYED') &&
            (!r.lastSyncedAt || nowMs - r.lastSyncedAt.getTime() > 20 * 60_000);
          const staleUpcoming =
            r.status === 'UPCOMING' &&
            (!r.lastSyncedAt || nowMs - r.lastSyncedAt.getTime() > 4 * 60 * 60_000);
          return overdueStart || staleLive || staleUpcoming;
        })
        .slice(0, 3);

      for (const staleRow of overdueMissing) {
        const pMap =
          staleRow.providerIds && typeof staleRow.providerIds === 'object'
            ? (staleRow.providerIds as Record<string, string>)
            : {};
        const extId =
          pMap[provider.name] ??
          (staleRow.provider === provider.name ? staleRow.externalMatchId : null);
        if (!extId) continue;

        const canAffordQuick =
          provider.name === 'apish'
            ? state.creditsRemaining === null ||
              state.creditsRemaining - 1 >= CricketIngestionService.APISH_EMERGENCY_CREDIT_FLOOR
            : this.getEffectiveCricketDataUsed(state) + 1 <= this.getEffectiveCricketDataLimit(state);
        if (!canAffordQuick) break;

        try {
          const quick = await provider.fetchQuickMatchSummary(extId);
          state.hitsUsedToday += quick.hitsConsumed;
          if (provider.name === 'apish' && state.creditsRemaining !== null) {
            state.creditsRemaining = Math.max(0, state.creditsRemaining - quick.hitsConsumed);
          }
          if (quick.match) {
            listRes.matches.push(quick.match);
            seenListExtIds.add(extId);
          }
        } catch {
          // Non-fatal; stale flag check below handles unverified rows honestly
        }
      }
    }

    // Select prioritized matches: active WS-viewed matches first, then actively playing international/league fixtures
    const activeViewerSet = new Set(wsHub.getActiveViewerMatchIds());
    const liveList = listRes.matches
      .filter((m) => m.matchStatus === 'LIVE' || m.matchStatus === 'DELAYED')
      .sort((a, b) => {
        const aViewed = activeViewerSet.has(`live_${a.provider}_${a.externalMatchId}`) ? 0 : 1;
        const bViewed = activeViewerSet.has(`live_${b.provider}_${b.externalMatchId}`) ? 0 : 1;
        if (aViewed !== bViewed) return aViewed - bViewed;
        const aAct = a.isActivelyPlaying !== false ? 0 : 1;
        const bAct = b.isActivelyPlaying !== false ? 0 : 1;
        if (aAct !== bAct) return aAct - bAct;
        const aStarted = a.innings.length > 0 ? 0 : 1;
        const bStarted = b.innings.length > 0 ? 0 : 1;
        if (aStarted !== bStarted) return aStarted - bStarted;
        const major = (m: NormalizedLiveMatch) => {
          const s = `${m.seriesName ?? ''} ${m.matchType}`.toLowerCase();
          return /international|test|odi|t20|big bash|ipl|super smash|tour/.test(s) ? 0 : 1;
        };
        return major(a) - major(b);
      });

    this.liveMatchesCount = liveList.length;
    this.hasActiveLivePlay = liveList.some(
      (m) => m.matchStatus === 'LIVE' && m.isActivelyPlaying !== false,
    );
    this.pausedMatchIds.clear();
    for (const lm of liveList) {
      const mKey = `live_${lm.provider}_${lm.externalMatchId}`;
      if (lm.matchStatus === 'DELAYED' || lm.isActivelyPlaying === false || lm.isBreakOrDelayed) {
        this.pausedMatchIds.add(mKey);
      }
    }

    // Never truncate upcoming/completed lists — keep every lifecycle update from the provider payload
    const upcomingList = listRes.matches.filter(
      (m) => m.matchStatus === 'UPCOMING' || m.matchStatus === 'POSTPONED',
    );
    const terminalList = listRes.matches.filter(
      (m) => m.matchStatus === 'COMPLETED' || m.matchStatus === 'ABANDONED',
    );
    const selectedMatches = [...liveList, ...upcomingList, ...terminalList];

    const detailedMatches: NormalizedLiveMatch[] = [];
    let liveDetailFetches = 0;
    const isInitialBootstrap = state.lastSyncedAt === null;
    const maxDetailsPerCycle = options?.force || options?.includeScorecard || isInitialBootstrap ? 3 : 1;
    const cooldownMs =
      provider.name === 'apish'
        ? CricketIngestionService.APISH_DETAIL_COOLDOWN_MS
        : CricketIngestionService.CRICKETDATA_SCORECARD_COOLDOWN_MS;
    const estimatedDetailCost = provider.name === 'cricketdata' ? 10 : 3;

    const findExistingForSummary = (summary: NormalizedLiveMatch) =>
      existingById.get(`live_${summary.provider}_${summary.externalMatchId}`) ??
      existingRows.find((r) => {
        const pMap =
          r.providerIds && typeof r.providerIds === 'object'
            ? (r.providerIds as Record<string, string>)
            : {};
        return pMap[summary.provider] === summary.externalMatchId;
      });

    // Prioritize matches missing scorecards so top match doesn't starve other live international/franchise fixtures
    const sortedForDetail = selectedMatches
      .filter((s) => s.matchStatus === 'LIVE')
      .map((s) => {
        const cacheKey = `${provider.name}:${s.externalMatchId}`;
        const prevFetch = this.liveScorecardFetchedAt.get(cacheKey) ?? 0;
        const existingMatch = findExistingForSummary(s);
        const fs =
          existingMatch?.fieldSources && typeof existingMatch.fieldSources === 'object'
            ? (existingMatch.fieldSources as Record<string, unknown>)
            : null;
        const missingCard = !fs?.scorecard;
        const isViewed = activeViewerSet.has(`live_${s.provider}_${s.externalMatchId}`) ? 0 : 1;
        return { s, cacheKey, prevFetch, missingCard: missingCard ? 0 : 1, isViewed };
      })
      .sort(
        (a, b) =>
          a.isViewed - b.isViewed ||
          a.missingCard - b.missingCard ||
          a.prevFetch - b.prevFetch,
      );

    const priorityDetailIds = new Set(
      sortedForDetail
        .filter((item) => nowMs - item.prevFetch >= cooldownMs)
        .slice(0, maxDetailsPerCycle)
        .map((item) => item.cacheKey),
    );

    for (const summary of selectedMatches) {
      const cacheKey = `${provider.name}:${summary.externalMatchId}`;
      const prevFetch = this.liveScorecardFetchedAt.get(cacheKey) ?? 0;
      const neverDetailed = prevFetch === 0;
      const cooldownElapsed = nowMs - prevFetch >= cooldownMs;
      const existingMatch = findExistingForSummary(summary);

      const allowDetail =
        provider.name === 'apish'
          ? !this.isProviderExhausted('apish', state, options?.force) &&
            ((state.creditsRemaining ?? 999) > CricketIngestionService.APISH_DETAIL_CREDIT_FLOOR ||
              options?.force === true)
          : options?.includeScorecard === true ||
            this.getEffectiveCricketDataLimit(state) - this.getEffectiveCricketDataUsed(state) >= 35;

      const shouldFetchDetail =
        allowDetail &&
        summary.matchStatus === 'LIVE' &&
        priorityDetailIds.has(cacheKey) &&
        (summary.isActivelyPlaying !== false || neverDetailed) &&
        (provider.name === 'apish' || summary.hasScorecard !== false) &&
        liveDetailFetches < maxDetailsPerCycle &&
        cooldownElapsed;

      if (shouldFetchDetail) {
        const canAfford =
          provider.name === 'apish'
            ? (state.creditsRemaining === null ||
                state.creditsRemaining - estimatedDetailCost >=
                  (options?.force
                    ? CricketIngestionService.APISH_FORCE_CREDIT_FLOOR
                    : CricketIngestionService.APISH_EMERGENCY_CREDIT_FLOOR))
            : this.getEffectiveCricketDataUsed(state) + estimatedDetailCost <=
              this.getEffectiveCricketDataLimit(state);

        if (canAfford) {
          try {
            const needSquads = provider.name === 'apish' && !existingMatch?.playingXi;
            const detailRes = await provider.fetchMatchDetail(summary.externalMatchId, {
              includeSquads: needSquads,
            });
            state.hitsUsedToday += detailRes.hitsConsumed;
            if (detailRes.hitsToday !== undefined) state.providerHitsToday = detailRes.hitsToday;
            if (detailRes.hitsLimit !== undefined) state.providerHitsLimit = detailRes.hitsLimit;
            if (provider.name === 'apish' && state.creditsRemaining !== null) {
              state.creditsRemaining = Math.max(0, state.creditsRemaining - detailRes.hitsConsumed);
            }
            detailedMatches.push(detailRes.match ?? summary);
            liveDetailFetches += 1;
            this.liveScorecardFetchedAt.set(cacheKey, nowMs);
            continue;
          } catch (err) {
            const parsed = parseProviderErrorStatus(err);
            if (parsed.status === 401 || parsed.status === 402 || parsed.status === 403 || parsed.status === 429) {
              throw err;
            }
          }
        }
      }

      // Skip redundant DB re-upserts ONLY when status, text, scores, schedule, and match label all remain identical
      const sig = `${summary.matchStatus}|${summary.statusText}|${summary.scheduledStartAt ?? ''}|${summary.matchNumberLabel ?? ''}|${summary.innings.map((i) => `${i.totalRuns}/${i.totalWickets}@${i.legalBalls}`).join(';')}`;
      if (
        !options?.force &&
        existingMatch?.currentCycleId &&
        this.lastMatchSignature.get(cacheKey) === sig
      ) {
        continue;
      }

      if (
        isTerminalLifecycleStatus(summary.matchStatus) &&
        existingMatch &&
        existingMatch.status === summary.matchStatus &&
        existingMatch.currentCycleId &&
        Boolean(existingMatch.scheduledStartAt || !summary.scheduledStartAt) &&
        Boolean(existingMatch.matchNumberLabel || !summary.matchNumberLabel)
      ) {
        this.lastMatchSignature.set(cacheKey, sig);
        continue;
      }
      if (
        summary.matchStatus === 'UPCOMING' &&
        existingMatch?.status === 'UPCOMING' &&
        existingMatch.currentCycleId &&
        Boolean(existingMatch.scheduledStartAt || !summary.scheduledStartAt) &&
        Boolean(existingMatch.matchNumberLabel || !summary.matchNumberLabel) &&
        (!summary.teamALogo || existingMatch.teamALogo)
      ) {
        this.lastMatchSignature.set(cacheKey, sig);
        continue;
      }

      this.lastMatchSignature.set(cacheKey, sig);
      detailedMatches.push(summary);
    }

    // Also pull authoritative 0-credit balance after API.SH sync
    if (provider.name === 'apish' && provider.fetchAccountBalance && env.NODE_ENV !== 'test') {
      try {
        const bal = await provider.fetchAccountBalance();
        if (bal.creditsRemaining !== null) state.creditsRemaining = bal.creditsRemaining;
        if (bal.creditsTotalLimit !== null) state.creditsTotalLimit = bal.creditsTotalLimit;
        if (bal.todaySpend !== null) {
          state.hitsUsedToday = Math.max(state.hitsUsedToday, bal.todaySpend);
        }
      } catch {
        // Non-fatal
      }
    }

    let synced = 0;
    const syncedMatchIds = new Set<string>();
    for (const match of detailedMatches) {
      const savedId = await this.ingestNormalizedMatch(match, existingRows);
      syncedMatchIds.add(savedId);
      synced += 1;
    }

    // Flag overdue unverified matches honestly without fabricating COMPLETED status
    if (env.NODE_ENV !== 'test' && typeof prisma.match?.updateMany === 'function') {
      const staleIds = existingRows
        .filter((r) => {
          if (isTerminalLifecycleStatus(r.status) || syncedMatchIds.has(r.id)) return false;
          if (seenListExtIds.has(r.externalMatchId ?? '')) return false;
          return (
            isScheduledStartOverdue(r.scheduledStartAt, nowMs, 20 * 60_000) ||
            isMatchPastExpectedCompletion(r.scheduledStartAt, r.scheduledEndAt, r.matchType, nowMs)
          );
        })
        .map((r) => r.id);
      if (staleIds.length > 0) {
        await prisma.match
          .updateMany({
            where: { id: { in: staleIds } },
            data: { staleStatusWarning: true },
          })
          .catch(() => undefined);
      }
    }

    await this.reconcileSafeDuplicateCompletedMatches().catch(() => undefined);

    this.liveMatchesCount = liveList.length;
    this.hasActiveLivePlay = liveList.some((m) => m.isActivelyPlaying !== false);
    const nowIso = new Date().toISOString();
    this.lastSyncDurationMs = Math.round(performance.now() - syncStartMs);
    state.lastSyncedAt = nowIso;
    this.lastSyncedAt = nowIso;
    state.lastError = this.isProviderExhausted(provider.name, state)
      ? this.buildQuotaExhaustedMessage(provider.name, state)
      : null;
    this.lastError = state.lastError;

    await this.persistQuotaStateToDb(provider.name);
    if (env.NODE_ENV !== 'test') {
      console.info(
        `[CricketIngestion] Synced ${synced} matches via '${provider.name}' (${this.liveMatchesCount} live, pollMode=${this.getProviderPollMode(provider, state)})`,
      );
    }
    return { synced, skipped: false };
  }

  /**
   * Lazily backfills individual player batting/bowling scorecards when a user views
   * a LIVE or COMPLETED match or asks the AI Match Assistant about player performance,
   * while remaining strictly single-flight, persisted in PostgreSQL, and credit-guarded.
   */
  public async ensureMatchScorecard(
    matchId: string,
    options?: { providersOverride?: CricketDataProvider[] },
  ): Promise<boolean> {
    if (!matchId || matchId === 'demo') return false;
    if (env.NODE_ENV === 'test' && !options?.providersOverride) return false;

    const existingPromise = this.scorecardInFlight.get(matchId);
    if (existingPromise) return existingPromise;

    const lastAttempt = this.scorecardAttemptedAt.get(matchId) ?? 0;
    if (Date.now() - lastAttempt < 60_000) return false;

    const task = (async (): Promise<boolean> => {
      try {
        if (typeof prisma.match?.findUnique !== 'function') return false;
        const row = await prisma.match.findUnique({
          where: { id: matchId },
          select: {
            id: true,
            teamA: true,
            teamB: true,
            source: true,
            status: true,
            matchType: true,
            provider: true,
            externalMatchId: true,
            providerIds: true,
            currentCycleId: true,
            fieldSources: true,
            playingXi: true,
            lastSyncedAt: true,
          },
        });
        if (
          !row ||
          row.source !== 'LIVE_API' ||
          row.status === 'UPCOMING' ||
          row.status === 'POSTPONED'
        ) {
          return false;
        }

        const fs =
          row.fieldSources && typeof row.fieldSources === 'object'
            ? (row.fieldSources as Record<string, unknown>)
            : null;
        if (fs?.scorecard) {
          return false;
        }

        if (row.currentCycleId && typeof prisma.playerInningsStat?.count === 'function') {
          const statCount = await prisma.playerInningsStat.count({
            where: { innings: { matchCycleId: row.currentCycleId } },
          });
          if (statCount > 0) {
            return false;
          }
        }

        const nowMs = Date.now();
        if (isTerminalLifecycleStatus(row.status) && lastAttempt > 0) {
          return false;
        }
        this.scorecardAttemptedAt.set(matchId, nowMs);

        const candidates = this.resolveActiveCandidates(undefined, options?.providersOverride);
        if (candidates.length === 0) return false;

        if (!this.quotaHydrated || options?.providersOverride) {
          await this.hydrateQuotaStateFromDb(undefined, options?.providersOverride);
        }

        const pMap =
          row.providerIds && typeof row.providerIds === 'object'
            ? (row.providerIds as Record<string, string>)
            : {};

        for (const provider of candidates) {
          const extId =
            pMap[provider.name] ??
            (row.provider === provider.name ? row.externalMatchId : null);
          if (!extId) continue;

          const pState = this.getOrInitState(provider.name);
          const check = this.checkProviderEligibility(provider);
          if (!check.eligible) continue;

          if (provider.name === 'apish') {
            if (
              pState.creditsRemaining !== null &&
              pState.creditsRemaining - 2 < CricketIngestionService.APISH_EMERGENCY_CREDIT_FLOOR
            ) {
              continue;
            }
          } else if (provider.name === 'cricketdata') {
            const avail =
              this.getEffectiveCricketDataLimit(pState) - this.getEffectiveCricketDataUsed(pState);
            if (avail < 10) continue;
          }

          try {
            const isLive = row.status === 'LIVE' || row.status === 'DELAYED';
            const detailRes = await provider.fetchMatchDetail(extId, {
              includeCommentary: isLive,
              includeSquads: !row.playingXi,
            });
            pState.hitsUsedToday += detailRes.hitsConsumed;
            if (detailRes.hitsToday !== undefined) pState.providerHitsToday = detailRes.hitsToday;
            if (detailRes.hitsLimit !== undefined) pState.providerHitsLimit = detailRes.hitsLimit;
            if (provider.name === 'apish' && pState.creditsRemaining !== null) {
              pState.creditsRemaining = Math.max(0, pState.creditsRemaining - detailRes.hitsConsumed);
            }
            pState.lastStatus = 200;
            await this.persistQuotaStateToDb(provider.name);

            if (detailRes.match) {
              await this.ingestNormalizedMatch(detailRes.match);
              invalidateMatchCache(matchId);
              return true;
            }
          } catch (err) {
            const parsed = parseProviderErrorStatus(err);
            pState.lastStatus = parsed.status;
            if (parsed.status === 401 || parsed.status === 403) pState.isUnauthorized = true;
            if (parsed.status === 429) {
              pState.rateLimitedUntil = new Date(Date.now() + 3 * 60_000).toISOString();
            }
            if (env.NODE_ENV !== 'test') {
              console.warn(`[CricketIngestion] On-demand scorecard fetch failed for ${matchId}: ${parsed.message}`);
            }
            await this.persistQuotaStateToDb(provider.name).catch(() => undefined);
          }
        }
        return false;
      } finally {
        this.scorecardInFlight.delete(matchId);
      }
    })();

    this.scorecardInFlight.set(matchId, task);
    return task;
  }

  private async reconcileSafeDuplicateCompletedMatches(): Promise<void> {
    if (env.NODE_ENV === 'test' || typeof prisma.match?.findMany !== 'function') return;
    const rows = await prisma.match.findMany({
      where: { source: 'LIVE_API', status: 'COMPLETED' },
      orderBy: [{ createdAt: 'asc' }],
      include: {
        _count: { select: { balls: true, predictions: true, chatMessages: true } },
        cycles: { take: 1, orderBy: { cycleNumber: 'desc' }, select: { resultText: true } },
      },
    });

    const byKey = new Map<string, typeof rows>();
    for (const r of rows) {
      const result = (r.cycles[0]?.resultText || '').trim().toLowerCase();
      if (!result) continue;
      const key = `${canonicalTeamPair(r.teamA, r.teamB)}|${canonicalFormat(r.matchType)}|${result}`;
      const arr = byKey.get(key) ?? [];
      arr.push(r);
      byKey.set(key, arr);
    }

    for (const group of byKey.values()) {
      if (group.length < 2) continue;
      // Keep richest row (with seriesName / most recent sync), consolidate empty duplicate shells from another provider
      const sorted = [...group].sort((a, b) => {
        const aScore = (a.seriesName ? 2 : 0) + (a._count.predictions + a._count.chatMessages + a._count.balls);
        const bScore = (b.seriesName ? 2 : 0) + (b._count.predictions + b._count.chatMessages + b._count.balls);
        return bScore - aScore || (b.lastSyncedAt?.getTime() ?? 0) - (a.lastSyncedAt?.getTime() ?? 0);
      });
      const keeper = sorted[0];
      const mergedMap: Record<string, string> =
        keeper.providerIds && typeof keeper.providerIds === 'object'
          ? { ...(keeper.providerIds as Record<string, string>) }
          : {};
      if (keeper.provider && keeper.externalMatchId) {
        mergedMap[keeper.provider] = keeper.externalMatchId;
      }

      let modified = false;
      for (const dup of sorted.slice(1)) {
        if (dup._count.balls > 0 || dup._count.predictions > 0 || dup._count.chatMessages > 0) {
          continue;
        }
        if (dup.provider && dup.externalMatchId && !mergedMap[dup.provider]) {
          mergedMap[dup.provider] = dup.externalMatchId;
        }
        if (dup.providerIds && typeof dup.providerIds === 'object') {
          Object.assign(mergedMap, dup.providerIds);
        }
        await prisma.match.delete({ where: { id: dup.id } }).catch(() => undefined);
        modified = true;
      }

      if (modified) {
        await prisma.match.update({
          where: { id: keeper.id },
          data: { providerIds: mergedMap as unknown as Prisma.InputJsonValue },
        }).catch(() => undefined);
        invalidateMatchCache();
      }
    }
  }

  private async findCanonicalMatchTarget(
    normalized: NormalizedLiveMatch,
    prefetchedRows?: Array<{
      id: string;
      teamA: string;
      teamB: string;
      status: string;
      matchType: string;
      matchNumberLabel?: string | null;
      scheduledStartAt?: Date | null;
      provider: string | null;
      externalMatchId: string | null;
      providerIds: unknown;
      currentCycleId: string | null;
      lastSyncedAt?: Date | null;
    }>,
  ): Promise<{
    targetMatchId: string;
    mergedProviderIds: Record<string, string>;
    canUpdateExternalMatchId: boolean;
  }> {
    const defaultId = `live_${normalized.provider}_${normalized.externalMatchId}`;
    const incomingPair = canonicalTeamPair(normalized.teamA, normalized.teamB);
    const incomingFmt = canonicalFormat(normalized.matchType);
    const incomingStartMs = normalized.scheduledStartAt
      ? new Date(normalized.scheduledStartAt).getTime()
      : null;
    const incomingLabel = normalized.matchNumberLabel?.trim().toLowerCase() || null;

    if (typeof prisma.match?.findMany !== 'function') {
      return {
        targetMatchId: defaultId,
        mergedProviderIds: { [normalized.provider]: normalized.externalMatchId },
        canUpdateExternalMatchId: true,
      };
    }

    const candidates =
      prefetchedRows ??
      (await prisma.match.findMany({
        where: { source: 'LIVE_API' },
        select: {
          id: true,
          teamA: true,
          teamB: true,
          status: true,
          matchType: true,
          matchNumberLabel: true,
          scheduledStartAt: true,
          provider: true,
          externalMatchId: true,
          providerIds: true,
          currentCycleId: true,
          lastSyncedAt: true,
        },
      }));

    // 1. Exact ID or exact providerIds map match
    const exactMatch = candidates.find((row) => {
      if (row.id === defaultId) return true;
      if (row.externalMatchId === normalized.externalMatchId && row.provider === normalized.provider) {
        return true;
      }
      const pMap =
        row.providerIds && typeof row.providerIds === 'object'
          ? (row.providerIds as Record<string, string>)
          : {};
      return pMap[normalized.provider] === normalized.externalMatchId;
    });

    const ownerOfExternalId = candidates.find(
      (r) => r.externalMatchId === normalized.externalMatchId,
    );

    if (exactMatch) {
      const existingMap =
        exactMatch.providerIds && typeof exactMatch.providerIds === 'object'
          ? { ...(exactMatch.providerIds as Record<string, string>) }
          : {};
      if (exactMatch.provider && exactMatch.externalMatchId) {
        existingMap[exactMatch.provider] = exactMatch.externalMatchId;
      }
      existingMap[normalized.provider] = normalized.externalMatchId;
      return {
        targetMatchId: exactMatch.id,
        mergedProviderIds: existingMap,
        canUpdateExternalMatchId: !ownerOfExternalId || ownerOfExternalId.id === exactMatch.id,
      };
    }

    // 2. Canonical cross-provider deduplication (same teams + format + label/time window)
    for (const row of candidates) {
      const rowMap =
        row.providerIds && typeof row.providerIds === 'object'
          ? (row.providerIds as Record<string, string>)
          : {};
      // Never merge two DIFFERENT external IDs from the same provider (preserves bilateral series fixtures)
      if (rowMap[normalized.provider] && rowMap[normalized.provider] !== normalized.externalMatchId) {
        continue;
      }
      if (row.provider === normalized.provider && row.externalMatchId !== normalized.externalMatchId) {
        continue;
      }

      if (canonicalTeamPair(row.teamA, row.teamB) !== incomingPair) continue;
      if (canonicalFormat(row.matchType) !== incomingFmt) continue;

      const rowLabel = row.matchNumberLabel?.trim().toLowerCase() || null;
      if (rowLabel && incomingLabel && rowLabel !== incomingLabel) {
        continue;
      }

      const rowStartMs = row.scheduledStartAt ? row.scheduledStartAt.getTime() : null;
      if (
        rowStartMs !== null &&
        incomingStartMs !== null &&
        Number.isFinite(rowStartMs) &&
        Number.isFinite(incomingStartMs) &&
        Math.abs(rowStartMs - incomingStartMs) > 90 * 60_000
      ) {
        continue;
      }

      const compatible =
        ((row.status === 'LIVE' || row.status === 'DELAYED') &&
          (normalized.matchStatus === 'LIVE' ||
            normalized.matchStatus === 'DELAYED' ||
            isTerminalLifecycleStatus(normalized.matchStatus))) ||
        (row.status === 'UPCOMING' &&
          (normalized.matchStatus === 'UPCOMING' ||
            normalized.matchStatus === 'LIVE' ||
            normalized.matchStatus === 'DELAYED' ||
            normalized.matchStatus === 'POSTPONED' ||
            normalized.matchStatus === 'ABANDONED' ||
            normalized.matchStatus === 'COMPLETED')) ||
        (isTerminalLifecycleStatus(row.status) && isTerminalLifecycleStatus(normalized.matchStatus));

      if (!compatible) continue;

      const merged = {
        ...rowMap,
        ...(row.provider && row.externalMatchId ? { [row.provider]: row.externalMatchId } : {}),
        [normalized.provider]: normalized.externalMatchId,
      };
      return {
        targetMatchId: row.id,
        mergedProviderIds: merged,
        canUpdateExternalMatchId: !ownerOfExternalId || ownerOfExternalId.id === row.id,
      };
    }

    return {
      targetMatchId: defaultId,
      mergedProviderIds: { [normalized.provider]: normalized.externalMatchId },
      canUpdateExternalMatchId: !ownerOfExternalId || ownerOfExternalId.id === defaultId,
    };
  }

  public async ingestNormalizedMatch(
    normalized: NormalizedLiveMatch,
    prefetchedRows?: Array<{
      id: string;
      teamA: string;
      teamB: string;
      status: string;
      matchType: string;
      matchNumberLabel?: string | null;
      scheduledStartAt?: Date | null;
      scheduledEndAt?: Date | null;
      provider: string | null;
      externalMatchId: string | null;
      providerIds: unknown;
      currentCycleId: string | null;
      fieldSources?: unknown;
      playingXi?: unknown;
      lastSyncedAt?: Date | null;
    }>,
  ): Promise<string> {
    const isLimited =
      ['T20', 'ODI', 'T10', 'LIST A'].some((t) =>
        normalized.matchType.toUpperCase().includes(t),
      );
    const completedChase =
      isLimited &&
      normalized.innings.length >= 2 &&
      normalized.innings[1].target !== null &&
      normalized.innings[1].totalRuns >= normalized.innings[1].target;
    if (completedChase) {
      normalized.matchStatus = 'COMPLETED';
      normalized.isActivelyPlaying = false;
      normalized.isBreakOrDelayed = false;
      for (const inn of normalized.innings) {
        inn.status = 'COMPLETED';
      }
    }

    const {
      targetMatchId: internalMatchId,
      mergedProviderIds,
      canUpdateExternalMatchId,
    } = await withDbRetry(() => this.findCanonicalMatchTarget(normalized, prefetchedRows), {
      label: 'findCanonicalMatchTarget',
    });
    const now = new Date();
    const nowIso = now.toISOString();

    let matchedPrefetched = prefetchedRows?.find((r) => r.id === internalMatchId);
    if (!matchedPrefetched && typeof prisma.match?.findUnique === 'function') {
      const dbExisting = await prisma.match
        .findUnique({
          where: { id: internalMatchId },
          select: {
            id: true,
            teamA: true,
            teamB: true,
            status: true,
            matchType: true,
            matchNumberLabel: true,
            scheduledStartAt: true,
            scheduledEndAt: true,
            provider: true,
            externalMatchId: true,
            providerIds: true,
            currentCycleId: true,
            fieldSources: true,
            playingXi: true,
            lastSyncedAt: true,
          },
        })
        .catch(() => null);
      if (dbExisting) matchedPrefetched = dbExisting;
    }

    // Reject stale fetchedAt payloads older than what is already persisted cleanly
    if (
      matchedPrefetched?.lastSyncedAt &&
      normalized.fetchedAt &&
      new Date(normalized.fetchedAt).getTime() + 5000 < matchedPrefetched.lastSyncedAt.getTime()
    ) {
      return internalMatchId;
    }

    // Enforce lifecycle invariants: never regress COMPLETED/ABANDONED back to UPCOMING/LIVE, or LIVE with runs to UPCOMING
    let effectiveStatus: MatchLifecycleStatus = normalized.matchStatus;
    if (matchedPrefetched) {
      if (
        (matchedPrefetched.status === 'COMPLETED' || matchedPrefetched.status === 'ABANDONED') &&
        !isTerminalLifecycleStatus(effectiveStatus) &&
        !(normalized.statusText && /\bsuper\s+over\s+in\s+progress\b/i.test(normalized.statusText))
      ) {
        effectiveStatus = matchedPrefetched.status as MatchLifecycleStatus;
      } else if (
        (matchedPrefetched.status === 'LIVE' || matchedPrefetched.status === 'DELAYED') &&
        effectiveStatus === 'UPCOMING' &&
        normalized.innings.length === 0
      ) {
        effectiveStatus = matchedPrefetched.status as MatchLifecycleStatus;
      }
    }
    normalized.matchStatus = effectiveStatus;
    const isTerminal = isTerminalLifecycleStatus(effectiveStatus);

    const parsedStart = parseProviderUtcDate(normalized.scheduledStartAt, normalized.statusText);
    const parsedEnd = parseProviderUtcDate(normalized.scheduledEndAt);
    const parsedCompleted =
      effectiveStatus === 'COMPLETED' || effectiveStatus === 'ABANDONED'
        ? parseProviderUtcDate(normalized.completedAt) ?? now
        : null;

    const prevFieldSources =
      matchedPrefetched?.fieldSources && typeof matchedPrefetched.fieldSources === 'object'
        ? { ...(matchedPrefetched.fieldSources as Record<string, { provider: string; updatedAt: string }>) }
        : {};
    const nextFieldSources: Record<string, { provider: string; updatedAt: string }> = {
      ...prevFieldSources,
      scores: { provider: normalized.provider, updatedAt: nowIso },
    };
    if (normalized.hasScorecard) {
      nextFieldSources.scorecard = { provider: normalized.provider, updatedAt: nowIso };
    }
    if (normalized.playingXi) {
      nextFieldSources.squads = { provider: normalized.provider, updatedAt: nowIso };
    }
    if (normalized.balls && normalized.balls.length > 0) {
      nextFieldSources.commentary = { provider: normalized.provider, updatedAt: nowIso };
    }

    const match = await prisma.match.upsert({
      where: { id: internalMatchId },
      update: {
        teamA: normalized.teamA,
        teamB: normalized.teamB,
        status: effectiveStatus,
        source: 'LIVE_API',
        isSimulated: false,
        provider: normalized.provider,
        ...(canUpdateExternalMatchId ? { externalMatchId: normalized.externalMatchId } : {}),
        providerIds: mergedProviderIds as unknown as Prisma.InputJsonValue,
        fieldSources: nextFieldSources as unknown as Prisma.InputJsonValue,
        ...(normalized.playingXi
          ? { playingXi: normalized.playingXi as unknown as Prisma.InputJsonValue }
          : {}),
        ...(normalized.winProbability
          ? { winProbability: normalized.winProbability as unknown as Prisma.InputJsonValue }
          : {}),
        matchType: normalized.matchType,
        ...(normalized.matchNumberLabel ? { matchNumberLabel: normalized.matchNumberLabel } : {}),
        ...(normalized.rawProviderState ? { rawProviderState: normalized.rawProviderState } : {}),
        ...(parsedStart ? { scheduledStartAt: parsedStart } : {}),
        ...(parsedEnd ? { scheduledEndAt: parsedEnd } : {}),
        ...(parsedCompleted ? { completedAt: parsedCompleted } : {}),
        staleStatusWarning: false,
        ...(normalized.seriesName ? { seriesName: normalized.seriesName } : {}),
        ...(normalized.venue ? { venue: normalized.venue } : {}),
        ...(normalized.tossText ? { tossText: normalized.tossText } : {}),
        ...(normalized.teamALogo ? { teamALogo: normalized.teamALogo } : {}),
        ...(normalized.teamBLogo ? { teamBLogo: normalized.teamBLogo } : {}),
        lastSyncedAt: now,
      },
      create: {
        id: internalMatchId,
        teamA: normalized.teamA,
        teamB: normalized.teamB,
        status: effectiveStatus,
        source: 'LIVE_API',
        isSimulated: false,
        provider: normalized.provider,
        externalMatchId: canUpdateExternalMatchId ? normalized.externalMatchId : null,
        providerIds: mergedProviderIds as unknown as Prisma.InputJsonValue,
        fieldSources: nextFieldSources as unknown as Prisma.InputJsonValue,
        ...(normalized.playingXi
          ? { playingXi: normalized.playingXi as unknown as Prisma.InputJsonValue }
          : {}),
        ...(normalized.winProbability
          ? { winProbability: normalized.winProbability as unknown as Prisma.InputJsonValue }
          : {}),
        matchType: normalized.matchType,
        matchNumberLabel: normalized.matchNumberLabel ?? null,
        rawProviderState: normalized.rawProviderState ?? null,
        scheduledStartAt: parsedStart,
        scheduledEndAt: parsedEnd,
        completedAt: parsedCompleted,
        staleStatusWarning: false,
        seriesName: normalized.seriesName,
        venue: normalized.venue,
        tossText: normalized.tossText ?? null,
        teamALogo: normalized.teamALogo ?? null,
        teamBLogo: normalized.teamBLogo ?? null,
        lastSyncedAt: now,
        currentInnings: Math.max(1, normalized.innings.length),
        currentSequence: 0,
      },
    });

    // Keep in-memory prefetchedRows synchronized within the batch so bilateral series never collide on the same row
    if (prefetchedRows) {
      const updatedEntry = {
        id: match.id,
        teamA: match.teamA,
        teamB: match.teamB,
        status: match.status,
        matchType: match.matchType,
        matchNumberLabel: normalized.matchNumberLabel ?? matchedPrefetched?.matchNumberLabel ?? null,
        scheduledStartAt: parsedStart ?? matchedPrefetched?.scheduledStartAt ?? null,
        scheduledEndAt: parsedEnd ?? matchedPrefetched?.scheduledEndAt ?? null,
        provider: normalized.provider,
        externalMatchId: canUpdateExternalMatchId
          ? normalized.externalMatchId
          : matchedPrefetched?.externalMatchId ?? null,
        providerIds: mergedProviderIds,
        currentCycleId: match.currentCycleId,
        fieldSources: nextFieldSources,
        playingXi: normalized.playingXi ?? matchedPrefetched?.playingXi ?? null,
        lastSyncedAt: now,
      };
      const existingIdx = prefetchedRows.findIndex((r) => r.id === match.id);
      if (existingIdx >= 0) {
        prefetchedRows[existingIdx] = updatedEntry;
      } else {
        prefetchedRows.push(updatedEntry);
      }
    }

    const cycle = await prisma.matchCycle.upsert({
      where: {
        matchId_cycleNumber: {
          matchId: internalMatchId,
          cycleNumber: 1,
        },
      },
      update: {
        status: isTerminal ? 'COMPLETED' : 'LIVE',
        resultText: normalized.statusText,
        ...(isTerminal ? { completedAt: parsedCompleted ?? now } : {}),
      },
      create: {
        matchId: internalMatchId,
        cycleNumber: 1,
        status: isTerminal ? 'COMPLETED' : 'LIVE',
        resultText: normalized.statusText,
        ...(isTerminal ? { completedAt: parsedCompleted ?? now } : {}),
      },
    });

    const activeSnapshot = normalized.innings[normalized.innings.length - 1] ?? null;
    const latestInningsNumber = activeSnapshot?.inningsNumber ?? match.currentInnings ?? 1;

    let currentSeq = match.currentSequence;
    const emittedBalls: CommittedBallEvent[] = [];
    const commentaryBroadcasts: Array<{
      seq: number;
      ballId: string;
      matchId: string;
      text: string;
      source: 'fallback';
      createdAt: string;
    }> = [];

    for (const innSnap of normalized.innings) {
      const prevInnings = await prisma.innings.findUnique({
        where: {
          matchCycleId_inningsNumber: {
            matchCycleId: cycle.id,
            inningsNumber: innSnap.inningsNumber,
          },
        },
      });

      // Prevent stale/older provider responses from regressing fresher scores, wickets, or overs
      if (
        prevInnings &&
        normalized.matchStatus === 'LIVE' &&
        (innSnap.legalBalls < prevInnings.legalBalls ||
          (innSnap.legalBalls === prevInnings.legalBalls &&
            (innSnap.totalRuns < prevInnings.totalRuns ||
              innSnap.totalWickets < prevInnings.totalWickets)))
      ) {
        continue;
      }

      const sanitizedTotalRuns = sanitizeNonNeg(innSnap.totalRuns);
      const sanitizedTotalWickets = sanitizeNonNeg(innSnap.totalWickets, 10);
      const sanitizedLegalBalls = sanitizeNonNeg(innSnap.legalBalls);

      const { playerMap, existingMaxOrder } = await this.upsertPlayersAndStats(
        cycle.id,
        innSnap,
        prevInnings?.id,
        normalized.provider,
      );

      const resolveMappedPlayerId = (
        team: string,
        name?: string | null,
        extId?: string | number | null,
      ): string | null => {
        if (extId !== undefined && extId !== null) {
          const byExt = playerMap.get(`${team}:ext:${extId}`);
          if (byExt) return byExt;
        }
        if (name) {
          const byKey = playerMap.get(`${team}:key:${canonicalPlayerKey(name)}`);
          if (byKey) return byKey;
          const byName = playerMap.get(`${team}:${name}`);
          if (byName) return byName;
        }
        return null;
      };

      const isInningsActive = innSnap.status === 'LIVE' && normalized.matchStatus === 'LIVE';
      const activeNotOut = isInningsActive
        ? innSnap.batters.filter((b) => !b.isOut && !b.didNotBat)
        : [];

      const strikerCandidate =
        activeNotOut.find((b) => b.isStriker) ?? activeNotOut[0] ?? null;
      const strikerId = strikerCandidate
        ? resolveMappedPlayerId(
            innSnap.battingTeam,
            strikerCandidate.name,
            strikerCandidate.externalPlayerId,
          )
        : null;

      const nonStrikerCandidate = strikerCandidate
        ? activeNotOut.find((b) => {
            const pid = resolveMappedPlayerId(
              innSnap.battingTeam,
              b.name,
              b.externalPlayerId,
            );
            if (strikerId && pid) return pid !== strikerId;
            return canonicalPlayerKey(b.name) !== canonicalPlayerKey(strikerCandidate.name);
          }) ?? null
        : null;
      const nonStrikerId = nonStrikerCandidate
        ? resolveMappedPlayerId(
            innSnap.battingTeam,
            nonStrikerCandidate.name,
            nonStrikerCandidate.externalPlayerId,
          )
        : null;

      const bowlerCandidate = isInningsActive
        ? (innSnap.bowlers.find((b) => b.isCurrent) ??
            innSnap.bowlers[innSnap.bowlers.length - 1] ??
            null)
        : null;
      const currentBowlerId = bowlerCandidate
        ? resolveMappedPlayerId(
            innSnap.bowlingTeam,
            bowlerCandidate.name,
            bowlerCandidate.externalPlayerId,
          )
        : null;

      const otherBowlerCandidate = isInningsActive
        ? ((normalized.otherBowlerName &&
            innSnap.bowlers.find(
              (bw) =>
                canonicalPlayerKey(bw.name) === canonicalPlayerKey(normalized.otherBowlerName!) &&
                canonicalPlayerKey(bw.name) !== (bowlerCandidate ? canonicalPlayerKey(bowlerCandidate.name) : ''),
            )) ??
            innSnap.bowlers.find(
              (bw) =>
                canonicalPlayerKey(bw.name) !== (bowlerCandidate ? canonicalPlayerKey(bowlerCandidate.name) : ''),
            ) ??
            null)
        : null;
      const lastBowlerId = otherBowlerCandidate
        ? resolveMappedPlayerId(
            innSnap.bowlingTeam,
            otherBowlerCandidate.name,
            otherBowlerCandidate.externalPlayerId,
          )
        : null;

      const isLatestInnings = innSnap.inningsNumber === latestInningsNumber;

      const inningsRow = await prisma.innings.upsert({
        where: {
          matchCycleId_inningsNumber: {
            matchCycleId: cycle.id,
            inningsNumber: innSnap.inningsNumber,
          },
        },
        update: {
          battingTeam: innSnap.battingTeam,
          bowlingTeam: innSnap.bowlingTeam,
          totalRuns: sanitizedTotalRuns,
          totalWickets: sanitizedTotalWickets,
          legalBalls: sanitizedLegalBalls,
          target: innSnap.target,
          status: innSnap.status,
          ...(innSnap.status === 'COMPLETED' || normalized.matchStatus !== 'LIVE'
            ? { strikerId: null, nonStrikerId: null, currentBowlerId: null }
            : {
                ...(strikerId ? { strikerId } : {}),
                nonStrikerId: nonStrikerId && nonStrikerId !== strikerId ? nonStrikerId : null,
                ...(currentBowlerId ? { currentBowlerId } : {}),
                ...(lastBowlerId ? { lastBowlerId } : {}),
              }),
          ...(innSnap.partnershipRuns !== undefined ? { partnershipRuns: innSnap.partnershipRuns } : {}),
          ...(innSnap.partnershipBalls !== undefined ? { partnershipBalls: innSnap.partnershipBalls } : {}),
          ...(innSnap.lastWicketText ? { lastWicketText: innSnap.lastWicketText } : {}),
          ...(innSnap.recentOversText ? { recentOversText: innSnap.recentOversText } : {}),
          ...(innSnap.extrasDetail
            ? { extrasDetail: innSnap.extrasDetail as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.fallOfWickets && innSnap.fallOfWickets.length > 0
            ? { fallOfWickets: innSnap.fallOfWickets as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.partnerships && innSnap.partnerships.length > 0
            ? { partnerships: innSnap.partnerships as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.powerplays && innSnap.powerplays.length > 0
            ? { powerplays: innSnap.powerplays as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.yetToBat
            ? { yetToBat: innSnap.yetToBat as unknown as Prisma.InputJsonValue }
            : {}),
        },
        create: {
          matchCycleId: cycle.id,
          inningsNumber: innSnap.inningsNumber,
          battingTeam: innSnap.battingTeam,
          bowlingTeam: innSnap.bowlingTeam,
          totalRuns: sanitizedTotalRuns,
          totalWickets: sanitizedTotalWickets,
          legalBalls: sanitizedLegalBalls,
          target: innSnap.target,
          status: innSnap.status,
          strikerId: isInningsActive ? strikerId : null,
          nonStrikerId: isInningsActive && nonStrikerId !== strikerId ? nonStrikerId : null,
          currentBowlerId: isInningsActive ? currentBowlerId : null,
          lastBowlerId: isInningsActive ? lastBowlerId : null,
          partnershipRuns: innSnap.partnershipRuns ?? null,
          partnershipBalls: innSnap.partnershipBalls ?? null,
          lastWicketText: isLatestInnings ? (innSnap.lastWicketText ?? null) : null,
          recentOversText: isLatestInnings ? (innSnap.recentOversText ?? null) : null,
          ...(innSnap.extrasDetail
            ? { extrasDetail: innSnap.extrasDetail as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.fallOfWickets
            ? { fallOfWickets: innSnap.fallOfWickets as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.partnerships
            ? { partnerships: innSnap.partnerships as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.powerplays
            ? { powerplays: innSnap.powerplays as unknown as Prisma.InputJsonValue }
            : {}),
          ...(innSnap.yetToBat
            ? { yetToBat: innSnap.yetToBat as unknown as Prisma.InputJsonValue }
            : {}),
        },
      });

      await this.persistPlayerInningsStats(
        inningsRow.id,
        innSnap,
        playerMap,
        existingMaxOrder,
      );

      const providerBallsForInnings = (normalized.balls ?? []).filter(
        (b) => b.innings === innSnap.inningsNumber,
      );

      if (providerBallsForInnings.length > 0) {
        const res = await this.ingestExplicitBalls({
          internalMatchId,
          cycleId: cycle.id,
          cycleNumber: cycle.cycleNumber,
          innSnap,
          balls: providerBallsForInnings,
          playerMap,
          startingSeq: currentSeq,
        });
        currentSeq += res.events.length;
        emittedBalls.push(...res.events);
        commentaryBroadcasts.push(...res.commentaries);

        // Settle pending predictions when verified delivery stream advances past target overs
        const currentOver = Math.floor(innSnap.legalBalls / 6);
        await this.settleCompletedOversFromBalls({
          matchId: internalMatchId,
          cycleId: cycle.id,
          inningsNumber: innSnap.inningsNumber,
          completedBeforeOver: innSnap.status === 'COMPLETED' ? currentOver + 1 : currentOver,
        });
      }
      // When no individual delivery commentary exists for this sync, preserve aggregate
      // totals in Innings/Match and emit match_state — never synthesize fake Ball rows.
    }

    await prisma.match.update({
      where: { id: internalMatchId },
      data: {
        currentCycleId: cycle.id,
        currentInnings: latestInningsNumber,
        currentSequence: currentSeq,
      },
    });

    if (env.NODE_ENV !== 'test') {
      invalidateMatchCache(internalMatchId);
    }

    for (const evt of emittedBalls) {
      wsHub.broadcastBall(evt);
    }

    for (const c of commentaryBroadcasts) {
      wsHub.broadcastToMatch(internalMatchId, {
        type: 'commentary',
        seq: c.seq,
        ballId: c.ballId,
        matchId: internalMatchId,
        text: c.text,
        source: c.source,
        createdAt: c.createdAt,
      });
    }

    const statusChanged = matchedPrefetched?.status !== effectiveStatus;
    if (activeSnapshot || statusChanged) {
      let pushSnapshot: Record<string, unknown> | null = null;
      if (env.NODE_ENV !== 'test' && wsHub.getClientCount(internalMatchId) > 0) {
        pushSnapshot = (await buildMatchSnapshot(internalMatchId, true, true).catch(() => null)) as
          | Record<string, unknown>
          | null;
      }
      wsHub.broadcastToMatch(internalMatchId, {
        type: 'match_state',
        matchId: internalMatchId,
        cycleId: cycle.id,
        inningsId: String(activeSnapshot?.inningsNumber ?? latestInningsNumber),
        inningsNumber: activeSnapshot?.inningsNumber ?? latestInningsNumber,
        matchStatus: effectiveStatus,
        resultText: normalized.statusText,
        scheduledStartAt: parsedStart ? parsedStart.toISOString() : null,
        staleStatusWarning: false,
        snapshot: pushSnapshot,
      });
    }

    return internalMatchId;
  }

  private async settleCompletedOversFromBalls(params: {
    matchId: string;
    cycleId: string;
    inningsNumber: number;
    completedBeforeOver: number;
  }): Promise<void> {
    if (
      typeof prisma.prediction?.findMany !== 'function' ||
      typeof prisma.ball?.findMany !== 'function'
    ) {
      return;
    }

    const pending = await prisma.prediction.findMany({
      where: {
        matchId: params.matchId,
        matchCycleId: params.cycleId,
        innings: params.inningsNumber,
        over: { lt: params.completedBeforeOver },
        status: 'PENDING',
      },
      select: { id: true, over: true, bucket: true },
    });

    if (pending.length === 0) return;
    invalidateLeaderboardCache();

    const targetOvers = Array.from(new Set(pending.map((p) => p.over)));
    const overBalls = await prisma.ball.findMany({
      where: {
        matchId: params.matchId,
        matchCycleId: params.cycleId,
        innings: params.inningsNumber,
        over: { in: targetOvers },
        NOT: { externalBallKey: { contains: ':snap:' } },
      },
      select: { over: true, runs: true, extras: true, isLegal: true },
    });

    const runsByOver = new Map<number, { runs: number; legalCount: number }>();
    for (const b of overBalls) {
      const entry = runsByOver.get(b.over) ?? { runs: 0, legalCount: 0 };
      entry.runs += b.runs + b.extras;
      if (b.isLegal) entry.legalCount += 1;
      runsByOver.set(b.over, entry);
    }

    const settledAt = new Date();
    for (const pred of pending) {
      const stats = runsByOver.get(pred.over);
      if (!stats || stats.legalCount < 6) continue;
      const actualBucketStr = classifyPredictionBucket(stats.runs);
      const predictedBucketStr = fromPrismaBucket(pred.bucket);
      const points = calculatePredictionPoints(predictedBucketStr, actualBucketStr);

      await prisma.prediction.updateMany({
        where: { id: pred.id, status: 'PENDING' },
        data: {
          actualBucket: toPrismaBucket(actualBucketStr),
          points,
          status: 'SETTLED',
          settledAt,
        },
      });
    }
  }

  private async ensureFallbackPlayerId(team: string, name: string): Promise<string> {
    const p = await prisma.player.upsert({
      where: { team_name: { team, name } },
      update: {},
      create: { team, name, role: 'ALL_ROUNDER', battingOrder: 99 },
    });
    return p.id;
  }

  private async upsertPlayersAndStats(
    _cycleId: string,
    innSnap: NormalizedInningsSnapshot,
    existingInningsId?: string,
    providerName?: string,
  ): Promise<{ playerMap: Map<string, string>; existingMaxOrder: number }> {
    const map = new Map<string, string>();
    let existingMaxOrder = 0;

    // Seed lookup from already persisted players in this innings so stable Player.id wins over slight spelling diffs
    if (existingInningsId && typeof prisma.playerInningsStat?.findMany === 'function') {
      const existingRows = await prisma.playerInningsStat.findMany({
        where: { inningsId: existingInningsId },
        include: { player: true },
      });
      for (const r of existingRows) {
        if (r.player.team === innSnap.battingTeam && r.battingOrder < 90) {
          existingMaxOrder = Math.max(existingMaxOrder, r.battingOrder);
        }
        map.set(`${r.player.team}:${r.player.name}`, r.playerId);
        map.set(`${r.player.team}:key:${canonicalPlayerKey(r.player.name)}`, r.playerId);
      }
    }

    const toCreate: Array<{
      name: string;
      team: string;
      role: 'BATTER' | 'BOWLER';
      battingOrder: number;
      extId?: string | number | null;
    }> = [];
    const seenKeys = new Set<string>();

    let order = 1;
    for (const b of innSnap.batters) {
      const cleanName = canonicalPlayerName(b.name);
      const canonicalKey = canonicalPlayerKey(cleanName);
      const extKey =
        providerName && b.externalPlayerId
          ? `${providerName}:${innSnap.battingTeam}:${b.externalPlayerId}`
          : null;

      // Resolve via stable external player cache or canonical name match first
      const cachedExtPlayerId = extKey ? this.externalPlayerCache.get(extKey) : undefined;
      const existingId =
        cachedExtPlayerId ?? map.get(`${innSnap.battingTeam}:key:${canonicalKey}`);

      if (existingId) {
        map.set(`${innSnap.battingTeam}:${b.name}`, existingId);
        map.set(`${innSnap.battingTeam}:${cleanName}`, existingId);
        map.set(`${innSnap.battingTeam}:key:${canonicalKey}`, existingId);
        if (b.externalPlayerId) {
          map.set(`${innSnap.battingTeam}:ext:${b.externalPlayerId}`, existingId);
          if (extKey) this.externalPlayerCache.set(extKey, existingId);
        }
        continue;
      }

      const k = `${innSnap.battingTeam}:key:${canonicalKey}`;
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        toCreate.push({
          name: cleanName || b.name,
          team: innSnap.battingTeam,
          role: 'BATTER',
          battingOrder: b.battingOrder ?? existingMaxOrder + order++,
          extId: b.externalPlayerId,
        });
      }
    }

    let bowlOrder = 1;
    for (const bw of innSnap.bowlers) {
      const cleanName = canonicalPlayerName(bw.name);
      const canonicalKey = canonicalPlayerKey(cleanName);
      const extKey =
        providerName && bw.externalPlayerId
          ? `${providerName}:${innSnap.bowlingTeam}:${bw.externalPlayerId}`
          : null;
      const cachedExtPlayerId = extKey ? this.externalPlayerCache.get(extKey) : undefined;
      const existingId =
        cachedExtPlayerId ?? map.get(`${innSnap.bowlingTeam}:key:${canonicalKey}`);

      if (existingId) {
        map.set(`${innSnap.bowlingTeam}:${bw.name}`, existingId);
        map.set(`${innSnap.bowlingTeam}:${cleanName}`, existingId);
        map.set(`${innSnap.bowlingTeam}:key:${canonicalKey}`, existingId);
        if (bw.externalPlayerId) {
          map.set(`${innSnap.bowlingTeam}:ext:${bw.externalPlayerId}`, existingId);
          if (extKey) this.externalPlayerCache.set(extKey, existingId);
        }
        continue;
      }

      const k = `${innSnap.bowlingTeam}:key:${canonicalKey}`;
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        toCreate.push({
          name: cleanName || bw.name,
          team: innSnap.bowlingTeam,
          role: 'BOWLER',
          battingOrder: bowlOrder++,
          extId: bw.externalPlayerId,
        });
      }
    }

    if (toCreate.length === 0) return { playerMap: map, existingMaxOrder };

    if (
      typeof prisma.player?.createMany === 'function' &&
      typeof prisma.player?.findMany === 'function'
    ) {
      await prisma.player.createMany({
        data: toCreate.map(({ extId: _e, ...row }) => row),
        skipDuplicates: true,
      });
      const fetched = await prisma.player.findMany({
        where: {
          OR: toCreate.map((p) => ({ team: p.team, name: p.name })),
        },
        select: { id: true, team: true, name: true },
      });
      for (const p of fetched) {
        const ck = canonicalPlayerKey(p.name);
        map.set(`${p.team}:${p.name}`, p.id);
        map.set(`${p.team}:key:${ck}`, p.id);
        const createdMeta = toCreate.find(
          (c) => c.team === p.team && canonicalPlayerKey(c.name) === ck,
        );
        if (createdMeta?.extId) {
          map.set(`${p.team}:ext:${createdMeta.extId}`, p.id);
          if (providerName) {
            this.externalPlayerCache.set(`${providerName}:${p.team}:${createdMeta.extId}`, p.id);
          }
        }
      }
      return { playerMap: map, existingMaxOrder };
    }

    for (const { extId, ...p } of toCreate) {
      const player = await prisma.player.upsert({
        where: { team_name: { team: p.team, name: p.name } },
        update: {},
        create: p,
      });
      const ck = canonicalPlayerKey(player.name);
      map.set(`${p.team}:${player.name}`, player.id);
      map.set(`${p.team}:key:${ck}`, player.id);
      if (extId) {
        map.set(`${p.team}:ext:${extId}`, player.id);
        if (providerName) {
          this.externalPlayerCache.set(`${providerName}:${p.team}:${extId}`, player.id);
        }
      }
    }

    return { playerMap: map, existingMaxOrder };
  }

  private async persistPlayerInningsStats(
    inningsId: string,
    innSnap: NormalizedInningsSnapshot,
    playerMap: Map<string, string>,
    existingMaxOrder: number = 0,
  ): Promise<void> {
    let nextAppendOrder = Math.max(existingMaxOrder, 0) + 1;
    const ops: Array<() => Promise<unknown>> = [];
    const seenBatterPlayerIds = new Set<string>();

    for (const b of innSnap.batters) {
      const playerId =
        (b.externalPlayerId !== undefined && b.externalPlayerId !== null
          ? playerMap.get(`${innSnap.battingTeam}:ext:${b.externalPlayerId}`)
          : undefined) ??
        playerMap.get(`${innSnap.battingTeam}:key:${canonicalPlayerKey(b.name)}`) ??
        playerMap.get(`${innSnap.battingTeam}:${b.name}`);
      if (!playerId || seenBatterPlayerIds.has(playerId)) continue;
      seenBatterPlayerIds.add(playerId);

      const hasExplicitOrder = typeof b.battingOrder === 'number' && b.battingOrder > 0;
      const createOrderVal = hasExplicitOrder ? b.battingOrder! : nextAppendOrder++;
      ops.push(() =>
        prisma.playerInningsStat.upsert({
          where: { inningsId_playerId: { inningsId, playerId } },
          update: {
            runsScored: sanitizeNonNeg(b.runs),
            ballsFaced: sanitizeNonNeg(b.balls),
            fours: sanitizeNonNeg(b.fours),
            sixes: sanitizeNonNeg(b.sixes),
            dots: sanitizeNonNeg(b.dots),
            minutes: sanitizeNonNeg(b.minutes),
            didNotBat: Boolean(b.didNotBat),
            isCaptain: Boolean(b.isCaptain),
            isKeeper: Boolean(b.isKeeper),
            isOut: b.isOut,
            dismissalText: b.dismissalText,
            ...(hasExplicitOrder ? { battingOrder: b.battingOrder } : {}),
          },
          create: {
            inningsId,
            playerId,
            battingOrder: createOrderVal,
            runsScored: sanitizeNonNeg(b.runs),
            ballsFaced: sanitizeNonNeg(b.balls),
            fours: sanitizeNonNeg(b.fours),
            sixes: sanitizeNonNeg(b.sixes),
            dots: sanitizeNonNeg(b.dots),
            minutes: sanitizeNonNeg(b.minutes),
            didNotBat: Boolean(b.didNotBat),
            isCaptain: Boolean(b.isCaptain),
            isKeeper: Boolean(b.isKeeper),
            isOut: b.isOut,
            dismissalText: b.dismissalText,
          },
        }),
      );
    }

    const seenBowlerPlayerIds = new Set<string>();
    for (const bw of innSnap.bowlers) {
      const playerId =
        (bw.externalPlayerId !== undefined && bw.externalPlayerId !== null
          ? playerMap.get(`${innSnap.bowlingTeam}:ext:${bw.externalPlayerId}`)
          : undefined) ??
        playerMap.get(`${innSnap.bowlingTeam}:key:${canonicalPlayerKey(bw.name)}`) ??
        playerMap.get(`${innSnap.bowlingTeam}:${bw.name}`);
      if (!playerId || seenBowlerPlayerIds.has(playerId)) continue;
      seenBowlerPlayerIds.add(playerId);

      ops.push(() =>
        prisma.playerInningsStat.upsert({
          where: { inningsId_playerId: { inningsId, playerId } },
          update: {
            ballsBowled: sanitizeNonNeg(bw.legalBallsBowled),
            maidens: sanitizeNonNeg(bw.maidens),
            dots: sanitizeNonNeg(bw.dots),
            runsConceded: sanitizeNonNeg(bw.runsConceded),
            wicketsTaken: sanitizeNonNeg(bw.wickets, 10),
            widesBowled: sanitizeNonNeg(bw.wides),
            noBallsBowled: sanitizeNonNeg(bw.noBalls),
            isCaptain: Boolean(bw.isCaptain),
            isKeeper: Boolean(bw.isKeeper),
          },
          create: {
            inningsId,
            playerId,
            battingOrder: 11,
            ballsBowled: sanitizeNonNeg(bw.legalBallsBowled),
            maidens: sanitizeNonNeg(bw.maidens),
            dots: sanitizeNonNeg(bw.dots),
            runsConceded: sanitizeNonNeg(bw.runsConceded),
            wicketsTaken: sanitizeNonNeg(bw.wickets, 10),
            widesBowled: sanitizeNonNeg(bw.wides),
            noBallsBowled: sanitizeNonNeg(bw.noBalls),
            isCaptain: Boolean(bw.isCaptain),
            isKeeper: Boolean(bw.isKeeper),
          },
        }),
      );
    }

    if (ops.length === 0) return;

    // Bounded concurrent chunks prevent Neon serverless transaction timeout contention
    const chunkSize = 5;
    for (let i = 0; i < ops.length; i += chunkSize) {
      await Promise.all(ops.slice(i, i + chunkSize).map((fn) => fn()));
    }
  }

  private async ingestExplicitBalls(params: {
    internalMatchId: string;
    cycleId: string;
    cycleNumber: number;
    innSnap: NormalizedInningsSnapshot;
    balls: NormalizedBallEvent[];
    playerMap: Map<string, string>;
    startingSeq: number;
  }): Promise<{
    events: CommittedBallEvent[];
    commentaries: Array<{
      seq: number;
      ballId: string;
      matchId: string;
      text: string;
      source: 'fallback';
      createdAt: string;
    }>;
  }> {
    const events: CommittedBallEvent[] = [];
    const commentaries: Array<{
      seq: number;
      ballId: string;
      matchId: string;
      text: string;
      source: 'fallback';
      createdAt: string;
    }> = [];
    let seq = params.startingSeq;

    // Batch lookup already persisted deliveries to avoid N remote round-trips
    const extKeys = params.balls.map((b) => b.externalBallKey);
    const existingKeys = new Set<string>();
    if (typeof prisma.ball?.findMany === 'function' && extKeys.length > 0) {
      const found = await prisma.ball.findMany({
        where: { externalBallKey: { in: extKeys } },
        select: { externalBallKey: true },
      });
      for (const row of found) {
        if (row.externalBallKey) existingKeys.add(row.externalBallKey);
      }
    }

    const pendingBalls: NormalizedBallEvent[] = [];
    for (const b of params.balls) {
      if (existingKeys.has(b.externalBallKey)) continue;
      if (typeof prisma.ball?.findMany !== 'function') {
        const existing = await prisma.ball.findUnique({
          where: { externalBallKey: b.externalBallKey },
          select: { id: true },
        });
        if (existing) continue;
      }
      pendingBalls.push(b);
    }

    if (pendingBalls.length === 0) {
      return { events, commentaries };
    }

    // Resolve any missing batter/bowler IDs once before bulk insert
    const missingPlayers = new Map<string, { team: string; name: string }>();
    for (const b of pendingBalls) {
      const batKey = `${params.innSnap.battingTeam}:${b.batter}`;
      if (!params.playerMap.has(batKey)) {
        missingPlayers.set(batKey, { team: params.innSnap.battingTeam, name: b.batter });
      }
      const bowlKey = `${params.innSnap.bowlingTeam}:${b.bowler}`;
      if (!params.playerMap.has(bowlKey)) {
        missingPlayers.set(bowlKey, { team: params.innSnap.bowlingTeam, name: b.bowler });
      }
    }

    if (missingPlayers.size > 0) {
      if (
        typeof prisma.player?.createMany === 'function' &&
        typeof prisma.player?.findMany === 'function'
      ) {
        const missingArr = Array.from(missingPlayers.values());
        await prisma.player.createMany({
          data: missingArr.map((mp) => ({
            team: mp.team,
            name: mp.name,
            role: 'ALL_ROUNDER' as const,
            battingOrder: 99,
          })),
          skipDuplicates: true,
        });
        const resolved = await prisma.player.findMany({
          where: { OR: missingArr.map((mp) => ({ team: mp.team, name: mp.name })) },
          select: { id: true, team: true, name: true },
        });
        for (const r of resolved) {
          params.playerMap.set(`${r.team}:${r.name}`, r.id);
        }
      } else {
        for (const [k, mp] of missingPlayers.entries()) {
          const id = await this.ensureFallbackPlayerId(mp.team, mp.name);
          params.playerMap.set(k, id);
        }
      }
    }

    const scoreAfter: ScoreAfterDelivery = {
      runs: params.innSnap.totalRuns,
      wickets: params.innSnap.totalWickets,
      overs: calculateOversString(params.innSnap.legalBalls),
      runRate: calculateRunRate(params.innSnap.totalRuns, params.innSnap.legalBalls),
      target: params.innSnap.target,
      requiredRunRate: calculateRequiredRunRate(
        params.innSnap.target,
        params.innSnap.totalRuns,
        params.innSnap.legalBalls,
      ),
    };

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();
    const ballRowsToInsert: Array<{
      id: string;
      matchId: string;
      matchCycleId: string;
      innings: number;
      seq: number;
      over: number;
      ball: number;
      batterId: string;
      bowlerId: string;
      runs: number;
      extras: number;
      extraType: 'NONE' | 'WIDE' | 'NO_BALL';
      isWicket: boolean;
      wicketType: 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';
      isLegal: boolean;
      externalBallKey: string;
      scoreAfterDelivery: Prisma.InputJsonValue;
    }> = [];
    const commRowsToInsert: Array<{
      ballId: string;
      text: string;
      source: 'FALLBACK';
      status: 'COMPLETED';
    }> = [];

    for (const b of pendingBalls) {
      const batterId = params.playerMap.get(`${params.innSnap.battingTeam}:${b.batter}`)!;
      const bowlerId = params.playerMap.get(`${params.innSnap.bowlingTeam}:${b.bowler}`)!;
      const ballId = randomUUID();
      seq += 1;

      ballRowsToInsert.push({
        id: ballId,
        matchId: params.internalMatchId,
        matchCycleId: params.cycleId,
        innings: b.innings,
        seq,
        over: b.over,
        ball: b.ball,
        batterId,
        bowlerId,
        runs: b.runs,
        extras: b.extras,
        extraType: b.extraType,
        isWicket: b.isWicket,
        wicketType: b.wicketType,
        isLegal: b.isLegal,
        externalBallKey: b.externalBallKey,
        scoreAfterDelivery: scoreAfter as unknown as Prisma.InputJsonValue,
      });

      if (b.commentaryText) {
        commRowsToInsert.push({
          ballId,
          text: b.commentaryText,
          source: 'FALLBACK',
          status: 'COMPLETED',
        });
        commentaries.push({
          seq,
          ballId,
          matchId: params.internalMatchId,
          text: b.commentaryText,
          source: 'fallback',
          createdAt: nowIso,
        });
      }

      events.push({
        type: 'ball',
        id: ballId,
        seq,
        matchId: params.internalMatchId,
        cycleId: params.cycleId,
        cycleNumber: params.cycleNumber,
        innings: b.innings,
        over: b.over,
        ball: b.ball,
        runs: b.runs,
        extras: b.extras,
        extraType: b.extraType,
        isWicket: b.isWicket,
        wicketType: b.wicketType,
        isLegal: b.isLegal,
        batter: b.batter,
        bowler: b.bowler,
        battingTeam: params.innSnap.battingTeam,
        bowlingTeam: params.innSnap.bowlingTeam,
        score: scoreAfter,
        createdAt: nowIso,
      });
    }

    if (typeof prisma.ball?.createMany === 'function') {
      await prisma.ball.createMany({
        data: ballRowsToInsert,
        skipDuplicates: true,
      });
      if (commRowsToInsert.length > 0 && typeof prisma.commentary?.createMany === 'function') {
        try {
          await prisma.commentary.createMany({
            data: commRowsToInsert,
            skipDuplicates: true,
          });
        } catch {
          // Non-fatal
        }
      }
      return { events, commentaries };
    }

    // Fallback for test mocks without createMany
    for (let idx = 0; idx < ballRowsToInsert.length; idx++) {
      const row = ballRowsToInsert[idx];
      await prisma.ball.create({ data: row });
      const bText = pendingBalls[idx].commentaryText;
      if (bText && typeof prisma.commentary?.upsert === 'function') {
        try {
          await prisma.commentary.upsert({
            where: { ballId: row.id },
            update: { text: bText, source: 'FALLBACK', status: 'COMPLETED' },
            create: { ballId: row.id, text: bText, source: 'FALLBACK', status: 'COMPLETED' },
          });
        } catch {
          // Non-fatal
        }
      }
    }

    return { events, commentaries };
  }

  public async notifyViewerJoined(matchId: string): Promise<void> {
    if (!matchId || matchId === 'demo' || this.pausedMatchIds.has(matchId)) return;
    if (this.isShuttingDown || this.viewerSyncInFlight || this.syncInFlight || !this.quotaHydrated) {
      return;
    }
    const state = this.getOrInitState('apish');
    if (
      state.creditsRemaining !== null &&
      state.creditsRemaining <= CricketIngestionService.HOT_VIEWER_CREDIT_FLOOR
    ) {
      return;
    }
    await this.syncActiveViewerPriority(matchId);
  }

  private async syncActiveViewerPriority(preferredMatchId?: string): Promise<void> {
    if (this.isShuttingDown || this.viewerSyncInFlight || this.syncInFlight) return;
    if (!this.quotaHydrated) return;

    const activeIds = wsHub
      .getActiveViewerMatchIds()
      .filter((id) => id !== 'demo' && !this.pausedMatchIds.has(id));
    const viewerIds =
      preferredMatchId && preferredMatchId !== 'demo' && !this.pausedMatchIds.has(preferredMatchId)
        ? [preferredMatchId, ...activeIds.filter((id) => id !== preferredMatchId)]
        : activeIds;
    if (viewerIds.length === 0) return;

    const candidates = resolveConfiguredProviders();
    const selection = this.selectBestProvider(candidates);
    const provider = selection.selected;
    if (!provider || provider.name !== 'apish' || !provider.fetchQuickMatchSummary) return;

    const state = this.getOrInitState('apish');
    if (
      state.creditsRemaining !== null &&
      state.creditsRemaining <= CricketIngestionService.HOT_VIEWER_CREDIT_FLOOR
    ) {
      return;
    }

    this.viewerSyncInFlight = true;
    try {
      const targetRow = preferredMatchId
        ? await prisma.match.findFirst({
            where: {
              id: preferredMatchId,
              source: 'LIVE_API',
              status: 'LIVE',
            },
            select: {
              id: true,
              externalMatchId: true,
              provider: true,
              providerIds: true,
              playingXi: true,
              fieldSources: true,
            },
          })
        : await prisma.match.findFirst({
            where: {
              id: { in: viewerIds },
              source: 'LIVE_API',
              status: 'LIVE',
            },
            select: {
              id: true,
              externalMatchId: true,
              provider: true,
              providerIds: true,
              playingXi: true,
              fieldSources: true,
            },
          });
      if (!targetRow) return;

      const pMap =
        targetRow.providerIds && typeof targetRow.providerIds === 'object'
          ? (targetRow.providerIds as Record<string, string>)
          : {};
      const apishId =
        pMap.apish ?? (targetRow.provider === 'apish' ? targetRow.externalMatchId : null);
      if (!apishId) return;

      // Avoid double-spending credits immediately when a viewer refreshes a match synced < 14s ago with scorecard
      const cacheKey = `apish:${apishId}`;
      const lastDetailAt = this.liveScorecardFetchedAt.get(cacheKey) ?? 0;
      const missingScorecard = !(
        targetRow.fieldSources &&
        typeof targetRow.fieldSources === 'object' &&
        (targetRow.fieldSources as Record<string, unknown>).scorecard
      );
      if (preferredMatchId && !missingScorecard && Date.now() - lastDetailAt < 14_000) {
        return;
      }

      const quickRes = await provider.fetchQuickMatchSummary(apishId);
      state.hitsUsedToday += quickRes.hitsConsumed;
      if (state.creditsRemaining !== null) {
        state.creditsRemaining = Math.max(0, state.creditsRemaining - quickRes.hitsConsumed);
      }
      state.lastStatus = 200;

      if (!quickRes.match) return;
      if (quickRes.match.isActivelyPlaying === false || quickRes.match.isBreakOrDelayed) {
        this.pausedMatchIds.add(targetRow.id);
      }

      const nowMs = Date.now();
      const quickSig = `${quickRes.match.matchStatus}|${quickRes.match.statusText}|${quickRes.match.innings.map((i) => `${i.totalRuns}/${i.totalWickets}@${i.legalBalls}`).join(';')}`;
      const prevSig = this.lastMatchSignature.get(cacheKey);
      const needsDetailUpgrade =
        missingScorecard ||
        (prevSig !== quickSig &&
          nowMs - lastDetailAt >= CricketIngestionService.HOT_VIEWER_FULL_CARD_COOLDOWN_MS);

      let finalMatch = quickRes.match;
      if (
        needsDetailUpgrade &&
        quickRes.match.isActivelyPlaying !== false &&
        (state.creditsRemaining === null ||
          state.creditsRemaining - 4 >= CricketIngestionService.HOT_VIEWER_CREDIT_FLOOR)
      ) {
        const detRes = await provider.fetchMatchDetail(apishId, {
          includeSquads: !targetRow.playingXi,
        });
        state.hitsUsedToday += detRes.hitsConsumed;
        if (state.creditsRemaining !== null) {
          state.creditsRemaining = Math.max(0, state.creditsRemaining - detRes.hitsConsumed);
        }
        if (detRes.match) {
          finalMatch = detRes.match;
        }
        this.liveScorecardFetchedAt.set(cacheKey, nowMs);
      }

      this.lastMatchSignature.set(cacheKey, quickSig);
      await this.ingestNormalizedMatch(finalMatch, [
        {
          id: targetRow.id,
          teamA: finalMatch.teamA,
          teamB: finalMatch.teamB,
          status: finalMatch.matchStatus,
          matchType: finalMatch.matchType,
          provider: targetRow.provider,
          externalMatchId: targetRow.externalMatchId,
          providerIds: targetRow.providerIds,
          currentCycleId: null,
          fieldSources: targetRow.fieldSources,
          playingXi: targetRow.playingXi,
        },
      ]);
      const nowIso = new Date().toISOString();
      state.lastSyncedAt = nowIso;
      this.lastSyncedAt = nowIso;
      await this.persistQuotaStateToDb('apish');
    } catch (err) {
      const parsed = parseProviderErrorStatus(err);
      if (!parsed.isDbError && parsed.status === 429) {
        state.rateLimitedUntil = new Date(Date.now() + 2 * 60_000).toISOString();
        await this.persistQuotaStateToDb('apish');
      }
    } finally {
      this.viewerSyncInFlight = false;
    }
  }

  public startPolling(): void {
    const candidates = resolveConfiguredProviders();
    if (candidates.length === 0 || env.NODE_ENV === 'test') {
      return;
    }

    this.isShuttingDown = false;
    const getNextDelay = (): number => {
      const status = this.getStatus();
      if (status.pollMode === 'paused_quota' || status.pollMode === 'idle') {
        return CricketIngestionService.IDLE_POLL_INTERVAL_MS;
      }
      if (status.pollMode === 'stumps_idle') {
        return CricketIngestionService.STUMPS_POLL_INTERVAL_MS;
      }
      if (status.pollMode === 'conserve') {
        return CricketIngestionService.CONSERVE_POLL_INTERVAL_MS;
      }
      const base =
        status.activeProvider === 'apish'
          ? env.APISH_POLL_INTERVAL_MS
          : env.CRICKET_POLL_INTERVAL_MS;
      return Math.max(45_000, base);
    };

    const scheduleNext = () => {
      if (this.isShuttingDown) return;
      this.pollTimer = setTimeout(() => void poll(), getNextDelay());
    };

    const poll = async () => {
      if (this.isShuttingDown) return;
      await this.syncLiveMatches();
      scheduleNext();
    };

    this.viewerPollTimer = setInterval(
      () => void this.syncActiveViewerPriority(),
      CricketIngestionService.HOT_VIEWER_POLL_INTERVAL_MS,
    );

    console.log(
      `[CricketIngestion] Multi-provider polling initialized: [${candidates.map((c) => c.name).join(' -> ')}] (14s active-viewer fast sync enabled while credits > 300)`,
    );

    void (async () => {
      try {
        await this.hydrateQuotaStateFromDb();
        const selection = this.selectBestProvider(candidates);
        const recentThreshold = new Date(Date.now() - 10 * 60_000);
        const [recentCount, liveCount, apishCount, activeLimitedCount] = await Promise.all([
          prisma.match.count({
            where: { source: 'LIVE_API', lastSyncedAt: { gte: recentThreshold } },
          }),
          prisma.match.count({
            where: { source: 'LIVE_API', status: 'LIVE' },
          }),
          prisma.match.count({
            where: { source: 'LIVE_API', provider: 'apish' },
          }),
          prisma.match.count({
            where: {
              source: 'LIVE_API',
              status: 'LIVE',
              NOT: { matchType: 'TEST' },
            },
          }),
        ]);
        this.liveMatchesCount = liveCount;
        this.hasActiveLivePlay = activeLimitedCount > 0;

        if (!selection.selected) {
          this.lastError = selection.blockedReason;
          console.warn(`[CricketIngestion] ${this.lastError}`);
          scheduleNext();
          return;
        }

        if (selection.fallbackActive && selection.fallbackReason) {
          console.info(`[CricketIngestion] ${selection.fallbackReason}`);
        }

        const needsInitialApishSync =
          selection.selected.name === 'apish' && apishCount === 0;

        if (recentCount > 0 && !needsInitialApishSync) {
          this.lastFullDiscoveryAt = Date.now();
          console.log(
            `[CricketIngestion] Recent sync cached (${liveCount} live via ${selection.selected.name}); waiting for next scheduled poll.`,
          );
          scheduleNext();
          return;
        }
      } catch {
        // Proceed with initial sync if startup DB check fails
      }
      await poll();
    })();
  }

  public stopPolling(): void {
    this.isShuttingDown = true;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.viewerPollTimer) {
      clearInterval(this.viewerPollTimer);
      this.viewerPollTimer = null;
    }
  }
}

export const cricketIngestionService = new CricketIngestionService();
