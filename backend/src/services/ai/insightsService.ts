import { prisma } from '../../config/db.js';
import { getVerifiedMatchStats, VerifiedMatchStats } from '../match/matchStatsService.js';
import { calculateOversString, calculateRunRate } from '../simulator/cricketRules.js';
import {
  aiQuotaManager,
  containsBannedCricketTerms,
  insightsResponseCache,
  isAiInCooldown,
  recordAiQuotaError,
  validateGroundedNumbers,
} from './aiCacheAndQuota.js';
import { generateGeminiText, isAiConfigured } from './geminiClient.js';

export interface MatchInsights {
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
}

function getOversPhaseLabel(legalBalls: number, matchType: string): string {
  const upper = matchType.toUpperCase();
  if (upper.includes('TEST')) return 'Match in progress';
  if (upper.includes('ODI')) {
    if (legalBalls < 60) return 'Powerplay 1';
    if (legalBalls < 240) return 'Middle overs';
    return 'Death overs';
  }
  if (legalBalls < 36) return 'Powerplay phase';
  if (legalBalls < 90) return 'Middle overs';
  return 'Death overs';
}

export function buildDeterministicInsights(stats: VerifiedMatchStats): MatchInsights {
  if (stats.status === 'UPCOMING') {
    const venueLine = stats.venue ? `Venue: ${stats.venue}.` : 'Venue details synced from fixture list.';
    return {
      matchId: stats.matchId,
      source: 'deterministic',
      situationSummary: `Upcoming ${stats.matchType}: ${stats.teamA} vs ${stats.teamB}. ${stats.resultText ?? 'Match has not started yet.'}`,
      chaseAnalysis: null,
      topBatterInsight: 'Batting card will populate once play begins.',
      topBowlerInsight: 'Bowling figures will populate once play begins.',
      turningPoints: 'Match play has not commenced; no turning points recorded yet.',
      pressureAnalysis: 'Pressure indicators activate once live play begins.',
      possibleOutcomes: 'Estimate unavailable prior to first delivery.',
      groundedScore: stats.scoreSummary,
      groundedAsOf: stats.asOfTimestamp,
      isEstimateOutcome: false,
      highlights: [
        `${stats.teamA} vs ${stats.teamB} (${stats.matchType})`,
        stats.resultText ?? 'Scheduled upcoming fixture',
        venueLine,
      ],
      generatedAt: new Date().toISOString(),
    };
  }

  const phase = getOversPhaseLabel(stats.legalBalls, stats.matchType);
  const creaseText =
    stats.striker && stats.nonStriker
      ? ` ${stats.striker.name} (${stats.striker.runs} off ${stats.striker.balls}) and ${stats.nonStriker.name} (${stats.nonStriker.runs} off ${stats.nonStriker.balls}) are at the crease.`
      : stats.striker
        ? ` ${stats.striker.name} (${stats.striker.runs} off ${stats.striker.balls}) is on strike.`
        : '';

  const inningsOverview =
    stats.inningsSummaries.length > 0
      ? stats.inningsSummaries
          .map((i) => `${i.battingTeam} ${i.runs}/${i.wickets} (${i.overs} ov)`)
          .join(' vs ')
      : `${stats.battingTeam} ${stats.runs}/${stats.wickets} (${stats.overs} ov)`;

  const situationSummary =
    stats.status === 'COMPLETED'
      ? `Completed ${stats.matchType}: ${inningsOverview}. ${stats.resultText ?? 'Match completed.'}`
      : `${phase} (Innings ${stats.currentInnings}): ${stats.battingTeam} are ${stats.runs}/${stats.wickets} in ${stats.overs} overs at ${stats.runRate.toFixed(2)} runs per over against ${stats.bowlingTeam}.${creaseText}`;

  let chaseAnalysis: string | null = null;
  if (stats.status !== 'COMPLETED' && stats.target !== null && stats.runsRequired !== null) {
    if (stats.runsRequired === 0) {
      chaseAnalysis = `${stats.battingTeam} have reached the target of ${stats.target}.`;
    } else {
      chaseAnalysis = `Target ${stats.target}: ${stats.battingTeam} need ${stats.runsRequired} more run${stats.runsRequired === 1 ? '' : 's'} from ${stats.ballsRemaining} balls (Required RR ${stats.requiredRunRate?.toFixed(2) ?? '0.00'} vs Current RR ${stats.runRate.toFixed(2)}).`;
    }
  }

  const hasMatchScoring =
    stats.runs > 0 ||
    stats.wickets > 0 ||
    stats.inningsSummaries.some((i) => i.runs > 0 || i.wickets > 0);
  const hasMatchWickets =
    stats.wickets > 0 || stats.inningsSummaries.some((i) => i.wickets > 0);

  const topBatterInsight =
    stats.topScorers.length > 0
      ? stats.topScorers
          .map(
            (b) =>
              `${b.name} (${b.team}): ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes)`,
          )
          .join(' | ')
      : hasMatchScoring
        ? 'Individual batting figures unavailable from the upstream scorecard (team innings total recorded above).'
        : 'No batter has scored runs in this cycle yet.';

  const topBowlerInsight =
    stats.topBowlers.length > 0
      ? stats.topBowlers
          .map(
            (b) =>
              `${b.name} (${b.team}): ${b.wickets} wicket${b.wickets === 1 ? '' : 's'} for ${b.runsConceded} runs in ${b.overs} overs`,
          )
          .join(' | ')
      : stats.currentBowler
        ? `Current bowler ${stats.currentBowler.name}: ${stats.currentBowler.wickets}/${stats.currentBowler.runsConceded} in ${stats.currentBowler.overs} overs`
        : hasMatchWickets
          ? 'Individual bowling figures unavailable from the upstream scorecard.'
          : 'No bowling figures recorded in this cycle yet.';

  const boundaryHighlight =
    stats.totalBoundaries > 0
      ? `${stats.totalBoundaries} boundaries recorded (${stats.totalFours} fours, ${stats.totalSixes} sixes).`
      : stats.venue
        ? `Venue: ${stats.venue}.`
        : `Format: ${stats.matchType}.`;
  const lastOverHighlight = stats.lastOver
    ? `Over ${stats.lastOver.over} (Innings ${stats.lastOver.innings}) produced ${stats.lastOver.totalRuns} runs and ${stats.lastOver.wickets} wicket${stats.lastOver.wickets === 1 ? '' : 's'}.`
    : stats.resultText
      ? stats.resultText
      : `${stats.totalDeliveriesInCycle} total deliveries recorded in Cycle #${stats.cycleNumber}.`;
  const leaderHighlight =
    stats.topScorers.length > 0
      ? `Leading batter: ${stats.topScorers[0].name} with ${stats.topScorers[0].runs} runs.`
      : `${stats.teamA} vs ${stats.teamB} (${stats.matchType}).`;

  const turningPoints = stats.lastWicketText
    ? `Recent dismissal shifted momentum: ${stats.lastWicketText}.`
    : stats.lastOver && (stats.lastOver.wickets > 0 || stats.lastOver.totalRuns >= 12)
      ? `Over ${stats.lastOver.over + 1} produced ${stats.lastOver.totalRuns} runs and ${stats.lastOver.wickets} wicket${stats.lastOver.wickets === 1 ? '' : 's'}.`
      : stats.partnership
        ? `Current stand of ${stats.partnership.runs} runs off ${stats.partnership.balls} balls is anchor point.`
        : 'Steady progression with no dramatic momentum swings in recorded overs.';

  const wicketsLeft = Math.max(0, 10 - stats.wickets);
  const pressureAnalysis =
    stats.status === 'COMPLETED'
      ? `Match concluded: ${stats.resultText ?? `${stats.battingTeam} ${stats.runs}/${stats.wickets}`}.`
      : stats.target !== null && stats.requiredRunRate !== null
        ? stats.requiredRunRate > stats.runRate + 1.5
          ? `High chase pressure: RRR ${stats.requiredRunRate.toFixed(2)} exceeds CRR ${stats.runRate.toFixed(2)} with ${wicketsLeft} wickets in hand.`
          : `Chase under control: ${stats.battingTeam} scoring at ${stats.runRate.toFixed(2)} vs required ${stats.requiredRunRate.toFixed(2)} (${wicketsLeft} wickets in hand).`
        : `${stats.battingTeam} operating at ${stats.runRate.toFixed(2)} CRR with ${wicketsLeft} wickets remaining (${stats.overs} ov).`;

  const possibleOutcomes =
    stats.status === 'COMPLETED'
      ? stats.resultText ?? 'Match completed.'
      : stats.target !== null && stats.runsRequired !== null
        ? stats.runsRequired === 0
          ? `Target already reached by ${stats.battingTeam}.`
          : `Statistical Outlook (Estimate): ${stats.battingTeam} require ${stats.runsRequired} in ${stats.ballsRemaining} balls; ${
              stats.requiredRunRate !== null && stats.requiredRunRate <= stats.runRate + 1 && wicketsLeft >= 4
                ? `${stats.battingTeam} hold edge with wickets in hand.`
                : `${stats.bowlingTeam} hold edge if breakthroughs continue.`
            }`
        : stats.legalBalls >= 12 && !stats.matchType.toUpperCase().includes('TEST')
          ? `Statistical Pace Estimate (Estimate): At ${stats.runRate.toFixed(2)} CRR, innings tracks toward ~${Math.round(stats.runs + stats.runRate * (stats.ballsRemaining / 6))} runs.`
          : 'Outcome estimate requires further innings progression.';

  return {
    matchId: stats.matchId,
    source: 'deterministic',
    situationSummary,
    chaseAnalysis,
    topBatterInsight,
    topBowlerInsight,
    turningPoints,
    pressureAnalysis,
    possibleOutcomes,
    groundedScore: stats.scoreSummary,
    groundedAsOf: stats.asOfTimestamp,
    isEstimateOutcome: stats.status !== 'COMPLETED',
    highlights: [leaderHighlight, boundaryHighlight, lastOverHighlight],
    generatedAt: new Date().toISOString(),
  };
}

const INSIGHTS_SYSTEM_INSTRUCTION = `You are a grounded cricket analytics assistant.
Summarize the live match situation using ONLY the VERIFIED_STATS JSON provided.
Output EXACTLY 4 lines with NO markdown, NO extra lines, and NO invented numbers or cricket shot names:
SITUATION: <1 concise sentence summarizing current score, overs, run rate, and chase if any>
H1: <1 short highlight sentence about top performer or score>
H2: <1 short highlight sentence about boundaries or wicket tally>
H3: <1 short highlight sentence about recent over or run chase>`;

function parseGroundedInsightsReply(
  reply: string,
  allowedNumbersContext: string,
): { situationSummary: string; highlights: string[] } | null {
  if (!reply || containsBannedCricketTerms(reply)) {
    return null;
  }

  const lines = reply
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const situationLine = lines.find((l) => /^SITUATION:/i.test(l));
  const h1 = lines.find((l) => /^H1:/i.test(l));
  const h2 = lines.find((l) => /^H2:/i.test(l));
  const h3 = lines.find((l) => /^H3:/i.test(l));

  if (!situationLine || !h1 || !h2 || !h3) {
    return null;
  }

  const stripPrefix = (s: string) => s.replace(/^[A-Z0-9]+:\s*/i, '').trim();
  const situationSummary = stripPrefix(situationLine);
  const highlights = [stripPrefix(h1), stripPrefix(h2), stripPrefix(h3)];

  if (!situationSummary || highlights.some((h) => h.length === 0)) {
    return null;
  }

  const combined = `${situationSummary} ${highlights.join(' ')}`;
  if (!validateGroundedNumbers(combined, allowedNumbersContext)) {
    return null;
  }

  return { situationSummary, highlights };
}

export async function getMatchInsights(matchId: string): Promise<MatchInsights> {
  const stats = await getVerifiedMatchStats(matchId);
  const cacheKey = `${matchId}:${stats.status}:${stats.cycleNumber}:${stats.totalDeliveriesInCycle}:${stats.runs}:${stats.wickets}:${stats.topScorers.length}:${stats.topBowlers.length}`;
  const cached = insightsResponseCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const base = buildDeterministicInsights(stats);

  if (!isAiConfigured() || isAiInCooldown() || !aiQuotaManager.tryConsume('interactive', 'insights')) {
    insightsResponseCache.set(cacheKey, base, 15_000);
    return base;
  }

  const verifiedContext = JSON.stringify(stats);
  const allowedText = `${verifiedContext} ${base.situationSummary} ${base.chaseAnalysis ?? ''} ${base.highlights.join(' ')}`;

  try {
    const reply = await generateGeminiText({
      systemInstruction: INSIGHTS_SYSTEM_INSTRUCTION,
      prompt: `VERIFIED_STATS:\n${verifiedContext}\n\nRespond with the 4 factual lines (SITUATION, H1, H2, H3).`,
      timeoutMs: 6000,
      maxRetries: 1,
      temperature: 0.1,
      maxOutputTokens: 220,
    });

    if (typeof reply !== 'string') {
      insightsResponseCache.set(cacheKey, base, 15_000);
      return base;
    }

    const parsed = parseGroundedInsightsReply(reply, allowedText);
    if (!parsed) {
      insightsResponseCache.set(cacheKey, base, 15_000);
      return base;
    }

    const enriched: MatchInsights = {
      ...base,
      source: 'ai',
      situationSummary: parsed.situationSummary,
      highlights: parsed.highlights,
    };
    insightsResponseCache.set(cacheKey, enriched, 20_000);
    return enriched;
  } catch (err) {
    recordAiQuotaError(err);
    insightsResponseCache.set(cacheKey, base, 15_000);
    return base;
  }
}

const INNINGS_SUMMARY_INSTRUCTION = `You are a concise cricket analyst summarizing a completed innings.
Output EXACTLY 3 lines (H1, H2, H3) using ONLY the VERIFIED_INNINGS JSON provided.
Do NOT invent shot types, fielding positions, or numbers absent from the JSON:
H1: <Team score, overs, run rate, and target/result context>
H2: <Top batter performance in this innings>
H3: <Top bowler performance or boundary/wicket summary>`;

export async function generateAndPersistInningsSummary(params: {
  matchId: string;
  inningsId: string;
  inningsNumber: number;
  resultText: string | null;
  allowAi?: boolean;
}): Promise<string[] | null> {
  const innings = await prisma.innings.findUnique({
    where: { id: params.inningsId },
    include: {
      playerStats: {
        include: { player: true },
      },
    },
  });
  if (!innings) return null;

  if (Array.isArray(innings.aiSummary) && innings.aiSummary.length === 3) {
    return innings.aiSummary as string[];
  }

  const overs = calculateOversString(innings.legalBalls);
  const runRate = calculateRunRate(innings.totalRuns, innings.legalBalls);
  const batters = innings.playerStats
    .filter((s) => s.player.team === innings.battingTeam && (s.runsScored > 0 || s.ballsFaced > 0))
    .sort((a, b) => b.runsScored - a.runsScored || a.ballsFaced - b.ballsFaced);
  const bowlers = innings.playerStats
    .filter((s) => s.player.team === innings.bowlingTeam && s.ballsBowled > 0)
    .sort((a, b) => b.wicketsTaken - a.wicketsTaken || a.runsConceded - b.runsConceded);

  const topBat = batters[0];
  const topBowl = bowlers[0];

  const deterministic: [string, string, string] = [
    `${innings.battingTeam} finished Innings ${innings.inningsNumber} at ${innings.totalRuns}/${innings.totalWickets} (${overs} overs, RR ${runRate.toFixed(2)})${params.resultText ? ` — ${params.resultText}` : ''}.`,
    topBat
      ? `${topBat.player.name} top-scored with ${topBat.runsScored} runs off ${topBat.ballsFaced} balls (${topBat.fours} fours, ${topBat.sixes} sixes).`
      : `${innings.battingTeam} batters posted ${innings.totalRuns} total runs against ${innings.bowlingTeam}.`,
    topBowl
      ? `${topBowl.player.name} led the ${innings.bowlingTeam} attack with ${topBowl.wicketsTaken}/${topBowl.runsConceded} (${calculateOversString(topBowl.ballsBowled)} overs).`
      : `${innings.bowlingTeam} claimed ${innings.totalWickets} wickets across ${overs} overs.`,
  ];

  let finalHighlights: string[] = deterministic;

  if (
    params.allowAi !== false &&
    isAiConfigured() &&
    !isAiInCooldown() &&
    aiQuotaManager.tryConsume('interactive', 'summary')
  ) {
    const context = {
      matchId: params.matchId,
      inningsNumber: innings.inningsNumber,
      battingTeam: innings.battingTeam,
      bowlingTeam: innings.bowlingTeam,
      runs: innings.totalRuns,
      wickets: innings.totalWickets,
      overs,
      runRate,
      target: innings.target,
      resultText: params.resultText,
      topBatter: topBat
        ? {
            name: topBat.player.name,
            runs: topBat.runsScored,
            balls: topBat.ballsFaced,
            fours: topBat.fours,
            sixes: topBat.sixes,
          }
        : null,
      topBowler: topBowl
        ? {
            name: topBowl.player.name,
            wickets: topBowl.wicketsTaken,
            runsConceded: topBowl.runsConceded,
            overs: calculateOversString(topBowl.ballsBowled),
          }
        : null,
    };

    try {
      const reply = await generateGeminiText({
        systemInstruction: INNINGS_SUMMARY_INSTRUCTION,
        prompt: `VERIFIED_INNINGS:\n${JSON.stringify(context)}\n\nOutput H1, H2, and H3:`,
        timeoutMs: 6000,
        maxRetries: 1,
        temperature: 0.1,
        maxOutputTokens: 200,
      });

      if (typeof reply === 'string' && !containsBannedCricketTerms(reply)) {
        const lines = reply
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const parsed = ['H1:', 'H2:', 'H3:'].map((prefix) =>
          lines.find((l) => l.toUpperCase().startsWith(prefix))?.slice(3).trim() ?? '',
        );
        const allowedContext = `${JSON.stringify(context)} ${deterministic.join(' ')}`;
        if (
          parsed.every((p) => p.length > 0) &&
          validateGroundedNumbers(parsed.join(' '), allowedContext)
        ) {
          finalHighlights = parsed;
        }
      }
    } catch (err) {
      recordAiQuotaError(err);
    }
  }

  await prisma.innings.update({
    where: { id: innings.id },
    data: { aiSummary: finalHighlights },
  });

  return finalHighlights;
}
