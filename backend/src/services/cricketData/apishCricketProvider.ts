import {
  CricketDataProvider,
  FetchMatchesOptions,
  NormalizedBallEvent,
  NormalizedBatterStat,
  NormalizedBowlerStat,
  NormalizedExtrasDetail,
  NormalizedFowItem,
  NormalizedInningsSnapshot,
  NormalizedLiveMatch,
  NormalizedPartnershipItem,
  NormalizedPowerplayItem,
  NormalizedSquadPlayer,
  NormalizedWinProbability,
  ProviderAccountBalance,
  canonicalPlayerKey,
  canonicalPlayerName,
  oversToLegalBalls,
  redactProviderSecrets,
  sanitizeNonNeg,
} from './types.js';

export class ApishProviderError extends Error {
  constructor(
    message: string,
    public readonly httpStatus: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApishProviderError';
  }
}

interface ApishTeamInnings {
  innings_id?: number;
  runs?: number;
  wickets?: number;
  overs?: number | string;
  declared?: boolean;
  follow_on?: boolean;
}

interface ApishMatchListTeam {
  id?: number;
  name?: string;
  short_name?: string;
  image?: string | null;
  innings?: ApishTeamInnings[];
}

interface ApishMatchListEntry {
  match_id: number;
  series_id?: number;
  series_name?: string;
  description?: string;
  format?: string;
  match_type?: string;
  start_time?: number | string;
  end_time?: number | string;
  state?: string;
  status?: string;
  team1?: ApishMatchListTeam;
  team2?: ApishMatchListTeam;
  venue?: {
    id?: number;
    ground?: string;
    city?: string;
    country?: string;
  };
  current_batting_team_id?: number | null;
}

interface ApishMatchesResponse {
  status?: string;
  type?: string;
  count?: number;
  matches?: ApishMatchListEntry[];
  error?: string;
  message?: string;
}

interface ApishAccountResponse {
  success?: boolean;
  account?: { status?: string };
  credits?: {
    total?: number;
    free?: number;
    plan?: number;
    payg?: number;
    free_resets_at?: string;
  };
  spend?: {
    today?: number;
    this_month?: number;
    period?: number;
  };
}

interface ApishMiniPlayerBat {
  id?: number;
  name?: string;
  runs?: number;
  balls?: number;
  fours?: number;
  sixes?: number;
  dots?: number;
  minutes?: number;
}

interface ApishMiniPlayerBowl {
  id?: number;
  name?: string;
  overs?: number | string;
  maidens?: number;
  runs?: number;
  wickets?: number;
  economy?: number;
  no_balls?: number;
  wides?: number;
}

interface ApishMatchDetailResponse {
  match_id: number;
  description?: string;
  format?: string;
  match_type?: string;
  complete?: boolean;
  state?: string;
  status?: string;
  result?: string | null;
  series_name?: string;
  toss?: {
    winner_id?: number;
    winner_name?: string;
    decision?: string;
  };
  toss_text?: string | null;
  team1?: ApishMatchListTeam;
  team2?: ApishMatchListTeam;
  venue?: {
    ground?: string;
    city?: string;
    country?: string;
  };
  mini_score?: {
    innings_id?: number;
    batting_team?: { id?: number; name?: string; score?: number; wickets?: number };
    striker?: ApishMiniPlayerBat | null;
    non_striker?: ApishMiniPlayerBat | null;
    bowler?: ApishMiniPlayerBowl | null;
    other_bowler?: ApishMiniPlayerBowl | null;
    overs?: number | string;
    target?: number | null;
    current_run_rate?: number;
    required_run_rate?: number;
    partnership?: { runs?: number; balls?: number } | null;
    last_wicket?: string | null;
    recent_overs?: string | null;
    innings_scores?: Array<{
      innings_id?: number;
      team_id?: number;
      team?: string;
      score?: number;
      wickets?: number;
      overs?: number | string;
    }>;
    status?: string;
  } | null;
}

interface ApishScorecardResponse {
  match_id: number;
  status?: string;
  complete?: boolean;
  win_probability?: {
    drawTiePercent?: number;
    team1?: { percent?: number; name?: string; shortName?: string };
    team2?: { percent?: number; name?: string; shortName?: string };
    lastUpdatedOver?: number | null;
  } | null;
  innings?: Array<{
    innings_id?: number;
    batting_team?: { id?: number; name?: string; short_name?: string };
    bowling_team?: { id?: number; name?: string; short_name?: string };
    score?: number;
    wickets?: number;
    overs?: number | string;
    run_rate?: number;
    balls?: number;
    extras?: {
      total?: number;
      byes?: number;
      leg_byes?: number;
      wides?: number;
      no_balls?: number;
      penalty?: number;
    } | null;
    fall_of_wickets?: Array<{
      wicket?: number;
      name?: string;
      score?: number;
      over?: number | string;
    }>;
    partnerships?: Array<{
      batter1?: { name?: string; runs?: number; balls?: number };
      batter2?: { name?: string; runs?: number; balls?: number };
      runs?: number;
      balls?: number;
    }>;
    powerplays?: Array<{
      type?: string;
      from_over?: number | string;
      to_over?: number | string;
      runs?: number;
      wickets?: number | null;
    }>;
    batting?: Array<{
      player_id?: number;
      name?: string;
      captain?: boolean;
      keeper?: boolean;
      runs?: number;
      balls?: number;
      fours?: number;
      sixes?: number;
      dots?: number;
      minutes?: number;
      dismissal?: string | null;
      wicket_code?: string | null;
      did_not_bat?: boolean;
      is_out?: boolean;
    }>;
    bowling?: Array<{
      player_id?: number;
      name?: string;
      captain?: boolean;
      keeper?: boolean;
      overs?: number | string;
      maidens?: number;
      dots?: number;
      runs?: number;
      wickets?: number;
      economy?: number;
      no_balls?: number;
      wides?: number;
    }>;
  }>;
}

interface ApishSquadsResponse {
  match_id?: number;
  teams?: Array<{
    id?: number;
    name?: string;
    short_name?: string;
    players?: {
      playing_xi?: Array<{
        name?: string;
        role?: string;
        captain?: boolean;
        keeper?: boolean;
        image?: string | null;
      }>;
    };
  }>;
}

interface ApishCommentaryResponse {
  match_id: number;
  header?: {
    innings_order?: Array<{
      innings_id?: number;
      batting_team_id?: number;
      batting_team?: string;
      bowling_team_id?: number;
      bowling_team?: string;
    }>;
  };
  items?: Array<{
    type?: string;
    innings_id?: number | null;
    over?: number | null;
    timestamp?: number;
    time?: string;
    text?: string | null;
    events?: string[];
    team?: string | null;
    batter?: { id?: number; name?: string } | null;
    bowler?: { id?: number; name?: string } | null;
  }>;
}

function classifyApishMatchStatus(params: {
  state?: string | null;
  statusText?: string | null;
  complete?: boolean;
  inningsCount: number;
}): { matchStatus: 'UPCOMING' | 'LIVE' | 'COMPLETED'; isActivelyPlaying: boolean; isBreakOrDelayed: boolean } {
  const stateLower = (params.state ?? '').toLowerCase();
  const statusLower = (params.statusText ?? '').toLowerCase();

  const isInPlayOrBreakState =
    stateLower.includes('innings break') ||
    statusLower.includes('innings break') ||
    stateLower.includes('in progress') ||
    stateLower.includes('stumps') ||
    statusLower.includes('stumps') ||
    stateLower.includes('lunch') ||
    stateLower.includes('tea') ||
    stateLower.includes('rain') ||
    stateLower.includes('delay');

  if (
    stateLower === 'complete' ||
    stateLower === 'completed' ||
    stateLower === 'result' ||
    stateLower === 'abandon' ||
    stateLower === 'abandoned' ||
    /\b(won by|match tied|no result|abandoned|match drawn|draw)\b/.test(statusLower) ||
    (Boolean(params.complete) && !isInPlayOrBreakState)
  ) {
    return { matchStatus: 'COMPLETED', isActivelyPlaying: false, isBreakOrDelayed: false };
  }

  const isExplicitLive =
    stateLower.includes('in progress') ||
    stateLower === 'live' ||
    stateLower.includes('stumps') ||
    stateLower.includes('break') ||
    stateLower.includes('lunch') ||
    stateLower.includes('tea') ||
    stateLower.includes('toss') ||
    stateLower.includes('rain') ||
    stateLower.includes('delay') ||
    statusLower.includes('need ') ||
    statusLower.includes('trail by') ||
    statusLower.includes('lead by') ||
    statusLower.includes('stumps') ||
    statusLower.includes('opt to');

  if (
    stateLower === 'preview' ||
    stateLower === 'upcoming' ||
    stateLower === 'scheduled' ||
    (params.inningsCount === 0 && !isExplicitLive)
  ) {
    return { matchStatus: 'UPCOMING', isActivelyPlaying: false, isBreakOrDelayed: false };
  }

  const isPaused =
    stateLower.includes('stumps') ||
    statusLower.includes('stumps') ||
    stateLower.includes('innings break') ||
    statusLower.includes('innings break') ||
    stateLower.includes('lunch') ||
    statusLower.includes('lunch break') ||
    stateLower.includes('tea') ||
    statusLower.includes('tea break') ||
    stateLower.includes('rain') ||
    statusLower.includes('rain') ||
    stateLower.includes('delay') ||
    statusLower.includes('wet outfield') ||
    statusLower.includes('bad light') ||
    statusLower.includes('play stopped');

  return {
    matchStatus: 'LIVE',
    isActivelyPlaying: !isPaused,
    isBreakOrDelayed: isPaused,
  };
}

function formatVenue(venue?: { ground?: string; city?: string; country?: string }): string | null {
  if (!venue) return null;
  const parts = [venue.ground, venue.city, venue.country]
    .map((p) => (p ?? '').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

function isLimitedOversFormat(matchType: string): boolean {
  const upper = matchType.toUpperCase();
  return (
    upper.includes('T20') ||
    upper.includes('ODI') ||
    upper.includes('T10') ||
    upper.includes('LIST A') ||
    upper.includes('HUNDRED')
  );
}

function buildTossText(detail: ApishMatchDetailResponse): string | null {
  if (detail.toss_text && detail.toss_text.trim()) {
    return detail.toss_text.trim();
  }
  if (detail.toss?.winner_name && detail.toss?.decision) {
    return `${detail.toss.winner_name} won the toss and elected to ${detail.toss.decision}`;
  }
  return null;
}

export class ApishCricketProvider implements CricketDataProvider {
  readonly name = 'apish' as const;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly baseUrl = 'https://api.api.sh',
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  private async requestJson<T>(path: string): Promise<T> {
    if (!this.isConfigured()) {
      throw new ApishProviderError('API.SH API key is not configured.', 401, 'NOT_CONFIGURED');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const url = `${this.baseUrl}${path}`;
      const res = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          'x-api-key': this.apiKey!,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      const rawText = await res.text();
      let payload: Record<string, unknown> = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          payload = {};
        }
      }

      if (!res.ok) {
        const msgRaw =
          (typeof payload.error === 'string' && payload.error) ||
          (typeof payload.message === 'string' && payload.message) ||
          (typeof payload.detail === 'string' && payload.detail) ||
          `API.SH HTTP ${res.status}`;
        const safeMsg = redactProviderSecrets(msgRaw, [this.apiKey!]);
        throw new ApishProviderError(safeMsg, res.status, typeof payload.code === 'string' ? payload.code : undefined);
      }

      return payload as unknown as T;
    } catch (err: unknown) {
      if (err instanceof ApishProviderError) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new ApishProviderError(
        redactProviderSecrets(`API.SH network error: ${msg}`, [this.apiKey!]),
        503,
        'NETWORK_ERROR',
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async fetchAccountBalance(): Promise<ProviderAccountBalance> {
    const data = await this.requestJson<ApishAccountResponse>('/v1/account');
    const remaining =
      typeof data.credits?.total === 'number' ? data.credits.total : null;
    const monthSpend =
      typeof data.spend?.this_month === 'number' ? data.spend.this_month : null;
    const inferredTotal =
      remaining !== null && monthSpend !== null
        ? remaining + monthSpend
        : typeof data.credits?.free === 'number'
          ? data.credits.free
          : remaining;
    return {
      creditsRemaining: remaining,
      creditsTotalLimit: inferredTotal,
      todaySpend: typeof data.spend?.today === 'number' ? data.spend.today : null,
      monthlySpend: monthSpend,
    };
  }

  private normalizeListEntry(entry: ApishMatchListEntry): NormalizedLiveMatch {
    const teamA = entry.team1?.name?.trim() || entry.team1?.short_name?.trim() || 'Team A';
    const teamB = entry.team2?.name?.trim() || entry.team2?.short_name?.trim() || 'Team B';
    const matchType = String(entry.format || entry.match_type || 'MATCH').toUpperCase();
    const statusText = entry.status?.trim() || entry.state?.trim() || 'Scheduled';

    const combinedInnings: Array<{
      inningsId: number;
      battingTeam: string;
      bowlingTeam: string;
      runs: number;
      wickets: number;
      legalBalls: number;
    }> = [];

    for (const inn of entry.team1?.innings ?? []) {
      combinedInnings.push({
        inningsId: inn.innings_id ?? combinedInnings.length + 1,
        battingTeam: teamA,
        bowlingTeam: teamB,
        runs: Number(inn.runs ?? 0),
        wickets: Number(inn.wickets ?? 0),
        legalBalls: oversToLegalBalls(inn.overs),
      });
    }

    for (const inn of entry.team2?.innings ?? []) {
      combinedInnings.push({
        inningsId: inn.innings_id ?? combinedInnings.length + 1,
        battingTeam: teamB,
        bowlingTeam: teamA,
        runs: Number(inn.runs ?? 0),
        wickets: Number(inn.wickets ?? 0),
        legalBalls: oversToLegalBalls(inn.overs),
      });
    }

    combinedInnings.sort((a, b) => a.inningsId - b.inningsId);

    const { matchStatus, isActivelyPlaying, isBreakOrDelayed } = classifyApishMatchStatus({
      state: entry.state,
      statusText,
      complete: false,
      inningsCount: combinedInnings.length,
    });

    const innings: NormalizedInningsSnapshot[] = combinedInnings.map((inn, idx) => {
      const inningsNumber = idx + 1;
      const isLatest = idx === combinedInnings.length - 1;
      const target =
        isLimitedOversFormat(matchType) && inningsNumber === 2 && combinedInnings[0]
          ? combinedInnings[0].runs + 1
          : null;

      return {
        inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        totalRuns: inn.runs,
        totalWickets: inn.wickets,
        legalBalls: inn.legalBalls,
        target,
        status: matchStatus === 'LIVE' && isLatest ? 'LIVE' : 'COMPLETED',
        batters: [],
        bowlers: [],
      };
    });

    const maxLegal =
      matchType === 'ODI' || matchType === 'LIST A'
        ? 300
        : matchType === 'T10'
          ? 60
          : isLimitedOversFormat(matchType)
            ? 120
            : 0;
    const chaseWon =
      isLimitedOversFormat(matchType) &&
      innings.length >= 2 &&
      innings[1].target !== null &&
      innings[1].totalRuns >= innings[1].target;
    const secondInnExhausted =
      maxLegal > 0 &&
      innings.length >= 2 &&
      (innings[1].totalWickets >= 10 || innings[1].legalBalls >= maxLegal);

    const finalMatchStatus: 'UPCOMING' | 'LIVE' | 'COMPLETED' =
      chaseWon || secondInnExhausted ? 'COMPLETED' : matchStatus;
    if (finalMatchStatus === 'COMPLETED') {
      for (const inn of innings) inn.status = 'COMPLETED';
    }

    return {
      externalMatchId: String(entry.match_id),
      provider: 'apish',
      name: `${teamA} vs ${teamB}`,
      teamA,
      teamB,
      teamALogo: entry.team1?.image || null,
      teamBLogo: entry.team2?.image || null,
      tossText: null,
      matchType,
      seriesName: entry.series_name?.trim() || null,
      venue: formatVenue(entry.venue),
      statusText,
      matchStatus: finalMatchStatus,
      isActivelyPlaying: finalMatchStatus === 'COMPLETED' ? false : isActivelyPlaying,
      isBreakOrDelayed: finalMatchStatus === 'COMPLETED' ? false : isBreakOrDelayed,
      detailLevel: 'list',
      hasScorecard: false,
      bbbEnabled: false,
      fetchedAt: new Date().toISOString(),
      innings,
    };
  }

  async fetchCurrentMatches(options?: FetchMatchesOptions): Promise<{
    matches: NormalizedLiveMatch[];
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }> {
    let hitsConsumed = 0;
    const byId = new Map<number, NormalizedLiveMatch>();

    const budgetAllows = (): boolean =>
      options?.remainingDailyBudget === undefined ||
      options.remainingDailyBudget >= hitsConsumed + 1;

    // 1. Live matches (priority)
    const liveRes = await this.requestJson<ApishMatchesResponse>(
      '/cricbuzz/v1/matches?status=live&type=all',
    );
    hitsConsumed += 1;

    // Optional upcoming & recent when explicitly requested and within budget
    const addEntries = (entries: ApishMatchListEntry[] | undefined, forceStatus?: 'UPCOMING' | 'COMPLETED') => {
      for (const entry of entries ?? []) {
        if (!entry?.match_id) continue;
        const normalized = this.normalizeListEntry(entry);
        if (forceStatus === 'COMPLETED' && normalized.matchStatus !== 'COMPLETED') {
          normalized.matchStatus = 'COMPLETED';
          normalized.isActivelyPlaying = false;
          normalized.innings = normalized.innings.map((inn) => ({
            ...inn,
            status: 'COMPLETED',
          }));
        } else if (forceStatus === 'UPCOMING' && normalized.innings.length === 0) {
          normalized.matchStatus = 'UPCOMING';
          normalized.isActivelyPlaying = false;
        }
        byId.set(entry.match_id, normalized);
      }
    };

    if (options?.includeUpcoming && budgetAllows()) {
      try {
        const upRes = await this.requestJson<ApishMatchesResponse>(
          '/cricbuzz/v1/matches?status=upcoming&type=all',
        );
        hitsConsumed += 1;
        addEntries(upRes.matches, 'UPCOMING');
      } catch (err) {
        if (
          err instanceof ApishProviderError &&
          (err.httpStatus === 401 || err.httpStatus === 402 || err.httpStatus === 403)
        ) {
          throw err;
        }
      }
    }

    if (options?.includeRecent && budgetAllows()) {
      try {
        const recRes = await this.requestJson<ApishMatchesResponse>(
          '/cricbuzz/v1/matches?status=recent&type=all',
        );
        hitsConsumed += 1;
        addEntries(recRes.matches, 'COMPLETED');
      } catch (err) {
        if (
          err instanceof ApishProviderError &&
          (err.httpStatus === 401 || err.httpStatus === 402 || err.httpStatus === 403)
        ) {
          throw err;
        }
      }
    }

    // Live entries applied last so active live state overrides stale recent/upcoming listings
    addEntries(liveRes.matches);

    return {
      matches: Array.from(byId.values()),
      hitsConsumed,
    };
  }

  async fetchLiveScoreUpdates(): Promise<{
    matches: NormalizedLiveMatch[];
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }> {
    const liveRes = await this.requestJson<ApishMatchesResponse>(
      '/cricbuzz/v1/matches?status=live&type=all',
    );
    const matches = (liveRes.matches ?? [])
      .filter((e) => Boolean(e?.match_id))
      .map((e) => this.normalizeListEntry(e));
    return {
      matches,
      hitsConsumed: 1,
    };
  }

  private parseCommentaryBalls(
    externalMatchId: string,
    commentary: ApishCommentaryResponse | null,
    inningsList: NormalizedInningsSnapshot[],
    inningsIdMap: Map<number, number>,
    fallbackBatter: string,
    fallbackBowler: string,
  ): NormalizedBallEvent[] {
    if (!commentary?.items || commentary.items.length === 0) {
      return [];
    }

    const ballItems = commentary.items
      .filter((item) => {
        if (item.over === null || item.over === undefined) return false;
        if (item.type && item.type !== 'commentary') return false;
        return Boolean(
          item.batter?.name ||
            item.bowler?.name ||
            (Array.isArray(item.events) && item.events.length > 0) ||
            (item.text && /\bto\b/.test(item.text)),
        );
      })
      .slice()
      .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));

    const events: NormalizedBallEvent[] = [];

    for (const item of ballItems) {
      const overRaw = String(item.over);
      const [ovStr, ballStr] = overRaw.split('.');
      const overNum = Math.max(0, Number.parseInt(ovStr || '0', 10) || 0);
      const ballNum = Math.min(6, Math.max(1, Number.parseInt(ballStr || '1', 10) || 1));

      const rawInningsId = item.innings_id ?? 1;
      const mappedInnings =
        inningsIdMap.get(rawInningsId) ??
        (inningsList.some((inn) => inn.inningsNumber === rawInningsId)
          ? rawInningsId
          : inningsList[inningsList.length - 1]?.inningsNumber ?? 1);

      const text = (item.text ?? '').trim();
      const eventsUpper = (item.events ?? []).map((e) => String(e).toUpperCase().trim());

      // Extract short outcome snippet after "Bowler to Batter,"
      const commaIdx = text.indexOf(',');
      const outcomeClause = commaIdx >= 0 ? text.slice(commaIdx + 1) : text;
      const shortOutcome = outcomeClause.split(',').slice(0, 2).join(',').trim();

      const isWide =
        eventsUpper.includes('WIDE') ||
        eventsUpper.includes('WD') ||
        /\b(\d+\s+)?wides?\b/i.test(shortOutcome);
      const isNoBall =
        eventsUpper.includes('NB') ||
        eventsUpper.includes('NO BALL') ||
        eventsUpper.includes('NOBALL') ||
        /\bno\s*ball\b/i.test(shortOutcome);
      const isLegal = !isWide && !isNoBall;
      const extraType: 'NONE' | 'WIDE' | 'NO_BALL' = isWide
        ? 'WIDE'
        : isNoBall
          ? 'NO_BALL'
          : 'NONE';

      const isWicket =
        eventsUpper.some(
          (e) =>
            e === 'WICKET' ||
            e === 'OUT' ||
            e.includes('WICKET') ||
            e === 'RUNOUT' ||
            e === 'STUMPED' ||
            e === 'BOWLED' ||
            e === 'CAUGHT' ||
            e === 'LBW',
        ) || /\bout\b/i.test(shortOutcome);

      let wicketType: NormalizedBallEvent['wicketType'] = 'NONE';
      if (isWicket) {
        if (eventsUpper.includes('BOWLED') || /\bbowled\b/i.test(shortOutcome)) {
          wicketType = 'BOWLED';
        } else if (eventsUpper.includes('LBW') || /\blbw\b/i.test(shortOutcome)) {
          wicketType = 'LBW';
        } else if (eventsUpper.includes('RUNOUT') || /\brun\s*out\b/i.test(shortOutcome)) {
          wicketType = 'RUN_OUT';
        } else if (eventsUpper.includes('STUMPED') || /\bstumped\b/i.test(shortOutcome)) {
          wicketType = 'STUMPED';
        } else {
          wicketType = 'CAUGHT';
        }
      }

      let runs = 0;
      let extras = 0;
      const isSix = eventsUpper.includes('SIX') || /\bSIX\b/i.test(shortOutcome);
      const isFour = !isSix && (eventsUpper.includes('FOUR') || /\bFOUR\b/i.test(shortOutcome));
      const isByesOrLegByes = /\b(leg\s*byes?|byes?)\b/i.test(shortOutcome);

      if (isSix) {
        runs = 6;
        extras = isNoBall ? 1 : 0;
      } else if (isFour) {
        if (isByesOrLegByes) {
          runs = 0;
          extras = 4;
        } else {
          runs = 4;
          extras = isNoBall ? 1 : isWide ? 1 : 0;
        }
      } else {
        const numericMatch = shortOutcome.match(/\b([1-6])\s+(?:runs?|wides?|leg\s*byes?|byes?)\b/i);
        const numericEvent = eventsUpper.find((e) => /^[1-6]$/.test(e));
        const count = numericMatch
          ? Number.parseInt(numericMatch[1], 10)
          : numericEvent
            ? Number.parseInt(numericEvent, 10)
            : 0;

        if (isWide) {
          runs = 0;
          extras = Math.max(1, count);
        } else if (isNoBall) {
          extras = 1;
          runs = count;
        } else if (isByesOrLegByes) {
          runs = 0;
          extras = Math.max(1, count);
        } else {
          runs = count;
          extras = 0;
        }
      }

      let batterName = item.batter?.name?.trim() || '';
      let bowlerName = item.bowler?.name?.trim() || '';
      if ((!batterName || !bowlerName) && commaIdx > 0) {
        const headerPart = text.slice(0, commaIdx);
        const toMatch = headerPart.match(/^(.+?)\s+to\s+(.+)$/i);
        if (toMatch) {
          if (!bowlerName) bowlerName = toMatch[1].trim();
          if (!batterName) batterName = toMatch[2].trim();
        }
      }

      const keyStamp = item.timestamp ?? `${events.length}`;
      events.push({
        externalBallKey: `apish:${externalMatchId}:${mappedInnings}:${overRaw}:${keyStamp}`,
        innings: mappedInnings,
        over: overNum,
        ball: ballNum,
        batter: batterName || fallbackBatter,
        bowler: bowlerName || fallbackBowler,
        runs,
        extras,
        extraType,
        isWicket,
        wicketType,
        isLegal,
        commentaryText: text || undefined,
      });
    }

    return events;
  }

  async fetchQuickMatchSummary(externalMatchId: string): Promise<{
    match: NormalizedLiveMatch | null;
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }> {
    const cleanId = encodeURIComponent(externalMatchId);
    let detail: ApishMatchDetailResponse;
    try {
      detail = await this.requestJson<ApishMatchDetailResponse>(`/cricbuzz/v1/match?match_id=${cleanId}`);
    } catch (err) {
      if (err instanceof ApishProviderError && err.httpStatus === 404) {
        return { match: null, hitsConsumed: 0 };
      }
      throw err;
    }

    return {
      match: this.normalizeFromDetailAndOptionalCards(detail, null, null, null),
      hitsConsumed: 1,
    };
  }

  async fetchMatchSquads(externalMatchId: string): Promise<{
    playingXi: {
      teamA: NormalizedSquadPlayer[];
      teamB: NormalizedSquadPlayer[];
    } | null;
    hitsConsumed: number;
  }> {
    const cleanId = encodeURIComponent(externalMatchId);
    const res = await this.requestJson<ApishSquadsResponse>(`/cricbuzz/v1/squads?match_id=${cleanId}`);
    const teams = res.teams ?? [];
    const mapPlayers = (list?: NonNullable<ApishSquadsResponse['teams']>[number]['players']): NormalizedSquadPlayer[] =>
      (list?.playing_xi ?? [])
        .filter((p) => Boolean(p?.name))
        .map((p) => ({
          name: p.name!.trim(),
          role: p.role?.trim() || null,
          isCaptain: Boolean(p.captain),
          isKeeper: Boolean(p.keeper),
          image: p.image || null,
        }));

    return {
      playingXi: {
        teamA: mapPlayers(teams[0]?.players),
        teamB: mapPlayers(teams[1]?.players),
      },
      hitsConsumed: 1,
    };
  }

  async fetchMatchDetail(
    externalMatchId: string,
    options?: { includeSquads?: boolean },
  ): Promise<{
    match: NormalizedLiveMatch | null;
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }> {
    const cleanId = encodeURIComponent(externalMatchId);

    const [matchRes, scorecardRes, commentaryRes, squadsRes] = await Promise.allSettled([
      this.requestJson<ApishMatchDetailResponse>(`/cricbuzz/v1/match?match_id=${cleanId}`),
      this.requestJson<ApishScorecardResponse>(`/cricbuzz/v1/scorecard?match_id=${cleanId}`),
      this.requestJson<ApishCommentaryResponse>(`/cricbuzz/v1/commentary?match_id=${cleanId}`),
      options?.includeSquads
        ? this.requestJson<ApishSquadsResponse>(`/cricbuzz/v1/squads?match_id=${cleanId}`)
        : Promise.resolve(null),
    ]);

    let hitsConsumed = 0;
    if (matchRes.status === 'fulfilled') hitsConsumed += 1;
    if (scorecardRes.status === 'fulfilled') hitsConsumed += 1;
    if (commentaryRes.status === 'fulfilled') hitsConsumed += 1;
    if (options?.includeSquads && squadsRes.status === 'fulfilled' && squadsRes.value) {
      hitsConsumed += 1;
    }

    for (const res of [matchRes, scorecardRes, commentaryRes, squadsRes]) {
      if (res.status === 'rejected' && res.reason instanceof ApishProviderError) {
        if ([401, 402, 403, 429].includes(res.reason.httpStatus)) {
          throw res.reason;
        }
      }
    }

    if (matchRes.status === 'rejected') {
      if (matchRes.reason instanceof ApishProviderError && matchRes.reason.httpStatus === 404) {
        return { match: null, hitsConsumed };
      }
      throw matchRes.reason;
    }

    const detail = matchRes.value;
    const scorecard = scorecardRes.status === 'fulfilled' ? scorecardRes.value : null;
    const commentary = commentaryRes.status === 'fulfilled' ? commentaryRes.value : null;
    const squads = squadsRes.status === 'fulfilled' ? squadsRes.value : null;

    return {
      match: this.normalizeFromDetailAndOptionalCards(detail, scorecard, commentary, squads),
      hitsConsumed,
    };
  }

  private normalizeFromDetailAndOptionalCards(
    detail: ApishMatchDetailResponse,
    scorecard: ApishScorecardResponse | null,
    commentary: ApishCommentaryResponse | null,
    squads: ApishSquadsResponse | null,
  ): NormalizedLiveMatch {
    const teamA = detail.team1?.name?.trim() || detail.team1?.short_name?.trim() || 'Team A';
    const teamB = detail.team2?.name?.trim() || detail.team2?.short_name?.trim() || 'Team B';
    const matchType = String(detail.format || detail.match_type || 'MATCH').toUpperCase();
    const statusText = detail.result?.trim() || detail.status?.trim() || detail.state?.trim() || 'Scheduled';

    const mini = detail.mini_score ?? null;
    const strikerExtId = mini?.striker?.id ?? null;
    const nonStrikerExtId = mini?.non_striker?.id ?? null;
    const strikerName = mini?.striker?.name ? canonicalPlayerName(mini.striker.name) : '';
    const nonStrikerName = mini?.non_striker?.name ? canonicalPlayerName(mini.non_striker.name) : '';
    const currentBowlerExtId = mini?.bowler?.id ?? null;
    const currentBowlerName = mini?.bowler?.name ? canonicalPlayerName(mini.bowler.name) : '';
    const otherBowlerName = mini?.other_bowler?.name ? canonicalPlayerName(mini.other_bowler.name) : '';

    // Detect recently dismissed batter name from last_wicket string (e.g. "Harmanpreet Kaur c X b Y 34(22)")
    const extractDismissedKey = (lastWkt?: string | null): string | null => {
      if (!lastWkt) return null;
      const m = lastWkt.trim().match(/^([A-Za-zÀ-ÖØ-öø-ÿ.' -]+?)\s+(?:c\b|b\b|lbw\b|run out\b|st\b|hit wicket\b)/i);
      return m?.[1] ? canonicalPlayerKey(m[1]) : null;
    };
    const miniDismissedKey = extractDismissedKey(mini?.last_wicket);

    const rawScorecardInnings = (scorecard?.innings ?? [])
      .slice()
      .sort((a, b) => (a.innings_id ?? 0) - (b.innings_id ?? 0));

    const { matchStatus, isActivelyPlaying, isBreakOrDelayed } = classifyApishMatchStatus({
      state: detail.state,
      statusText,
      complete: Boolean(detail.complete || scorecard?.complete),
      inningsCount: rawScorecardInnings.length || mini?.innings_scores?.length || 0,
    });

    const inningsIdMap = new Map<number, number>();
    const inningsSnapshots: NormalizedInningsSnapshot[] = rawScorecardInnings.map((inn, idx) => {
      const inningsNumber = idx + 1;
      if (typeof inn.innings_id === 'number') {
        inningsIdMap.set(inn.innings_id, inningsNumber);
      }

      const battingTeam = inn.batting_team?.name?.trim() || (idx % 2 === 0 ? teamA : teamB);
      const bowlingTeam = inn.bowling_team?.name?.trim() || (battingTeam === teamA ? teamB : teamA);
      const isLatest = idx === rawScorecardInnings.length - 1;
      const isMiniMatching = Boolean(
        mini &&
          (mini.innings_id === inn.innings_id ||
            (isLatest && mini.batting_team?.id === inn.batting_team?.id)),
      );

      const scLegalBalls =
        typeof inn.balls === 'number' && inn.balls >= 0
          ? inn.balls
          : oversToLegalBalls(inn.overs);
      const miniLegalBalls = isMiniMatching ? oversToLegalBalls(mini?.overs) : 0;
      const useMiniTotals = Boolean(isMiniMatching && miniLegalBalls >= scLegalBalls);

      const totalRuns = sanitizeNonNeg(
        useMiniTotals && mini?.batting_team?.score != null ? mini.batting_team.score : inn.score,
      );
      const totalWickets = sanitizeNonNeg(
        useMiniTotals && mini?.batting_team?.wickets != null ? mini.batting_team.wickets : inn.wickets,
        10,
      );
      const legalBalls = sanitizeNonNeg(useMiniTotals ? miniLegalBalls : scLegalBalls);

      const target =
        isMiniMatching && mini?.target
          ? Number(mini.target)
          : isLimitedOversFormat(matchType) && inningsNumber === 2 && rawScorecardInnings[0]
            ? Number(rawScorecardInnings[0].score ?? 0) + 1
            : null;

      const batters: NormalizedBatterStat[] = [];
      const seenBatterIds = new Set<string>();
      const yetToBat: Array<{ name: string; isCaptain?: boolean; isKeeper?: boolean }> = [];
      let orderIdx = 1;
      for (const b of inn.batting ?? []) {
        const bName = b.name ? canonicalPlayerName(b.name) : '';
        if (!bName) continue;
        const bKey = canonicalPlayerKey(bName);
        const dedupKey = b.player_id ? `id:${b.player_id}` : `name:${bKey}`;
        if (seenBatterIds.has(dedupKey) || seenBatterIds.has(`name:${bKey}`)) continue;
        seenBatterIds.add(dedupKey);
        seenBatterIds.add(`name:${bKey}`);

        const isCurrentBat =
          (strikerExtId && b.player_id === strikerExtId) ||
          (nonStrikerExtId && b.player_id === nonStrikerExtId) ||
          Boolean(strikerName && bKey === canonicalPlayerKey(strikerName)) ||
          Boolean(nonStrikerName && bKey === canonicalPlayerKey(nonStrikerName));
        const isDnb = Boolean(b.did_not_bat && !isCurrentBat && (b.balls ?? 0) === 0 && (b.runs ?? 0) === 0);

        if (isDnb) {
          yetToBat.push({
            name: bName,
            isCaptain: Boolean(b.captain),
            isKeeper: Boolean(b.keeper),
          });
        }

        const dismissal = b.dismissal?.trim() || null;
        const wicketCode = (b.wicket_code ?? '').toLowerCase();
        const notOut =
          isDnb ||
          b.is_out === false ||
          (!dismissal && !wicketCode) ||
          dismissal?.toLowerCase().startsWith('batting') ||
          dismissal?.toLowerCase() === 'not out';

        const isStrikerMatch = Boolean(
          !notOut
            ? false
            : (strikerExtId && b.player_id === strikerExtId) ||
                (strikerName && bKey === canonicalPlayerKey(strikerName)),
        );

        batters.push({
          externalPlayerId: b.player_id ?? null,
          name: bName,
          team: battingTeam,
          runs: sanitizeNonNeg(b.runs),
          balls: sanitizeNonNeg(b.balls),
          fours: sanitizeNonNeg(b.fours),
          sixes: sanitizeNonNeg(b.sixes),
          dots: sanitizeNonNeg(b.dots),
          minutes: sanitizeNonNeg(b.minutes),
          didNotBat: isDnb,
          isCaptain: Boolean(b.captain),
          isKeeper: Boolean(b.keeper),
          battingOrder: orderIdx++,
          isOut: !notOut,
          dismissalText: isDnb ? null : dismissal,
          isStriker: isStrikerMatch,
        });
      }

      const bowlers: NormalizedBowlerStat[] = [];
      const seenBowlerIds = new Set<string>();
      for (const bw of inn.bowling ?? []) {
        const bwName = bw.name ? canonicalPlayerName(bw.name) : '';
        if (!bwName) continue;
        const bwKey = canonicalPlayerKey(bwName);
        const dedupKey = bw.player_id ? `id:${bw.player_id}` : `name:${bwKey}`;
        if (seenBowlerIds.has(dedupKey) || seenBowlerIds.has(`name:${bwKey}`)) continue;
        seenBowlerIds.add(dedupKey);
        seenBowlerIds.add(`name:${bwKey}`);

        bowlers.push({
          externalPlayerId: bw.player_id ?? null,
          name: bwName,
          team: bowlingTeam,
          legalBallsBowled: oversToLegalBalls(bw.overs),
          maidens: sanitizeNonNeg(bw.maidens),
          dots: sanitizeNonNeg(bw.dots),
          runsConceded: sanitizeNonNeg(bw.runs),
          wickets: sanitizeNonNeg(bw.wickets, 10),
          wides: sanitizeNonNeg(bw.wides),
          noBalls: sanitizeNonNeg(bw.no_balls),
          isCaptain: Boolean(bw.captain),
          isKeeper: Boolean(bw.keeper),
          isCurrent: Boolean(
            (currentBowlerExtId && bw.player_id === currentBowlerExtId) ||
              (currentBowlerName && bwKey === canonicalPlayerKey(currentBowlerName)),
          ),
        });
      }

      const extrasDetail: NormalizedExtrasDetail | null = inn.extras
        ? {
            total: Number(inn.extras.total ?? 0),
            byes: Number(inn.extras.byes ?? 0),
            legByes: Number(inn.extras.leg_byes ?? 0),
            wides: Number(inn.extras.wides ?? 0),
            noBalls: Number(inn.extras.no_balls ?? 0),
            penalty: Number(inn.extras.penalty ?? 0),
          }
        : null;

      const fallOfWickets: NormalizedFowItem[] = (inn.fall_of_wickets ?? []).map((f, fIdx) => ({
        wicket: Number(f.wicket ?? fIdx + 1),
        name: (f.name ?? 'Batter').trim(),
        score: Number(f.score ?? 0),
        over: String(f.over ?? '0'),
      }));

      const partnerships: NormalizedPartnershipItem[] = (inn.partnerships ?? []).map((p) => ({
        batter1Name: (p.batter1?.name ?? '').trim(),
        batter1Runs: Number(p.batter1?.runs ?? 0),
        batter1Balls: Number(p.batter1?.balls ?? 0),
        batter2Name: (p.batter2?.name ?? '').trim(),
        batter2Runs: Number(p.batter2?.runs ?? 0),
        batter2Balls: Number(p.batter2?.balls ?? 0),
        runs: Number(p.runs ?? 0),
        balls: Number(p.balls ?? 0),
      }));

      const powerplays: NormalizedPowerplayItem[] = (inn.powerplays ?? []).map((pp) => ({
        type: (pp.type ?? 'Powerplay').trim(),
        fromOver: pp.from_over ?? 0,
        toOver: pp.to_over ?? 0,
        runs: Number(pp.runs ?? 0),
        wickets: pp.wickets ?? null,
      }));

      return {
        inningsNumber,
        battingTeam,
        bowlingTeam,
        totalRuns,
        totalWickets,
        legalBalls,
        target,
        status: matchStatus === 'LIVE' && isLatest ? 'LIVE' : 'COMPLETED',
        batters,
        bowlers,
        partnershipRuns: isMiniMatching ? (mini?.partnership?.runs ?? null) : null,
        partnershipBalls: isMiniMatching ? (mini?.partnership?.balls ?? null) : null,
        lastWicketText: isMiniMatching ? (mini?.last_wicket?.trim() || null) : null,
        recentOversText: isMiniMatching ? (mini?.recent_overs?.trim() || null) : null,
        extrasDetail,
        fallOfWickets,
        partnerships,
        powerplays,
        yetToBat,
      };
    });

    // Quick path (/cricbuzz/v1/match without /scorecard) or scorecard empty yet mini_score active
    if (inningsSnapshots.length === 0 && mini) {
      const miniScores = (mini.innings_scores ?? []).slice().sort((a, b) => (a.innings_id ?? 0) - (b.innings_id ?? 0));
      const activeBtId = mini.batting_team?.id;
      const activeBtName =
        mini.batting_team?.name?.trim() ||
        (activeBtId === detail.team2?.id ? teamB : teamA);
      const activeBwTeam = activeBtName === teamA ? teamB : teamA;

      const buildActiveBattersAndBowlers = (btName: string, bwTeam: string) => {
        const batters: NormalizedBatterStat[] = [];
        const seenQuickIds = new Set<string>();
        const pushQuickBatter = (rawBat: ApishMiniPlayerBat | null | undefined, isStriker: boolean) => {
          if (!rawBat?.name) return;
          const cleanName = canonicalPlayerName(rawBat.name);
          if (!cleanName) return;
          const key = canonicalPlayerKey(cleanName);
          // Guard against lagging mini_score returning a player who just fell in last_wicket
          if (miniDismissedKey && key === miniDismissedKey) return;
          const dedupId = rawBat.id ? `id:${rawBat.id}` : `name:${key}`;
          if (seenQuickIds.has(dedupId) || seenQuickIds.has(`name:${key}`)) return;
          seenQuickIds.add(dedupId);
          seenQuickIds.add(`name:${key}`);
          batters.push({
            externalPlayerId: rawBat.id ?? null,
            name: cleanName,
            team: btName,
            runs: sanitizeNonNeg(rawBat.runs),
            balls: sanitizeNonNeg(rawBat.balls),
            fours: sanitizeNonNeg(rawBat.fours),
            sixes: sanitizeNonNeg(rawBat.sixes),
            dots: sanitizeNonNeg(rawBat.dots),
            minutes: sanitizeNonNeg(rawBat.minutes),
            isOut: false,
            dismissalText: 'batting',
            isStriker,
          });
        };

        pushQuickBatter(mini.striker, true);
        pushQuickBatter(mini.non_striker, false);

        const bowlers: NormalizedBowlerStat[] = [];
        const seenQuickBowlers = new Set<string>();
        const pushQuickBowler = (rawBw: ApishMiniPlayerBowl | null | undefined, isCurrent: boolean) => {
          if (!rawBw?.name) return;
          const cleanName = canonicalPlayerName(rawBw.name);
          if (!cleanName) return;
          const key = canonicalPlayerKey(cleanName);
          const dedupId = rawBw.id ? `id:${rawBw.id}` : `name:${key}`;
          if (seenQuickBowlers.has(dedupId) || seenQuickBowlers.has(`name:${key}`)) return;
          seenQuickBowlers.add(dedupId);
          seenQuickBowlers.add(`name:${key}`);
          bowlers.push({
            externalPlayerId: rawBw.id ?? null,
            name: cleanName,
            team: bwTeam,
            legalBallsBowled: oversToLegalBalls(rawBw.overs),
            maidens: sanitizeNonNeg(rawBw.maidens),
            runsConceded: sanitizeNonNeg(rawBw.runs),
            wickets: sanitizeNonNeg(rawBw.wickets, 10),
            wides: sanitizeNonNeg(rawBw.wides),
            noBalls: sanitizeNonNeg(rawBw.no_balls),
            isCurrent,
          });
        };

        pushQuickBowler(mini.bowler, true);
        pushQuickBowler(mini.other_bowler, false);
        return { batters, bowlers };
      };

      if (miniScores.length > 0) {
        miniScores.forEach((isc, idx) => {
          const inningsNumber = idx + 1;
          const isLatest = idx === miniScores.length - 1;
          const btName =
            isc.team_id === detail.team1?.id
              ? teamA
              : isc.team_id === detail.team2?.id
                ? teamB
                : isLatest
                  ? activeBtName
                  : idx % 2 === 0
                    ? teamA
                    : teamB;
          const bwTeam = btName === teamA ? teamB : teamA;
          const isMiniCurr = Boolean(isLatest || isc.innings_id === mini.innings_id);
          const { batters, bowlers } = isMiniCurr
            ? buildActiveBattersAndBowlers(btName, bwTeam)
            : { batters: [], bowlers: [] };

          const totalRuns = isMiniCurr && mini.batting_team?.score != null
            ? Number(mini.batting_team.score)
            : Number(isc.score ?? 0);
          const totalWickets = isMiniCurr && mini.batting_team?.wickets != null
            ? Number(mini.batting_team.wickets)
            : Number(isc.wickets ?? 0);
          const legalBalls = isMiniCurr && mini.overs != null
            ? oversToLegalBalls(mini.overs)
            : oversToLegalBalls(isc.overs);
          const target =
            isMiniCurr && mini.target
              ? Number(mini.target)
              : isLimitedOversFormat(matchType) && inningsNumber === 2 && miniScores[0]
                ? Number(miniScores[0].score ?? 0) + 1
                : null;

          inningsSnapshots.push({
            inningsNumber,
            battingTeam: btName,
            bowlingTeam: bwTeam,
            totalRuns,
            totalWickets,
            legalBalls,
            target,
            status: matchStatus === 'LIVE' && isLatest ? 'LIVE' : 'COMPLETED',
            batters,
            bowlers,
            partnershipRuns: isMiniCurr ? (mini.partnership?.runs ?? null) : null,
            partnershipBalls: isMiniCurr ? (mini.partnership?.balls ?? null) : null,
            lastWicketText: isMiniCurr ? (mini.last_wicket?.trim() || null) : null,
            recentOversText: isMiniCurr ? (mini.recent_overs?.trim() || null) : null,
          });
        });
      } else if (mini.batting_team) {
        const { batters, bowlers } = buildActiveBattersAndBowlers(activeBtName, activeBwTeam);
        inningsSnapshots.push({
          inningsNumber: 1,
          battingTeam: activeBtName,
          bowlingTeam: activeBwTeam,
          totalRuns: Number(mini.batting_team.score ?? 0),
          totalWickets: Number(mini.batting_team.wickets ?? 0),
          legalBalls: oversToLegalBalls(mini.overs),
          target: mini.target ?? null,
          status: matchStatus === 'LIVE' ? 'LIVE' : 'COMPLETED',
          batters,
          bowlers,
          partnershipRuns: mini.partnership?.runs ?? null,
          partnershipBalls: mini.partnership?.balls ?? null,
          lastWicketText: mini.last_wicket?.trim() || null,
          recentOversText: mini.recent_overs?.trim() || null,
        });
      }
    }

    const balls = this.parseCommentaryBalls(
      String(detail.match_id),
      commentary,
      inningsSnapshots,
      inningsIdMap,
      strikerName || 'Batter',
      currentBowlerName || 'Bowler',
    );

    const hasScorecard = Boolean(scorecard) && inningsSnapshots.some(
      (i) => i.batters.length > 0 || i.bowlers.length > 0,
    );

    let playingXi: NormalizedLiveMatch['playingXi'] = null;
    if (squads?.teams && squads.teams.length > 0) {
      const toXi = (players?: NonNullable<ApishSquadsResponse['teams']>[number]['players']): NormalizedSquadPlayer[] =>
        (players?.playing_xi ?? [])
          .filter((p) => Boolean(p?.name))
          .map((p) => ({
            name: p.name!.trim(),
            role: p.role?.trim() || null,
            isCaptain: Boolean(p.captain),
            isKeeper: Boolean(p.keeper),
            image: p.image || null,
          }));
      const tA = squads.teams.find((t) => t.id === detail.team1?.id) ?? squads.teams[0];
      const tB = squads.teams.find((t) => t.id === detail.team2?.id) ?? squads.teams[1];
      playingXi = {
        teamA: toXi(tA?.players),
        teamB: toXi(tB?.players),
      };
    }

    const winProbability: NormalizedWinProbability | null =
      scorecard?.win_probability?.team1 && scorecard?.win_probability?.team2
        ? {
            team1Name: scorecard.win_probability.team1.name || teamA,
            team1Percent: Number(scorecard.win_probability.team1.percent ?? 50),
            team2Name: scorecard.win_probability.team2.name || teamB,
            team2Percent: Number(scorecard.win_probability.team2.percent ?? 50),
            drawPercent: Number(scorecard.win_probability.drawTiePercent ?? 0),
            lastUpdatedOver: scorecard.win_probability.lastUpdatedOver ?? null,
          }
        : null;

    let finalMatchStatus = matchStatus;
    const latestSnap = inningsSnapshots[inningsSnapshots.length - 1];
    if (
      latestSnap &&
      latestSnap.inningsNumber >= 2 &&
      latestSnap.target !== null &&
      latestSnap.target > 0 &&
      latestSnap.totalRuns >= latestSnap.target &&
      isLimitedOversFormat(matchType)
    ) {
      finalMatchStatus = 'COMPLETED';
      latestSnap.status = 'COMPLETED';
    }

    return {
      externalMatchId: String(detail.match_id),
      provider: 'apish',
      name: `${teamA} vs ${teamB}`,
      teamA,
      teamB,
      teamALogo: detail.team1?.image || null,
      teamBLogo: detail.team2?.image || null,
      tossText: buildTossText(detail),
      matchType,
      seriesName: detail.series_name?.trim() || null,
      venue: formatVenue(detail.venue),
      statusText,
      matchStatus: finalMatchStatus,
      isActivelyPlaying: finalMatchStatus === 'COMPLETED' ? false : isActivelyPlaying,
      isBreakOrDelayed: finalMatchStatus === 'COMPLETED' ? false : isBreakOrDelayed,
      detailLevel: scorecard ? 'full' : 'quick',
      hasScorecard,
      bbbEnabled: balls.length > 0,
      otherBowlerName: otherBowlerName || null,
      playingXi,
      winProbability,
      fetchedAt: new Date().toISOString(),
      innings: inningsSnapshots,
      balls,
    };
  }
}
