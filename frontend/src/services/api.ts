import { formatApiBaseUrl } from '@/lib/utils';
import {
  AuthUser,
  BallEvent,
  ChatMessageItem,
  LeaderboardEntry,
  MatchSummary,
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

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  const baseUrl = formatApiBaseUrl();
  const url = `${baseUrl}${path}`;

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('Content-Type') && rest.body) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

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

  return payload as T;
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

  getMatches() {
    return requestJson<{ matches: MatchSummary[] }>('/api/matches');
  },

  getMatch(matchId: string) {
    return requestJson<{ match: MatchSummary }>(`/api/matches/${encodeURIComponent(matchId)}`);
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
    return requestJson<{ answer: string }>(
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
