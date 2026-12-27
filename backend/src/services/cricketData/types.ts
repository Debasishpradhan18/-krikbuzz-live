export interface NormalizedBatterStat {
  externalPlayerId?: string | number | null;
  name: string;
  team: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dots?: number;
  minutes?: number;
  didNotBat?: boolean;
  isCaptain?: boolean;
  isKeeper?: boolean;
  battingOrder?: number;
  isOut: boolean;
  dismissalText: string | null;
  isStriker?: boolean;
}

export interface NormalizedBowlerStat {
  externalPlayerId?: string | number | null;
  name: string;
  team: string;
  legalBallsBowled: number;
  maidens?: number;
  dots?: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
  isCaptain?: boolean;
  isKeeper?: boolean;
  isCurrent?: boolean;
}

export interface NormalizedExtrasDetail {
  total: number;
  byes: number;
  legByes: number;
  wides: number;
  noBalls: number;
  penalty: number;
}

export interface NormalizedFowItem {
  wicket: number;
  name: string;
  score: number;
  over: string;
}

export interface NormalizedPartnershipItem {
  batter1Name: string;
  batter1Runs: number;
  batter1Balls: number;
  batter2Name: string;
  batter2Runs: number;
  batter2Balls: number;
  runs: number;
  balls: number;
}

export interface NormalizedPowerplayItem {
  type: string;
  fromOver: number | string;
  toOver: number | string;
  runs: number;
  wickets: number | null;
}

export interface NormalizedSquadPlayer {
  name: string;
  role?: string | null;
  isCaptain?: boolean;
  isKeeper?: boolean;
  image?: string | null;
}

export interface NormalizedWinProbability {
  team1Name: string;
  team1Percent: number;
  team2Name: string;
  team2Percent: number;
  drawPercent: number;
  lastUpdatedOver?: number | null;
}

export interface NormalizedInningsSnapshot {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
  target: number | null;
  status: 'LIVE' | 'COMPLETED';
  batters: NormalizedBatterStat[];
  bowlers: NormalizedBowlerStat[];
  partnershipRuns?: number | null;
  partnershipBalls?: number | null;
  lastWicketText?: string | null;
  recentOversText?: string | null;
  extrasDetail?: NormalizedExtrasDetail | null;
  fallOfWickets?: NormalizedFowItem[];
  partnerships?: NormalizedPartnershipItem[];
  powerplays?: NormalizedPowerplayItem[];
  yetToBat?: Array<{ name: string; isCaptain?: boolean; isKeeper?: boolean }>;
}

export interface NormalizedBallEvent {
  externalBallKey: string;
  innings: number;
  over: number;
  ball: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  extraType: 'NONE' | 'WIDE' | 'NO_BALL';
  isWicket: boolean;
  wicketType: 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';
  isLegal: boolean;
  commentaryText?: string;
}

export interface NormalizedLiveMatch {
  externalMatchId: string;
  provider: 'cricketdata' | 'apish' | 'sportmonks';
  name: string;
  teamA: string;
  teamB: string;
  teamALogo?: string | null;
  teamBLogo?: string | null;
  tossText?: string | null;
  matchType: string;
  seriesName: string | null;
  venue: string | null;
  statusText: string;
  matchStatus: 'UPCOMING' | 'LIVE' | 'COMPLETED';
  isActivelyPlaying?: boolean;
  isBreakOrDelayed?: boolean;
  detailLevel?: 'list' | 'quick' | 'full';
  hasScorecard?: boolean;
  bbbEnabled?: boolean;
  otherBowlerName?: string | null;
  playingXi?: {
    teamA: NormalizedSquadPlayer[];
    teamB: NormalizedSquadPlayer[];
  } | null;
  winProbability?: NormalizedWinProbability | null;
  fetchedAt?: string;
  innings: NormalizedInningsSnapshot[];
  balls?: NormalizedBallEvent[];
  providerMeta?: {
    hitsToday?: number;
    hitsLimit?: number;
    creditsRemaining?: number;
    creditsTotalLimit?: number;
    todaySpend?: number;
  };
}

export interface FetchMatchesOptions {
  remainingDailyBudget?: number;
  includeUpcoming?: boolean;
  includeRecent?: boolean;
}

export interface ProviderAccountBalance {
  creditsRemaining: number | null;
  creditsTotalLimit: number | null;
  todaySpend: number | null;
  monthlySpend: number | null;
}

export interface CricketDataProvider {
  readonly name: 'cricketdata' | 'apish' | 'sportmonks';
  isConfigured(): boolean;
  fetchAccountBalance?(): Promise<ProviderAccountBalance>;
  fetchCurrentMatches(options?: FetchMatchesOptions): Promise<{
    matches: NormalizedLiveMatch[];
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }>;
  fetchLiveScoreUpdates?(): Promise<{
    matches: NormalizedLiveMatch[];
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }>;
  fetchQuickMatchSummary?(externalMatchId: string): Promise<{
    match: NormalizedLiveMatch | null;
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }>;
  fetchMatchSquads?(externalMatchId: string): Promise<{
    playingXi: {
      teamA: NormalizedSquadPlayer[];
      teamB: NormalizedSquadPlayer[];
    } | null;
    hitsConsumed: number;
  }>;
  fetchMatchDetail(
    externalMatchId: string,
    options?: { includeSquads?: boolean },
  ): Promise<{
    match: NormalizedLiveMatch | null;
    hitsConsumed: number;
    hitsToday?: number;
    hitsLimit?: number;
  }>;
}

/**
 * Converts cricket overs format (e.g. 14.3 -> 87 balls, or Cricbuzz 19.6 -> 120 balls).
 */
export function oversToLegalBalls(oversValue: number | string | undefined | null): number {
  if (oversValue === undefined || oversValue === null) return 0;
  const raw = String(oversValue).trim();
  if (!raw) return 0;
  const [ovPart, ballPart] = raw.split('.');
  const completedOvers = Math.max(0, Number.parseInt(ovPart || '0', 10) || 0);
  const remBalls = Math.min(6, Math.max(0, Number.parseInt(ballPart || '0', 10) || 0));
  return completedOvers * 6 + remBalls;
}

export function canonicalPlayerName(raw: string): string {
  return raw
    .replace(/\((?:c\s*&\s*wk|wk\s*&\s*c|c|wk|vc)\)/gi, '')
    .replace(/[*†]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalPlayerKey(raw: string): string {
  return canonicalPlayerName(raw)
    .toLowerCase()
    .replace(/[.']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeNonNeg(val: unknown, max?: number): number {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num) || num < 0) return 0;
  const floored = Math.floor(num);
  return max !== undefined ? Math.min(max, floored) : floored;
}

export function redactProviderSecrets(message: string, secretValues: string[]): string {
  let clean = message;
  for (const s of secretValues) {
    if (s && s.length >= 4) {
      clean = clean.split(s).join('***REDACTED***');
    }
  }
  return clean.replace(/(apikey|api_token|x-api-key)=([^&\s]+)/gi, '$1=***REDACTED***');
}
