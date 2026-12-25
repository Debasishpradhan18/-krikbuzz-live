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
  strikeRate: number;
}

export interface BowlerSummary {
  id: string;
  name: string;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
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

export interface MatchSummary {
  id: string;
  teamA: string;
  teamB: string;
  status: string;
  currentCycleId: string | null;
  currentCycleNumber?: number;
  currentInnings: number;
  currentSequence: number;
  currentOver: number;
  nextPredictionOver: number;
  isPredictionOpen: boolean;
  battingTeam: string;
  bowlingTeam: string;
  score: ScoreSnapshot;
  striker: BatterSummary | null;
  nonStriker: BatterSummary | null;
  currentBowler: BowlerSummary | null;
  recentBalls: BallEvent[];
  battingCard?: BatterSummary[];
  bowlingCard?: BowlerSummary[];
  inningsSummary?: {
    inningsNumber: number;
    highlights: string[];
  } | null;
  resultText?: string | null;
}
