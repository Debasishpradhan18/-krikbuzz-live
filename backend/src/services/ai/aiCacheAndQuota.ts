import { env } from '../../config/env.js';

export type AiCallPriority = 'critical' | 'interactive' | 'background';
export type AiFeatureCategory = 'commentary' | 'insights' | 'qa' | 'moderation' | 'summary';

interface UsageEntry {
  ts: number;
  category: AiFeatureCategory;
}

const WINDOW_MS = 60_000;

export class AiQuotaManager {
  private entries: UsageEntry[] = [];

  constructor(
    private readonly totalRpmLimit: number = 14,
    private readonly backgroundRpmLimit: number = 5,
    private readonly backgroundCeilingTotalRpm: number = 9,
  ) {}

  private prune(now: number): void {
    const cutoff = now - WINDOW_MS;
    if (this.entries.length === 0) return;
    this.entries = this.entries.filter((e) => e.ts > cutoff);
  }

  public tryConsume(
    priority: AiCallPriority,
    category: AiFeatureCategory,
    now: number = Date.now(),
  ): boolean {
    this.prune(now);

    if (priority === 'critical') {
      this.entries.push({ ts: now, category });
      return true;
    }

    const totalUsed = this.entries.length;
    if (priority === 'background') {
      const backgroundUsed = this.entries.filter((e) => e.category === 'commentary').length;
      if (
        totalUsed >= this.backgroundCeilingTotalRpm ||
        backgroundUsed >= this.backgroundRpmLimit
      ) {
        return false;
      }
      this.entries.push({ ts: now, category });
      return true;
    }

    // interactive (qa, insights, summary)
    if (totalUsed >= this.totalRpmLimit) {
      return false;
    }
    this.entries.push({ ts: now, category });
    return true;
  }

  public getSnapshot(now: number = Date.now()): {
    usedLastMinute: number;
    commentaryUsedLastMinute: number;
    totalRpmLimit: number;
    backgroundRpmLimit: number;
  } {
    this.prune(now);
    const commentaryUsedLastMinute = this.entries.filter(
      (e) => e.category === 'commentary',
    ).length;
    return {
      usedLastMinute: this.entries.length,
      commentaryUsedLastMinute,
      totalRpmLimit: this.totalRpmLimit,
      backgroundRpmLimit: this.backgroundRpmLimit,
    };
  }

  public reset(): void {
    this.entries = [];
  }
}

export class BoundedTtlCache<T> {
  private readonly store = new Map<string, { value: T; expiresAt: number }>();

  constructor(private readonly maxEntries: number = 200) {}

  public get(key: string, now: number = Date.now()): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      return null;
    }
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  public set(key: string, value: T, ttlMs: number, now: number = Date.now()): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      // Remove expired items first before evicting oldest
      for (const [k, item] of this.store.entries()) {
        if (item.expiresAt <= now) {
          this.store.delete(k);
        }
      }
      while (this.store.size >= this.maxEntries) {
        const oldest = this.store.keys().next().value;
        if (oldest === undefined) break;
        this.store.delete(oldest);
      }
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  public clear(): void {
    this.store.clear();
  }

  public size(): number {
    return this.store.size;
  }
}

export const aiQuotaManager = new AiQuotaManager();
export const qaResponseCache = new BoundedTtlCache<string>(250);
export const insightsResponseCache = new BoundedTtlCache<{
  matchId: string;
  source: 'ai' | 'deterministic';
  situationSummary: string;
  chaseAnalysis: string | null;
  topBatterInsight: string;
  topBowlerInsight: string;
  turningPoints: string;
  pressureAnalysis: string;
  possibleOutcomes: string;
  groundedScore: string;
  groundedAsOf: string;
  isEstimateOutcome: boolean;
  highlights: string[];
  generatedAt: string;
}>(50);

export const BANNED_HALLUCINATED_TERMS = [
  'cover drive',
  'pull shot',
  'hook shot',
  'square cut',
  'sweep shot',
  'reverse sweep',
  'yorker',
  'bouncer',
  'googly',
  'doosra',
  'mid-off',
  'mid-on',
  'midwicket',
  'extra cover',
  'long-on',
  'long-off',
  'third man',
  'fine leg',
  'gully',
  'slip',
];

export function containsBannedCricketTerms(text: string): boolean {
  const lower = text.toLowerCase();
  return BANNED_HALLUCINATED_TERMS.some((term) => lower.includes(term));
}

export function validateGroundedNumbers(answer: string, allowedText: string): boolean {
  const answerNumbers = answer.match(/\b\d+(?:\.\d+)?\b/g) ?? [];
  const allowedNumbers = new Set(allowedText.match(/\b\d+(?:\.\d+)?\b/g) ?? []);
  for (const raw of Array.from(allowedNumbers)) {
    const asNum = Number(raw);
    if (!Number.isNaN(asNum)) {
      allowedNumbers.add(String(asNum));
      allowedNumbers.add(asNum.toFixed(1));
      allowedNumbers.add(asNum.toFixed(2));
    }
  }
  return answerNumbers.every((num) => allowedNumbers.has(num));
}

export function getAiHealthSnapshot(): {
  configured: boolean;
  model: string;
  usedLastMinute: number;
  commentaryUsedLastMinute: number;
  totalRpmLimit: number;
  backgroundRpmLimit: number;
  qaCacheEntries: number;
  insightsCacheEntries: number;
  cooldownRemainingSec: number;
} {
  const quota = aiQuotaManager.getSnapshot();
  return {
    configured: Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 0),
    model: env.GEMINI_MODEL,
    ...quota,
    qaCacheEntries: qaResponseCache.size(),
    insightsCacheEntries: insightsResponseCache.size(),
    cooldownRemainingSec: getAiCooldownRemainingSec(),
  };
}

let sharedAiCooldownUntil = 0;

export function isAiInCooldown(): boolean {
  return env.NODE_ENV !== 'test' && Date.now() < sharedAiCooldownUntil;
}

export function getAiCooldownRemainingSec(): number {
  if (env.NODE_ENV === 'test') return 0;
  return Math.max(0, Math.ceil((sharedAiCooldownUntil - Date.now()) / 1000));
}

export function recordAiQuotaError(err: unknown): void {
  if (env.NODE_ENV === 'test') return;
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (!msg.includes('429') && !lower.includes('resource_exhausted') && !lower.includes('quota')) {
    return;
  }
  const isDailyLimit = lower.includes('perday') || lower.includes('free_tier_requests');
  const cooldownMs = isDailyLimit ? 5 * 60_000 : 30_000;
  const nextUntil = Date.now() + cooldownMs;
  if (nextUntil > sharedAiCooldownUntil) {
    sharedAiCooldownUntil = nextUntil;
    console.warn(
      `[AI Quota] Upstream quota reached; serving grounded deterministic fallback for ${Math.round(cooldownMs / 1000)}s.`,
    );
  }
}
