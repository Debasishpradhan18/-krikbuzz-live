export type UserRole = 'fan' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export type PredictionBucket = '0-5' | '6-10' | '11+';

export type WsConnectionStatus = 'live' | 'reconnecting' | 'offline' | 'synchronizing';

export interface ScoreSnapshot {
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  target?: number | null;
  requiredRunRate?: number | null;
}

export interface BatterSummary {
  id: string;
  name: string;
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
  strikeRate: number;
  isOut?: boolean;
  dismissalText?: string | null;
}

export interface BowlerSummary {
  id: string;
  name: string;
  overs: string;
  maidens?: number;
  dots?: number;
  runsConceded: number;
  wickets: number;
  wides?: number;
  noBalls?: number;
  economy: number;
  isCaptain?: boolean;
  isKeeper?: boolean;
}

export interface BallEvent {
  type: 'ball';
  id?: string;
  seq: number;
  matchId: string;
  cycleId: string | number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  extraType?: 'NONE' | 'WIDE' | 'NO_BALL';
  isWicket: boolean;
  wicketType?: string;
  isLegal: boolean;
  batter: string;
  bowler: string;
  battingTeam?: string;
  bowlingTeam?: string;
  score: ScoreSnapshot;
  commentary?: {
    text: string;
    source: 'ai' | 'fallback';
  } | null;
  createdAt?: string;
}

export interface CommentaryEvent {
  type: 'commentary';
  seq: number;
  ballId: string;
  matchId: string;
  text: string;
  source: 'ai' | 'fallback';
  createdAt?: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  totalPoints: number;
  totalPredictions: number;
  correctPredictions: number;
  accuracy: number;
}

export interface PredictionRecord {
  id: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualBucket: PredictionBucket | null;
  points: number;
  status: 'PENDING' | 'SETTLED' | 'VOID';
  createdAt: string;
}

export interface ChatMessageItem {
  id: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface MatchInsights {
  matchId: string;
  source: 'ai' | 'deterministic';
  situationSummary: string;
  chaseAnalysis: string | null;
  topBatterInsight: string;
  topBowlerInsight: string;
  turningPoints?: string;
  pressureAnalysis?: string;
  possibleOutcomes?: string;
  groundedScore?: string;
  groundedAsOf?: string;
  isEstimateOutcome?: boolean;
  highlights: string[];
  generatedAt: string;
}

export interface ProviderHealthSummary {
  name: string;
  configured: boolean;
  available: boolean;
  quotaExhausted: boolean;
  isUnauthorized: boolean;
  rateLimited: boolean;
  rateLimitedUntil?: string | null;
  pollMode: string;
  hitsUsedToday?: number;
  dailyHitLimit?: number | null;
  providerHitsToday?: number | null;
  providerHitsLimit?: number | null;
  creditsRemaining?: number | null;
  creditsTotalLimit?: number | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface CricketStatusInfo {
  providerConfigured: boolean;
  providerName: string | null;
  activeProvider?: string | null;
  fallbackActive?: boolean;
  fallbackReason?: string | null;
  mode: 'demo_only' | 'real_api_with_demo_sandbox' | 'hybrid_live_and_demo';
  autoSimulatorEnabled?: boolean;
  quotaExhausted?: boolean;
  pollMode?: 'live' | 'stumps_idle' | 'conserve' | 'idle' | 'paused_quota' | 'demo_only';
  lastSyncedAt: string | null;
  lastSyncDurationMs?: number | null;
  lastError?: string | null;
  hitsUsedToday?: number;
  dailyHitLimit?: number;
  providerHitsToday?: number | null;
  providerHitsLimit?: number | null;
  creditsRemaining?: number | null;
  creditsTotalLimit?: number | null;
  liveMatchesCount: number;
  pollIntervals?: {
    activeViewerMs: number;
    backgroundLiveMs: number;
    stumpsMs: number;
    idleMs: number;
  };
  providers?: ProviderHealthSummary[];
}

export interface InningsExtrasDetail {
  total: number;
  byes: number;
  legByes: number;
  wides: number;
  noBalls: number;
  penalty: number;
}

export interface FallOfWicketItem {
  wicket: number;
  name: string;
  score: number;
  over: string;
}

export interface PartnershipBreakdownItem {
  batter1Name: string;
  batter1Runs: number;
  batter1Balls: number;
  batter2Name: string;
  batter2Runs: number;
  batter2Balls: number;
  runs: number;
  balls: number;
}

export interface PowerplayItem {
  type: string;
  fromOver: number | string;
  toOver: number | string;
  runs: number;
  wickets: number | null;
}

export interface YetToBatPlayer {
  name: string;
  isCaptain?: boolean;
  isKeeper?: boolean;
}

export interface SquadPlayerSummary {
  name: string;
  role?: string | null;
  isCaptain?: boolean;
  isKeeper?: boolean;
  image?: string | null;
}

export interface WinProbabilitySummary {
  team1Name: string;
  team1Percent: number;
  team2Name: string;
  team2Percent: number;
  drawPercent: number;
  lastUpdatedOver?: number | null;
}

export interface AllInningsScoreSummary {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  target?: number | null;
  status?: string;
}

export interface FieldSourceAttribution {
  provider: string;
  updatedAt: string;
}

export interface InningsCardSummary {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  target: number | null;
  extrasDetail?: InningsExtrasDetail | null;
  fallOfWickets?: FallOfWicketItem[];
  partnerships?: PartnershipBreakdownItem[];
  powerplays?: PowerplayItem[];
  yetToBat?: YetToBatPlayer[];
  battingCard: BatterSummary[];
  bowlingCard: BowlerSummary[];
}

export interface OverAnalyticsPoint {
  overNumber: number;
  overLabel: string;
  runs: number;
  wickets: number;
  cumulativeRuns: number;
  cumulativeWickets: number;
  runRate: number;
  requiredRunRate: number | null;
}

export interface InningsOverProgression {
  inningsNumber: number;
  battingTeam: string;
  overs: OverAnalyticsPoint[];
}

export interface WormPoint {
  overNumber: number;
  overLabel: string;
  inn1Runs?: number;
  inn2Runs?: number;
  inn1Wickets?: number;
  inn2Wickets?: number;
}

export interface StatisticalWinProbability {
  available: boolean;
  source?: 'provider' | 'statistical_model';
  isEstimate?: boolean;
  methodology?: string;
  reason?: string;
  team1Name?: string;
  team1Percent?: number;
  team2Name?: string;
  team2Percent?: number;
  drawPercent?: number;
}

export interface WinProbHistoryPoint {
  overNumber: number;
  overLabel: string;
  inningsNumber: number;
  team1Name: string;
  team1Percent: number;
  team2Percent: number;
  isEstimate: true;
}

export interface MomentumPoint {
  overLabel: string;
  overNumber: number;
  runs: number;
  wickets: number;
  momentumDelta: number;
}

export interface WicketTimelinePoint {
  wicketNumber: number;
  overLabel: string;
  scoreAtFall: number;
  batterName: string;
  inningsNumber: number;
}

export interface PartnershipItem {
  batter1Name: string;
  batter1Runs: number;
  batter1Balls: number;
  batter2Name: string;
  batter2Runs: number;
  batter2Balls: number;
  runs: number;
  balls: number;
}

export interface PersonalPredictionOverview {
  totalPoints: number;
  totalPredictions: number;
  settledPredictions: number;
  correctPredictions: number;
  accuracy: number;
  history: Array<
    PredictionRecord & {
      matchId: string;
      matchTitle: string;
      matchSource: string;
    }
  >;
}

export interface MatchAnalyticsPayload {
  overProgression: InningsOverProgression[];
  wormComparison: WormPoint[];
  winProbabilityHistory?: WinProbHistoryPoint[];
  momentumSeries?: MomentumPoint[];
  wicketsTimeline?: WicketTimelinePoint[];
  partnershipsBreakdown?: PartnershipItem[];
  boundaryBreakdown: {
    dots: number;
    ones: number;
    twos: number;
    threes: number;
    fours: number;
    sixes: number;
    extras: number;
  } | null;
  battingComparison: Array<{
    name: string;
    team: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    strikeRate: number;
  }>;
  bowlingComparison: Array<{
    name: string;
    team: string;
    overs: string;
    runsConceded: number;
    wickets: number;
    economy: number;
  }>;
  winProbabilityEstimate: StatisticalWinProbability;
  projectedScore: {
    currentPace: number;
    aggressivePace: number;
    crr: number;
    isEstimate: true;
  } | null;
}

export interface AdminDashboardPayload {
  timestamp: string;
  cricket: CricketStatusInfo;
  database: {
    status: 'connected' | 'degraded';
    latencyMs: number | null;
    retryCount: number;
    totalFailures: number;
    lastHealthyAt: string | null;
    lastErrorAt: string | null;
  };
  websocket: {
    totalClients: number;
    activeViewerMatchIds: string[];
  };
  ai: {
    configured: boolean;
    model: string;
    usedLastMinute: number;
    commentaryUsedLastMinute: number;
    totalRpmLimit: number;
    backgroundRpmLimit: number;
    qaCacheEntries: number;
    insightsCacheEntries: number;
    cooldownRemainingSec: number;
  };
  matches: {
    total: number;
    live: number;
    upcoming: number;
    completed: number;
    demo: number;
  };
}

export type MatchLifecycleStatus =
  | 'UPCOMING'
  | 'LIVE'
  | 'COMPLETED'
  | 'ABANDONED'
  | 'POSTPONED'
  | 'DELAYED';

export interface MatchSummary {
  id: string;
  teamA: string;
  teamB: string;
  status: string;
  source?: 'DEMO' | 'LIVE_API';
  isSimulated?: boolean;
  provider?: string | null;
  matchType?: string;
  matchNumberLabel?: string | null;
  rawProviderState?: string | null;
  scheduledStartAt?: string | null;
  scheduledEndAt?: string | null;
  completedAt?: string | null;
  staleStatusWarning?: boolean;
  seriesName?: string | null;
  venue?: string | null;
  tossText?: string | null;
  teamALogo?: string | null;
  teamBLogo?: string | null;
  playingXi?: {
    teamA: SquadPlayerSummary[];
    teamB: SquadPlayerSummary[];
  } | null;
  winProbability?: WinProbabilitySummary | null;
  analytics?: MatchAnalyticsPayload | null;
  fieldSources?: Record<string, FieldSourceAttribution> | null;
  lastSyncedAt?: string | null;
  updatedAt?: string;
  currentCycleId: string | null;
  currentCycleNumber?: number;
  currentInnings: number;
  currentSequence: number;
  currentOver: number;
  nextPredictionOver: number;
  isPredictionOpen: boolean;
  predictionLockReason?: string | null;
  nextOverCountdownSeconds?: number | null;
  battingTeam: string;
  bowlingTeam: string;
  allInningsScores?: AllInningsScoreSummary[];
  remainingBalls?: number | null;
  partnership?: { runs: number; balls: number } | null;
  lastWicketText?: string | null;
  recentOversText?: string | null;
  score: ScoreSnapshot;
  striker: BatterSummary | null;
  nonStriker: BatterSummary | null;
  currentBowler: BowlerSummary | null;
  otherBowler?: BowlerSummary | null;
  recentBalls: BallEvent[];
  battingCard?: BatterSummary[];
  bowlingCard?: BowlerSummary[];
  inningsCards?: InningsCardSummary[];
  inningsSummary?: {
    inningsNumber: number;
    highlights: string[];
  } | null;
  resultText?: string | null;
}
