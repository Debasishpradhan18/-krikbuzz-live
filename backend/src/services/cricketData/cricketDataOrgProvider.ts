import { env } from '../../config/env.js';
import { parseProviderUtcDate, toUtcIsoString } from '../../utils/dateTime.js';
import {
  CricketDataProvider,
  FetchMatchesOptions,
  MatchLifecycleStatus,
  NormalizedBatterStat,
  NormalizedBowlerStat,
  NormalizedInningsSnapshot,
  NormalizedLiveMatch,
  classifyCricketLifecycle,
  isTerminalLifecycleStatus,
  oversToLegalBalls,
  redactProviderSecrets,
  canonicalPlayerName,
  canonicalPlayerKey,
  sanitizeNonNeg,
} from './types.js';

function extractMatchNumberLabel(name?: string | null): string | null {
  if (!name) return null;
  const m = name.match(/,\s*([^,]+)$/);
  if (!m?.[1]) return null;
  const tail = m[1].trim();
  if (/\b(?:T20I?|ODI|Test|Match|Final|Semi|Quarter|Qualifier|Eliminator)\b/i.test(tail)) {
    return tail;
  }
  return null;
}

interface CricApiScoreItem {
  r?: number;
  w?: number;
  o?: number | string;
  inning?: string;
}

interface CricApiMatchRaw {
  id?: string;
  unique_id?: string;
  name?: string;
  matchType?: string;
  status?: string;
  venue?: string;
  series_id?: string;
  dateTimeGMT?: string;
  teams?: string[];
  score?: CricApiScoreItem[];
  matchStarted?: boolean;
  matchEnded?: boolean;
  fantasyEnabled?: boolean;
  bbbEnabled?: boolean;
}

interface CricApiScorecardInning {
  inning?: string;
  batting?: Array<{
    batsman?: { name?: string } | string;
    name?: string;
    dismissal?: string;
    'dismissal-text'?: string;
    r?: number;
    b?: number;
    '4s'?: number;
    '6s'?: number;
  }>;
  bowling?: Array<{
    bowler?: { name?: string } | string;
    name?: string;
    o?: number | string;
    r?: number;
    w?: number;
    wd?: number;
    nb?: number;
  }>;
}

interface CricApiResponse<T> {
  status?: string;
  reason?: string;
  data?: T;
  info?: {
    hitsToday?: number;
    hitsLimit?: number;
    totalRows?: number;
  };
}

interface CricScoreItem {
  id?: string;
  dateTimeGMT?: string;
  matchType?: string;
  status?: string;
  ms?: string;
  t1?: string;
  t2?: string;
  t1s?: string;
  t2s?: string;
  series?: string;
}

function cleanCricScoreTeamName(raw?: string): string {
  if (!raw) return 'Team';
  return raw.replace(/\s*\[[^\]]+\]\s*$/, '').trim() || 'Team';
}

function parseCricScoreText(
  raw?: string,
): { runs: number; wickets: number; legalBalls: number } | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const withWickets = trimmed.match(/^(\d+)\s*\/\s*(\d+)(?:\s*\(([\d.]+))?/);
  if (withWickets) {
    return {
      runs: Number(withWickets[1]),
      wickets: Number(withWickets[2]),
      legalBalls: oversToLegalBalls(withWickets[3] ?? '0'),
    };
  }
  const allOut = trimmed.match(/^(\d+)\s*\(([\d.]+)\)/);
  if (allOut) {
    return {
      runs: Number(allOut[1]),
      wickets: 10,
      legalBalls: oversToLegalBalls(allOut[2]),
    };
  }
  return null;
}

function resolveName(val: { name?: string } | string | undefined, fallback: string): string {
  if (!val) return fallback;
  if (typeof val === 'string') return val.trim() || fallback;
  return val.name?.trim() || fallback;
}

function inferTeamsFromInningLabel(
  label: string | undefined,
  teamA: string,
  teamB: string,
  fallbackIdx: number,
  priorBattingTeams: string[],
): { battingTeam: string; bowlingTeam: string } {
  const lower = (label || '').toLowerCase();
  const idxA = teamA ? lower.indexOf(teamA.toLowerCase()) : -1;
  const idxB = teamB ? lower.indexOf(teamB.toLowerCase()) : -1;

  if (idxA !== -1 && idxB !== -1) {
    // Handle labels like "Thailand,Uzbekistan Inning 1": if team0 already batted, assign the complementary team unless clearly distinct
    if (priorBattingTeams.length === 1) {
      const other = priorBattingTeams[0] === teamA ? teamB : teamA;
      return { battingTeam: other, bowlingTeam: priorBattingTeams[0] };
    }
    return idxA <= idxB
      ? { battingTeam: teamA, bowlingTeam: teamB }
      : { battingTeam: teamB, bowlingTeam: teamA };
  }
  if (idxA !== -1) {
    return { battingTeam: teamA, bowlingTeam: teamB };
  }
  if (idxB !== -1) {
    return { battingTeam: teamB, bowlingTeam: teamA };
  }
  if (priorBattingTeams.length === 1) {
    const other = priorBattingTeams[0] === teamA ? teamB : teamA;
    return { battingTeam: other, bowlingTeam: priorBattingTeams[0] };
  }
  return fallbackIdx === 0
    ? { battingTeam: teamA, bowlingTeam: teamB }
    : { battingTeam: teamB, bowlingTeam: teamA };
}

function normalizeMatchType(raw?: string): string {
  const upper = (raw || 'T20').trim().toUpperCase();
  if (upper.includes('TEST')) return 'TEST';
  if (upper.includes('ODI')) return 'ODI';
  return 'T20';
}

export class CricketDataOrgProvider implements CricketDataProvider {
  public readonly name = 'cricketdata' as const;
  private readonly baseUrl = 'https://api.cricapi.com/v1';

  constructor(private readonly apiKey: string = env.CRICKET_API_KEY) {}

  public isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  private async requestJson<T>(endpoint: string, params: Record<string, string> = {}): Promise<CricApiResponse<T>> {
    if (!this.isConfigured()) {
      throw new Error('CricketData.org API key is not configured');
    }

    const url = new URL(`${this.baseUrl}${endpoint}`);
    url.searchParams.set('apikey', this.apiKey.trim());
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url.toString(), { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`CricketData.org HTTP ${response.status}`);
      }
      const json = (await response.json()) as CricApiResponse<T>;
      if (json.status === 'failure') {
        throw new Error(json.reason || 'CricketData.org API returned failure status');
      }
      return json;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(redactProviderSecrets(msg, [this.apiKey]));
    } finally {
      clearTimeout(timer);
    }
  }

  public normalizeMatchPayload(
    raw: CricApiMatchRaw,
    scorecard?: CricApiScorecardInning[],
  ): NormalizedLiveMatch | null {
    const extId = (raw.id || raw.unique_id || '').trim();
    if (!extId) return null;

    const teamA = raw.teams?.[0]?.trim() || 'Team A';
    const teamB = raw.teams?.[1]?.trim() || 'Team B';
    const scores = Array.isArray(raw.score) ? raw.score : [];
    const mt = normalizeMatchType(raw.matchType);
    const chaseReached =
      (mt === 'T20' || mt === 'ODI') &&
      scores.length >= 2 &&
      scores[0]?.r !== undefined &&
      scores[1]?.r !== undefined &&
      Number(scores[1].r) >= Number(scores[0].r) + 1;
    const lifecycle = classifyCricketLifecycle({
      state: raw.matchEnded ? 'Complete' : raw.matchStarted === false ? 'Upcoming' : null,
      statusText: raw.status,
      completeFlag: Boolean(raw.matchEnded),
      hasScores: scores.length > 0 || Boolean(raw.matchStarted),
      chaseWon: chaseReached,
    });
    const matchStatus: MatchLifecycleStatus = lifecycle.matchStatus;
    const isEnded = isTerminalLifecycleStatus(matchStatus);
    const isUpcoming = matchStatus === 'UPCOMING';
    const scheduledStartAt = toUtcIsoString(parseProviderUtcDate(raw.dateTimeGMT, raw.status));

    const priorBattingTeams: string[] = [];
    const innings: NormalizedInningsSnapshot[] = scores.map((s, idx) => {
      const { battingTeam, bowlingTeam } = inferTeamsFromInningLabel(
        s.inning,
        teamA,
        teamB,
        idx,
        priorBattingTeams,
      );
      priorBattingTeams.push(battingTeam);
      const sc = scorecard?.[idx];

      let notOutAssignedStriker = false;
      const seenBatKeys = new Set<string>();
      const batters: NormalizedBatterStat[] = [];
      (sc?.batting ?? []).forEach((b, bIdx) => {
        const cleanName = canonicalPlayerName(resolveName(b.batsman ?? b.name, 'Unknown Batter'));
        const bKey = canonicalPlayerKey(cleanName);
        if (seenBatKeys.has(bKey)) return;
        seenBatKeys.add(bKey);

        const dismissal = b['dismissal-text'] || b.dismissal || null;
        const isOut = Boolean(dismissal && !/not out|batting/i.test(dismissal));
        const isStriker = !isOut && !notOutAssignedStriker;
        if (isStriker) notOutAssignedStriker = true;
        batters.push({
          name: cleanName,
          team: battingTeam,
          battingOrder: bIdx + 1,
          runs: sanitizeNonNeg(b.r),
          balls: sanitizeNonNeg(b.b),
          fours: sanitizeNonNeg(b['4s']),
          sixes: sanitizeNonNeg(b['6s']),
          isOut,
          dismissalText: isOut ? dismissal : null,
          isStriker,
        });
      });

      const seenBowlKeys = new Set<string>();
      const bowlers: NormalizedBowlerStat[] = [];
      for (const bw of sc?.bowling ?? []) {
        const cleanName = canonicalPlayerName(resolveName(bw.bowler ?? bw.name, 'Unknown Bowler'));
        const bwKey = canonicalPlayerKey(cleanName);
        if (seenBowlKeys.has(bwKey)) continue;
        seenBowlKeys.add(bwKey);
        bowlers.push({
          name: cleanName,
          team: bowlingTeam,
          legalBallsBowled: oversToLegalBalls(bw.o),
          runsConceded: sanitizeNonNeg(bw.r),
          wickets: sanitizeNonNeg(bw.w, 10),
          wides: sanitizeNonNeg(bw.wd),
          noBalls: sanitizeNonNeg(bw.nb),
        });
      }

      const target = idx === 1 && scores[0]?.r !== undefined ? Number(scores[0].r) + 1 : null;
      const isLastInnings = idx === scores.length - 1;

      return {
        inningsNumber: idx + 1,
        battingTeam,
        bowlingTeam,
        totalRuns: Number(s.r ?? 0),
        totalWickets: Number(s.w ?? 0),
        legalBalls: oversToLegalBalls(s.o),
        target,
        status: !isEnded && isLastInnings ? 'LIVE' : 'COMPLETED',
        batters,
        bowlers,
      };
    });

    return {
      externalMatchId: extId,
      provider: this.name,
      name: raw.name?.trim() || `${teamA} vs ${teamB}`,
      teamA,
      teamB,
      matchType: normalizeMatchType(raw.matchType),
      matchNumberLabel: extractMatchNumberLabel(raw.name),
      rawProviderState: raw.matchEnded ? 'Complete' : raw.matchStarted ? 'Live' : 'Upcoming',
      scheduledStartAt,
      completedAt: isEnded ? new Date().toISOString() : null,
      seriesName: null,
      venue: raw.venue?.trim() || null,
      statusText: raw.status?.trim() || (isEnded ? 'Completed' : isUpcoming ? 'Upcoming' : 'Live'),
      matchStatus,
      isActivelyPlaying: lifecycle.isActivelyPlaying,
      isBreakOrDelayed: lifecycle.isBreakOrDelayed,
      hasScorecard: Boolean(raw.fantasyEnabled),
      bbbEnabled: Boolean(raw.bbbEnabled),
      innings,
    };
  }

  public async fetchCurrentMatches(options?: FetchMatchesOptions) {
    const currentRes = await this.requestJson<CricApiMatchRaw[]>('/currentMatches', { offset: '0' });
    let totalHits = 1;
    let hitsToday = currentRes.info?.hitsToday;
    let hitsLimit = currentRes.info?.hitsLimit;

    const byExternalId = new Map<string, NormalizedLiveMatch>();
    const addRows = (rows: CricApiMatchRaw[], allowOverwrite: boolean) => {
      for (const r of rows) {
        const normalized = this.normalizeMatchPayload(r);
        if (!normalized) continue;
        // Skip placeholder TBC vs TBC rows with no scores
        if (
          normalized.teamA.toLowerCase() === 'tbc' &&
          normalized.teamB.toLowerCase() === 'tbc' &&
          normalized.innings.length === 0
        ) {
          continue;
        }
        if (allowOverwrite || !byExternalId.has(normalized.externalMatchId)) {
          byExternalId.set(normalized.externalMatchId, normalized);
        }
      }
    };

    const page0Rows = Array.isArray(currentRes.data) ? currentRes.data : [];
    addRows(page0Rows, true);

    const remainingBudget =
      options?.remainingDailyBudget ??
      (hitsLimit !== undefined && hitsToday !== undefined ? Math.max(0, hitsLimit - hitsToday) : 10);

    // CricAPI paginates /currentMatches in slices of 25; fetch offset=25 when totalRows > 25
    const totalRows = currentRes.info?.totalRows ?? page0Rows.length;
    if (totalRows > page0Rows.length && remainingBudget - totalHits >= 1) {
      try {
        const page25Res = await this.requestJson<CricApiMatchRaw[]>('/currentMatches', {
          offset: String(page0Rows.length || 25),
        });
        totalHits += 1;
        if (page25Res.info?.hitsToday !== undefined) hitsToday = page25Res.info.hitsToday;
        if (page25Res.info?.hitsLimit !== undefined) hitsLimit = page25Res.info.hitsLimit;
        addRows(Array.isArray(page25Res.data) ? page25Res.data : [], true);
      } catch {
        // Keep page 0 results if page 2 fails
      }
    }

    // Fetch /matches?offset=0 for upcoming fixtures when sufficient daily quota remains
    if (remainingBudget - totalHits >= 2) {
      try {
        const fixturesRes = await this.requestJson<CricApiMatchRaw[]>('/matches', { offset: '0' });
        totalHits += 1;
        if (fixturesRes.info?.hitsToday !== undefined) hitsToday = fixturesRes.info.hitsToday;
        if (fixturesRes.info?.hitsLimit !== undefined) hitsLimit = fixturesRes.info.hitsLimit;
        addRows(Array.isArray(fixturesRes.data) ? fixturesRes.data : [], false);
      } catch {
        // Non-fatal: currentMatches data still succeeded
      }
    }

    return {
      matches: Array.from(byExternalId.values()),
      hitsConsumed: totalHits,
      hitsToday,
      hitsLimit,
    };
  }

  public normalizeCricScoreItem(item: CricScoreItem): NormalizedLiveMatch | null {
    const extId = (item.id || '').trim();
    if (!extId) return null;

    const teamA = cleanCricScoreTeamName(item.t1);
    const teamB = cleanCricScoreTeamName(item.t2);
    const msLower = (item.ms || '').toLowerCase();
    const statusText = (item.status || '').trim();
    const statusLower = statusText.toLowerCase();

    const parsed1 = parseCricScoreText(item.t1s);
    const parsed2 = parseCricScoreText(item.t2s);

    const lifecycle = classifyCricketLifecycle({
      state: msLower === 'result' ? 'Result' : msLower === 'fixture' ? 'Fixture' : msLower || null,
      statusText,
      completeFlag: msLower === 'result',
      hasScores: Boolean(parsed1 || parsed2),
    });
    const matchStatus: MatchLifecycleStatus = lifecycle.matchStatus;
    const isEnded = isTerminalLifecycleStatus(matchStatus);
    const isUpcoming = matchStatus === 'UPCOMING';
    const scheduledStartAt = toUtcIsoString(parseProviderUtcDate(item.dateTimeGMT, statusText));

    if (
      teamA.toLowerCase() === 'tbc' &&
      teamB.toLowerCase() === 'tbc' &&
      !parsed1 &&
      !parsed2
    ) {
      return null;
    }

    const innings: NormalizedInningsSnapshot[] = [];
    if (parsed1) {
      innings.push({
        inningsNumber: 1,
        battingTeam: teamA,
        bowlingTeam: teamB,
        totalRuns: parsed1.runs,
        totalWickets: parsed1.wickets,
        legalBalls: parsed1.legalBalls,
        target: null,
        status: !isEnded && !parsed2 ? 'LIVE' : 'COMPLETED',
        batters: [],
        bowlers: [],
      });
    }
    if (parsed2) {
      innings.push({
        inningsNumber: innings.length + 1,
        battingTeam: teamB,
        bowlingTeam: teamA,
        totalRuns: parsed2.runs,
        totalWickets: parsed2.wickets,
        legalBalls: parsed2.legalBalls,
        target: parsed1 ? parsed1.runs + 1 : null,
        status: isEnded ? 'COMPLETED' : 'LIVE',
        batters: [],
        bowlers: [],
      });
    }

    return {
      externalMatchId: extId,
      provider: this.name,
      name: `${teamA} vs ${teamB}`,
      teamA,
      teamB,
      matchType: normalizeMatchType(item.matchType),
      rawProviderState: item.ms?.trim() || null,
      scheduledStartAt,
      completedAt: isEnded ? new Date().toISOString() : null,
      seriesName: item.series?.trim() || null,
      venue: null,
      statusText: statusText || (isEnded ? 'Completed' : isUpcoming ? 'Upcoming' : 'Live'),
      matchStatus,
      isActivelyPlaying: lifecycle.isActivelyPlaying,
      isBreakOrDelayed: lifecycle.isBreakOrDelayed,
      hasScorecard: false,
      bbbEnabled: false,
      innings,
    };
  }

  /**
   * Lowest-cost endpoint (1 hit total across ~150+ matches) for updating live scores.
   */
  public async fetchLiveScoreUpdates() {
    const res = await this.requestJson<CricScoreItem[]>('/cricScore');
    const rows = Array.isArray(res.data) ? res.data : [];
    const matches = rows
      .map((item) => this.normalizeCricScoreItem(item))
      .filter((m): m is NormalizedLiveMatch => m !== null);

    return {
      matches,
      hitsConsumed: 1,
      hitsToday: res.info?.hitsToday,
      hitsLimit: res.info?.hitsLimit,
    };
  }

  public async fetchMatchDetail(externalMatchId: string) {
    const res = await this.requestJson<
      CricApiMatchRaw & { scorecard?: CricApiScorecardInning[] }
    >('/match_scorecard', { id: externalMatchId });

    const match = res.data
      ? this.normalizeMatchPayload(res.data, res.data.scorecard)
      : null;

    return {
      match,
      // CricAPI bills 10 hits per /match_scorecard call
      hitsConsumed: 10,
      hitsToday: res.info?.hitsToday,
      hitsLimit: res.info?.hitsLimit,
    };
  }
}
