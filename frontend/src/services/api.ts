import { formatApiBaseUrl } from '@/lib/utils';
import {
  AdminDashboardPayload,
  AuthUser,
  BallEvent,
  ChatMessageItem,
  CricketStatusInfo,
  LeaderboardEntry,
  MatchAnalyticsPayload,
  MatchInsights,
  MatchSummary,
  PersonalPredictionOverview,
  PredictionBucket,
  PredictionRecord,
} from '@/types';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

const inFlightGetMap = new Map<string, Promise<unknown>>();
const recentGetCache = new Map<string, { data: unknown; expiresAt: number }>();

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null; cacheMs?: number } = {},
): Promise<T> {
  const { token, headers, cacheMs, ...rest } = options;
  const method = (rest.method ?? 'GET').toUpperCase();
  const baseUrl = formatApiBaseUrl();
  const url = `${baseUrl}${path}`;

  const dedupKey = method === 'GET' && !token && !rest.signal ? url : null;
  if (dedupKey) {
    const ttl = cacheMs ?? 2500;
    const cached = recentGetCache.get(dedupKey);
    if (ttl > 0 && cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
    const existing = inFlightGetMap.get(dedupKey);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('Content-Type') && rest.body) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

  const exec = (async () => {
    const response = await fetch(url, {
      ...rest,
      headers: mergedHeaders,
      cache: 'no-store',
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new ApiClientError(
        response.status,
        (payload as { error?: string }).error || `Request failed with status ${response.status}`,
        (payload as { code?: string }).code,
      );
    }

    if (dedupKey) {
      recentGetCache.set(dedupKey, {
        data: payload,
        expiresAt: Date.now() + (cacheMs ?? 2500),
      });
    }
    return payload as T;
  })();

  if (dedupKey) {
    const wrapped = exec.finally(() => {
      if (inFlightGetMap.get(dedupKey) === wrapped) {
        inFlightGetMap.delete(dedupKey);
      }
    });
    inFlightGetMap.set(dedupKey, wrapped);
    return wrapped;
  }

  return exec;
}

export const api = {
  signup(data: { name: string; email: string; password: string }) {
    return requestJson<{ token: string; user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  login(data: { email: string; password: string }) {
    return requestJson<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  me(token: string) {
    return requestJson<{ user: AuthUser }>('/api/auth/me', { token });
  },

  invalidateMatchCache(matchId?: string) {
    for (const key of Array.from(recentGetCache.keys())) {
      if (
        key.endsWith('/api/matches') ||
        key.includes('/api/matches?') ||
        (matchId && key.includes(`/api/matches/${encodeURIComponent(matchId)}`))
      ) {
        recentGetCache.delete(key);
      }
    }
  },

  getMatches(force = false) {
    return requestJson<{ matches: MatchSummary[] }>(
      '/api/matches',
      force ? { cacheMs: 0 } : undefined,
    );
  },

  searchMatches(
    query: string,
    options?: { limit?: number; status?: string; format?: string; signal?: AbortSignal },
  ) {
    const params = new URLSearchParams();
    params.set('q', query);
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.status) params.set('status', options.status);
    if (options?.format) params.set('format', options.format);
    return requestJson<{
      query: string;
      normalizedTokens: string[];
      total: number;
      matches: MatchSummary[];
    }>(`/api/matches/search?${params.toString()}`, {
      cacheMs: 5000,
      signal: options?.signal,
    });
  },

  getMatch(matchId: string, force = false) {
    return requestJson<{ match: MatchSummary }>(
      `/api/matches/${encodeURIComponent(matchId)}`,
      force ? { cacheMs: 0 } : undefined,
    );
  },

  getMatchInsights(matchId: string) {
    return requestJson<{ insights: MatchInsights }>(
      `/api/matches/${encodeURIComponent(matchId)}/insights`,
    );
  },

  getCricketStatus() {
    return requestJson<CricketStatusInfo>('/api/cricket/status');
  },

  getAdminCricketStatus(token: string) {
    return requestJson<{ status: CricketStatusInfo }>('/api/admin/cricket/status', { token });
  },

  getAdminDashboard(token: string) {
    return requestJson<AdminDashboardPayload>('/api/admin/dashboard', { token });
  },

  triggerDemoScenario(
    token: string,
    scenario:
      | 'normal'
      | 'boundary'
      | 'six'
      | 'wicket'
      | 'chase_pressure'
      | 'db_recovery_probe'
      | 'failover_status',
  ) {
    return requestJson<{
      scenario: string;
      ball?: BallEvent;
      database?: AdminDashboardPayload['database'];
      cricket?: CricketStatusInfo;
      note: string;
    }>('/api/admin/demo/scenario', {
      method: 'POST',
      token,
      body: JSON.stringify({ scenario }),
    });
  },

  getMatchAnalytics(matchId: string) {
    return requestJson<{ analytics: MatchAnalyticsPayload | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/analytics`,
    );
  },

  getGlobalLeaderboard(limit = 50, scope: 'all' | 'real' | 'demo' = 'all') {
    return requestJson<{
      leaderboard: LeaderboardEntry[];
      realLeaderboard: LeaderboardEntry[];
      demoLeaderboard: LeaderboardEntry[];
    }>(`/api/leaderboard?limit=${limit}&scope=${scope}`);
  },

  getMyPredictionOverview(token: string) {
    return requestJson<PersonalPredictionOverview>('/api/predictions/me', { token });
  },

  triggerCricketSync(token: string) {
    return requestJson<{
      result: { synced: number; skipped: boolean; reason?: string };
      status: CricketStatusInfo;
    }>('/api/admin/cricket/sync', {
      method: 'POST',
      token,
    });
  },

  getMissedBalls(matchId: string, since: number) {
    return requestJson<{ balls: BallEvent[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`,
    );
  },

  submitPrediction(
    matchId: string,
    token: string,
    data: { innings: number; over: number; bucket: PredictionBucket },
  ) {
    return requestJson<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        token,
        body: JSON.stringify(data),
      },
    );
  },

  getMyPredictions(matchId: string, token: string) {
    return requestJson<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token },
    );
  },

  getLeaderboard(matchId: string) {
    return requestJson<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    );
  },

  getChatHistory(matchId: string, limit = 50) {
    return requestJson<{ messages: ChatMessageItem[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`,
    );
  },

  sendChatMessage(matchId: string, token: string, text: string) {
    return requestJson<{ message: ChatMessageItem }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ text }),
      },
    );
  },

  askMatch(matchId: string, question: string, token?: string | null) {
    return requestJson<{
      answer: string;
      meta?: {
        scoreSummary: string;
        asOf: string;
        source: 'ai' | 'deterministic' | 'refusal';
        intent: string;
      };
    }>(
      `/api/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        token,
        body: JSON.stringify({ question }),
      },
    );
  },

  simulateBall(matchId: string, token: string) {
    return requestJson<{ ball: BallEvent }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        token,
      },
    );
  },
};
