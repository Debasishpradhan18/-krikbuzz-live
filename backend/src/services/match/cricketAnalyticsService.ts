import {
  calculateOversString,
  calculateRequiredRunRate,
  calculateRunRate,
  T20_MAX_OVERS,
} from '../simulator/cricketRules.js';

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

export interface MatchAnalyticsPayload {
  overProgression: InningsOverProgression[];
  wormComparison: WormPoint[];
  winProbabilityHistory: WinProbHistoryPoint[];
  momentumSeries: MomentumPoint[];
  wicketsTimeline: WicketTimelinePoint[];
  partnershipsBreakdown: PartnershipItem[];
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

function getFormatMaxOvers(matchType: string): number {
  const up = (matchType || 'T20').toUpperCase();
  if (up.includes('TEST') || up.includes('FIRST CLASS') || up === 'FC') return 0;
  if (up.includes('ODI') || up.includes('LIST A')) return 50;
  if (up.includes('T10')) return 10;
  return T20_MAX_OVERS;
}

export function computeStatisticalWinProbability(params: {
  teamA: string;
  teamB: string;
  matchType: string;
  matchStatus: string;
  providerWinProbability?: {
    team1Name: string;
    team1Percent: number;
    team2Name: string;
    team2Percent: number;
    drawPercent: number;
  } | null;
  activeInn: {
    totalRuns: number;
    totalWickets: number;
    legalBalls: number;
    target: number | null;
    battingTeam: string;
    bowlingTeam: string;
  } | null;
}): StatisticalWinProbability {
  const maxOvers = getFormatMaxOvers(params.matchType);
  const activeInn = params.activeInn;

  if (
    params.matchStatus === 'COMPLETED' ||
    params.matchStatus === 'ABANDONED' ||
    params.matchStatus === 'POSTPONED'
  ) {
    return {
      available: false,
      reason: 'Match has concluded.',
    };
  }

  if (params.providerWinProbability) {
    return {
      available: true,
      source: 'provider',
      isEstimate: false,
      methodology: 'Upstream match telemetry win-probability model',
      ...params.providerWinProbability,
    };
  }

  if (
    params.matchStatus === 'LIVE' &&
    activeInn &&
    maxOvers > 0 &&
    activeInn.legalBalls >= 12
  ) {
    const maxBalls = maxOvers * 6;
    const ballsRem = Math.max(1, maxBalls - activeInn.legalBalls);
    const crr = calculateRunRate(activeInn.totalRuns, activeInn.legalBalls);
    const battingTeam = activeInn.battingTeam;
    let pBatting = 0.5;

    if (activeInn.target !== null && activeInn.target > 0) {
      const runsNeeded = Math.max(0, activeInn.target - activeInn.totalRuns);
      if (runsNeeded === 0) {
        pBatting = 0.99;
      } else {
        const rrr = (runsNeeded * 6) / ballsRem;
        const rateDiff = crr - rrr;
        const wicketShareLeft = (10 - activeInn.totalWickets) / 10;
        const z =
          0.35 * rateDiff +
          2.1 * (wicketShareLeft - (1 - ballsRem / maxBalls) * 0.65);
        pBatting = Math.min(0.95, Math.max(0.05, 1 / (1 + Math.exp(-z))));
      }
    } else {
      const parRR = maxOvers === 50 ? 5.4 : maxOvers === 10 ? 9.5 : 7.8;
      const z =
        0.26 * (crr - parRR) +
        1.8 * ((10 - activeInn.totalWickets) / 10 - 0.55);
      pBatting = Math.min(0.88, Math.max(0.12, 1 / (1 + Math.exp(-z))));
    }

    const battingPct = Math.round(pBatting * 100);
    const bowlingPct = 100 - battingPct;
    const team1IsBatting = battingTeam === params.teamA;

    return {
      available: true,
      source: 'statistical_model',
      isEstimate: true,
      methodology:
        'Statistical Estimate: Logistic run-rate differential & wickets-in-hand resource model',
      team1Name: params.teamA,
      team1Percent: team1IsBatting ? battingPct : bowlingPct,
      team2Name: params.teamB,
      team2Percent: team1IsBatting ? bowlingPct : battingPct,
      drawPercent: 0,
    };
  }

  return {
    available: false,
    reason:
      params.matchStatus === 'UPCOMING'
        ? 'Win probability estimate opens after at least 2 overs of live play.'
        : params.matchStatus === 'COMPLETED'
          ? 'Match has concluded.'
          : maxOvers === 0
            ? 'Win probability unavailable for red-ball matches without provider telemetry.'
            : 'Insufficient verified delivery data (minimum 2 completed overs required for estimate).',
  };
}

export function computeMatchAnalytics(params: {
  teamA: string;
  teamB: string;
  matchType: string;
  matchStatus: string;
  providerWinProbability?: {
    team1Name: string;
    team1Percent: number;
    team2Name: string;
    team2Percent: number;
    drawPercent: number;
  } | null;
  inningsList: Array<{
    id: string;
    inningsNumber: number;
    battingTeam: string;
    bowlingTeam: string;
    totalRuns: number;
    totalWickets: number;
    legalBalls: number;
    target: number | null;
    status: string;
    fallOfWickets?: unknown;
    partnerships?: unknown;
  }>;
  stats: Array<{
    inningsId: string;
    player: { name: string; team: string };
    runsScored: number;
    ballsFaced: number;
    fours: number;
    sixes: number;
    didNotBat?: boolean;
    ballsBowled: number;
    runsConceded: number;
    wicketsTaken: number;
  }>;
  verifiedBalls: Array<{
    innings: number;
    over: number;
    runs: number;
    extras: number;
    extraType: string;
    isWicket: boolean;
    isLegal: boolean;
  }>;
}): MatchAnalyticsPayload {
  const maxOvers = getFormatMaxOvers(params.matchType);
  const inningsByNum = new Map(params.inningsList.map((i) => [i.inningsNumber, i]));

  // Aggregate strictly verified non-:snap: deliveries per innings & over
  const overMapByInnings = new Map<
    number,
    Map<number, { runs: number; wickets: number; legalBalls: number }>
  >();

  let dots = 0;
  let ones = 0;
  let twos = 0;
  let threes = 0;
  let fours = 0;
  let sixes = 0;
  let extras = 0;

  for (const b of params.verifiedBalls) {
    let innMap = overMapByInnings.get(b.innings);
    if (!innMap) {
      innMap = new Map();
      overMapByInnings.set(b.innings, innMap);
    }
    const existing = innMap.get(b.over) ?? { runs: 0, wickets: 0, legalBalls: 0 };
    existing.runs += b.runs + b.extras;
    if (b.isWicket) existing.wickets += 1;
    if (b.isLegal) existing.legalBalls += 1;
    innMap.set(b.over, existing);

    if (b.extras > 0 || b.extraType !== 'NONE') extras += b.extras || 1;
    if (b.runs === 0 && b.extras === 0 && !b.isWicket) dots += 1;
    else if (b.runs === 1) ones += 1;
    else if (b.runs === 2) twos += 1;
    else if (b.runs === 3) threes += 1;
    else if (b.runs === 4) fours += 1;
    else if (b.runs >= 6) sixes += 1;
  }

  const overProgression: InningsOverProgression[] = params.inningsList.map((inn) => {
    const innMap = overMapByInnings.get(inn.inningsNumber);
    if (!innMap || innMap.size === 0) {
      return {
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        overs: [],
      };
    }

    const sortedOvers = Array.from(innMap.keys()).sort((a, b) => a - b);
    let cumulativeRuns = 0;
    let cumulativeWickets = 0;
    let cumulativeLegal = 0;

    const points: OverAnalyticsPoint[] = sortedOvers.map((overNum) => {
      const statsOver = innMap.get(overNum)!;
      cumulativeRuns += statsOver.runs;
      cumulativeWickets += statsOver.wickets;
      cumulativeLegal += Math.max(1, statsOver.legalBalls);
      const runRate = calculateRunRate(cumulativeRuns, cumulativeLegal);
      const requiredRunRate = calculateRequiredRunRate(
        inn.target,
        cumulativeRuns,
        cumulativeLegal,
      );

      return {
        overNumber: overNum + 1,
        overLabel: `Ov ${overNum + 1}`,
        runs: statsOver.runs,
        wickets: statsOver.wickets,
        cumulativeRuns,
        cumulativeWickets,
        runRate,
        requiredRunRate,
      };
    });

    return {
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      overs: points,
    };
  });

  // Worm comparison merges innings 1 and innings 2 progression by overNumber
  const wormByOver = new Map<number, WormPoint>();
  for (const prog of overProgression) {
    for (const pt of prog.overs) {
      const cur = wormByOver.get(pt.overNumber) ?? {
        overNumber: pt.overNumber,
        overLabel: pt.overLabel,
      };
      if (prog.inningsNumber === 1) {
        cur.inn1Runs = pt.cumulativeRuns;
        cur.inn1Wickets = pt.cumulativeWickets;
      } else if (prog.inningsNumber === 2) {
        cur.inn2Runs = pt.cumulativeRuns;
        cur.inn2Wickets = pt.cumulativeWickets;
      }
      wormByOver.set(pt.overNumber, cur);
    }
  }
  const wormComparison = Array.from(wormByOver.values()).sort(
    (a, b) => a.overNumber - b.overNumber,
  );

  // Batting & bowling comparisons strictly from persisted stats
  const battingComparison = params.stats
    .filter((s) => !s.didNotBat && (s.ballsFaced > 0 || s.runsScored > 0))
    .map((s) => ({
      name: s.player.name,
      team: s.player.team,
      runs: s.runsScored,
      balls: s.ballsFaced,
      fours: s.fours,
      sixes: s.sixes,
      strikeRate: s.ballsFaced > 0 ? Number(((s.runsScored * 100) / s.ballsFaced).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.runs - a.runs)
    .slice(0, 10);

  const bowlingComparison = params.stats
    .filter((s) => s.ballsBowled > 0)
    .map((s) => ({
      name: s.player.name,
      team: s.player.team,
      overs: calculateOversString(s.ballsBowled),
      runsConceded: s.runsConceded,
      wickets: s.wicketsTaken,
      economy: Number(((s.runsConceded * 6) / s.ballsBowled).toFixed(2)),
    }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy)
    .slice(0, 10);

  // Win Probability (provider model first, else documented statistical estimate only with sufficient data)
  const activeInn =
    params.inningsList.find((i) => i.status === 'LIVE') ??
    params.inningsList[params.inningsList.length - 1] ??
    null;

  const winProbabilityEstimate = computeStatisticalWinProbability({
    teamA: params.teamA,
    teamB: params.teamB,
    matchType: params.matchType,
    matchStatus: params.matchStatus,
    providerWinProbability: params.providerWinProbability,
    activeInn,
  });

  let projectedScore: MatchAnalyticsPayload['projectedScore'] = null;
  if (
    params.matchStatus === 'LIVE' &&
    activeInn &&
    activeInn.target === null &&
    maxOvers > 0 &&
    activeInn.legalBalls >= 6 &&
    activeInn.legalBalls < maxOvers * 6
  ) {
    const crr = calculateRunRate(activeInn.totalRuns, activeInn.legalBalls);
    const oversLeft = (maxOvers * 6 - activeInn.legalBalls) / 6;
    projectedScore = {
      currentPace: Math.round(activeInn.totalRuns + crr * oversLeft),
      aggressivePace: Math.round(activeInn.totalRuns + (crr + 1.5) * oversLeft),
      crr,
      isEstimate: true,
    };
  }

  const computePointProb = (
    runs: number,
    wickets: number,
    legalBalls: number,
    target: number | null,
    battingTeam: string,
  ): { team1Percent: number; team2Percent: number } => {
    const maxBalls = maxOvers * 6;
    const ballsRem = Math.max(1, maxBalls - legalBalls);
    const crr = calculateRunRate(runs, legalBalls);
    let pBatting = 0.5;
    if (target !== null && target > 0) {
      const runsNeeded = Math.max(0, target - runs);
      if (runsNeeded === 0) {
        pBatting = 0.99;
      } else {
        const rrr = (runsNeeded * 6) / ballsRem;
        const rateDiff = crr - rrr;
        const wicketShareLeft = (10 - wickets) / 10;
        const z =
          0.35 * rateDiff +
          2.1 * (wicketShareLeft - (1 - ballsRem / maxBalls) * 0.65);
        pBatting = Math.min(0.95, Math.max(0.05, 1 / (1 + Math.exp(-z))));
      }
    } else {
      const parRR = maxOvers === 50 ? 5.4 : maxOvers === 10 ? 9.5 : 7.8;
      const z =
        0.26 * (crr - parRR) + 1.8 * ((10 - wickets) / 10 - 0.55);
      pBatting = Math.min(0.88, Math.max(0.12, 1 / (1 + Math.exp(-z))));
    }
    const batPct = Math.round(pBatting * 100);
    const bowlPct = 100 - batPct;
    const team1IsBat = battingTeam === params.teamA;
    return {
      team1Percent: team1IsBat ? batPct : bowlPct,
      team2Percent: team1IsBat ? bowlPct : batPct,
    };
  };

  // Win probability history, momentum series, wicket timeline, and verified partnerships
  const targetProg =
    overProgression.find((p) => p.inningsNumber === activeInn?.inningsNumber && p.overs.length > 0) ??
    overProgression[overProgression.length - 1] ??
    null;

  const winProbabilityHistory: WinProbHistoryPoint[] = [];
  const momentumSeries: MomentumPoint[] = [];
  if (targetProg && maxOvers > 0) {
    const progInn = inningsByNum.get(targetProg.inningsNumber);
    const parPerOver = maxOvers === 50 ? 5.4 : maxOvers === 10 ? 9.5 : 7.8;
    for (const pt of targetProg.overs) {
      const estLegal = pt.overNumber * 6;
      if (estLegal >= 12) {
        const prob = computePointProb(
          pt.cumulativeRuns,
          pt.cumulativeWickets,
          estLegal,
          progInn?.target ?? null,
          targetProg.battingTeam,
        );
        winProbabilityHistory.push({
          overNumber: pt.overNumber,
          overLabel: pt.overLabel,
          inningsNumber: targetProg.inningsNumber,
          team1Name: params.teamA,
          team1Percent: prob.team1Percent,
          team2Percent: prob.team2Percent,
          isEstimate: true,
        });
      }
      momentumSeries.push({
        overLabel: pt.overLabel,
        overNumber: pt.overNumber,
        runs: pt.runs,
        wickets: pt.wickets,
        momentumDelta: Number((pt.runs - parPerOver - pt.wickets * 4).toFixed(1)),
      });
    }
  }

  const wicketsTimeline: WicketTimelinePoint[] = [];
  for (const inn of params.inningsList) {
    const rawFow = Array.isArray((inn as any).fallOfWickets) ? ((inn as any).fallOfWickets as any[]) : [];
    for (const f of rawFow) {
      wicketsTimeline.push({
        wicketNumber: Number(f.wicket ?? wicketsTimeline.length + 1),
        overLabel: String(f.over ?? '0'),
        scoreAtFall: Number(f.score ?? 0),
        batterName: String(f.name ?? 'Batter'),
        inningsNumber: inn.inningsNumber,
      });
    }
  }
  if (wicketsTimeline.length === 0) {
    const wicketBalls = params.verifiedBalls.filter((b) => b.isWicket);
    let scoreCounter = 0;
    let wktCounter = 0;
    let lastInn = -1;
    for (const b of params.verifiedBalls) {
      if (b.innings !== lastInn) {
        scoreCounter = 0;
        wktCounter = 0;
        lastInn = b.innings;
      }
      scoreCounter += b.runs + b.extras;
      if (b.isWicket) {
        wktCounter += 1;
        wicketsTimeline.push({
          wicketNumber: wktCounter,
          overLabel: `Ov ${b.over + 1}`,
          scoreAtFall: scoreCounter,
          batterName: `Wicket #${wktCounter}`,
          inningsNumber: b.innings,
        });
      }
    }
    void wicketBalls;
  }

  const activeRawPartnerships = activeInn && Array.isArray((activeInn as any).partnerships)
    ? ((activeInn as any).partnerships as PartnershipItem[])
    : [];
  const partnershipsBreakdown = activeRawPartnerships.filter(
    (p) => Boolean(p?.batter1Name || p?.batter2Name),
  );

  return {
    overProgression,
    wormComparison,
    winProbabilityHistory,
    momentumSeries,
    wicketsTimeline,
    partnershipsBreakdown,
    boundaryBreakdown:
      params.verifiedBalls.length > 0
        ? { dots, ones, twos, threes, fours, sixes, extras }
        : null,
    battingComparison,
    bowlingComparison,
    winProbabilityEstimate,
    projectedScore,
  };
}

export function getInningsByNumber<T extends { inningsNumber: number }>(
  list: T[],
  num: number,
): T | undefined {
  return list.find((i) => i.inningsNumber === num);
}

export type InningsRef = ReturnType<typeof inningsByMapHelper>;
function inningsByMapHelper(x: number) {
  return x;
}
