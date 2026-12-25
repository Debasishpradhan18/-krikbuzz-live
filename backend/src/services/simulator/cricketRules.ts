export type PredictionBucketStr = '0-5' | '6-10' | '11+';
export type ExtraTypeStr = 'NONE' | 'WIDE' | 'NO_BALL';
export type WicketTypeStr = 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';

export interface GeneratedDelivery {
  runs: number;
  extras: number;
  extraType: ExtraTypeStr;
  isWicket: boolean;
  wicketType: WicketTypeStr;
  isLegal: boolean;
}

export const T20_MAX_OVERS = 20;
export const T20_MAX_LEGAL_BALLS = T20_MAX_OVERS * 6;
export const MAX_WICKETS = 10;

export function calculateOversString(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const remainingBalls = safeBalls % 6;
  return `${completedOvers}.${remainingBalls}`;
}

export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((totalRuns * 6) / legalBalls).toFixed(2));
}

export function calculateRequiredRunRate(
  target: number | null,
  totalRuns: number,
  legalBalls: number,
  maxLegalBalls: number = T20_MAX_LEGAL_BALLS,
): number | null {
  if (target === null || target === undefined) return null;
  const runsNeeded = target - totalRuns;
  if (runsNeeded <= 0) return 0;
  const ballsRemaining = maxLegalBalls - legalBalls;
  if (ballsRemaining <= 0) return null;
  return Number(((runsNeeded * 6) / ballsRemaining).toFixed(2));
}

export function classifyPredictionBucket(overRuns: number): PredictionBucketStr {
  if (overRuns <= 5) return '0-5';
  if (overRuns <= 10) return '6-10';
  return '11+';
}

const BUCKET_ORDER: readonly PredictionBucketStr[] = ['0-5', '6-10', '11+'];

export function calculatePredictionPoints(
  predicted: PredictionBucketStr,
  actual: PredictionBucketStr,
): number {
  const pIdx = BUCKET_ORDER.indexOf(predicted);
  const aIdx = BUCKET_ORDER.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function toPrismaBucket(bucket: PredictionBucketStr): 'ZERO_TO_FIVE' | 'SIX_TO_TEN' | 'ELEVEN_PLUS' {
  switch (bucket) {
    case '0-5':
      return 'ZERO_TO_FIVE';
    case '6-10':
      return 'SIX_TO_TEN';
    case '11+':
      return 'ELEVEN_PLUS';
  }
}

export function fromPrismaBucket(
  bucket: 'ZERO_TO_FIVE' | 'SIX_TO_TEN' | 'ELEVEN_PLUS',
): PredictionBucketStr {
  switch (bucket) {
    case 'ZERO_TO_FIVE':
      return '0-5';
    case 'SIX_TO_TEN':
      return '6-10';
    case 'ELEVEN_PLUS':
      return '11+';
  }
}

/**
 * Generates realistic T20 ball outcomes using weighted probabilities.
 * Includes dot balls, singles, doubles, triples, fours, sixes, wickets, wides, and no-balls.
 */
export function generateWeightedDelivery(rng: () => number = Math.random): GeneratedDelivery {
  const roll = rng();

  // ~5% wides
  if (roll < 0.05) {
    return {
      runs: 0,
      extras: 1,
      extraType: 'WIDE',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: false,
    };
  }

  // ~2% no-balls (with occasional bat runs)
  if (roll < 0.07) {
    const nbBatRoll = rng();
    const nbRuns = nbBatRoll < 0.4 ? 0 : nbBatRoll < 0.7 ? 1 : nbBatRoll < 0.9 ? 4 : 6;
    return {
      runs: nbRuns,
      extras: 1,
      extraType: 'NO_BALL',
      isWicket: false,
      wicketType: 'NONE',
      isLegal: false,
    };
  }

  // ~5% wickets on legal deliveries
  if (roll < 0.12) {
    const wicketKinds: WicketTypeStr[] = ['CAUGHT', 'BOWLED', 'LBW', 'RUN_OUT', 'STUMPED'];
    const wicketType = wicketKinds[Math.floor(rng() * wicketKinds.length)] ?? 'CAUGHT';
    return {
      runs: 0,
      extras: 0,
      extraType: 'NONE',
      isWicket: true,
      wicketType,
      isLegal: true,
    };
  }

  // Legal scoring / dot deliveries (total remaining 0.88)
  const scoreRoll = (roll - 0.12) / 0.88;
  let runs = 0;
  if (scoreRoll < 0.34) runs = 0; // dot ball
  else if (scoreRoll < 0.72) runs = 1; // single
  else if (scoreRoll < 0.81) runs = 2; // double
  else if (scoreRoll < 0.83) runs = 3; // triple
  else if (scoreRoll < 0.94) runs = 4; // boundary four
  else runs = 6; // six

  return {
    runs,
    extras: 0,
    extraType: 'NONE',
    isWicket: false,
    wicketType: 'NONE',
    isLegal: true,
  };
}

export function isInningsComplete(params: {
  totalRuns: number;
  totalWickets: number;
  legalBalls: number;
  target: number | null;
}): boolean {
  if (params.target !== null && params.totalRuns >= params.target) {
    return true;
  }
  if (params.totalWickets >= MAX_WICKETS) {
    return true;
  }
  if (params.legalBalls >= T20_MAX_LEGAL_BALLS) {
    return true;
  }
  return false;
}
