import { env } from '../../config/env.js';
import { CommittedBallEvent } from '../simulator/matchEngine.js';
import {
  aiQuotaManager,
  containsBannedCricketTerms,
  isAiInCooldown,
  recordAiQuotaError,
  validateGroundedNumbers,
} from './aiCacheAndQuota.js';
import { generateGeminiText, isAiConfigured } from './geminiClient.js';

export interface GeneratedCommentary {
  text: string;
  source: 'AI' | 'FALLBACK';
}

const SYSTEM_INSTRUCTION = `You are a concise cricket live-score announcer.
Write exactly ONE short, factual sentence of commentary (max 25 words) using ONLY the JSON delivery data provided.
STRICT RULES:
- Do NOT invent shot types (no "cover drive", "pull", "yorker", "cut", etc.).
- Do NOT invent fielding positions (no "mid-off", "deep square leg", "slips", etc.).
- Do NOT invent crowd reactions, weather, or extra statistics not in the JSON.
- Mention the batter, bowler, runs/wicket/extra outcome, and team score accurately.`;

export function buildFallbackCommentary(event: CommittedBallEvent): string {
  const scoreSummary = `${event.battingTeam} ${event.score.runs}/${event.score.wickets} (${event.score.overs})`;

  if (event.extraType === 'WIDE') {
    return `${event.bowler} bowls a wide to ${event.batter}, ${event.extras} extra run added. ${scoreSummary}.`;
  }

  if (event.extraType === 'NO_BALL') {
    const total = event.runs + event.extras;
    return `No-ball by ${event.bowler} to ${event.batter}; ${total} run${total === 1 ? '' : 's'} added. ${scoreSummary}.`;
  }

  if (event.isWicket) {
    const kind = event.wicketType.toLowerCase().replace('_', ' ');
    return `Wicket! ${event.bowler} dismisses ${event.batter} (${kind}). ${scoreSummary}.`;
  }

  if (event.runs === 0) {
    return `Dot ball from ${event.bowler} to ${event.batter}, no runs scored. ${scoreSummary}.`;
  }

  if (event.runs === 4 || event.runs === 6) {
    if (event.score.target !== null && event.score.runs < event.score.target) {
      const remaining = event.score.target - event.score.runs;
      return `${event.batter} adds ${event.runs} runs to ${event.battingTeam}'s total against ${event.bowler}; ${remaining} needed. ${scoreSummary}.`;
    }
    return `${event.batter} adds ${event.runs} runs to ${event.battingTeam}'s total against ${event.bowler}. ${scoreSummary}.`;
  }

  return `${event.batter} scores ${event.runs} run${event.runs === 1 ? '' : 's'} off ${event.bowler}. ${scoreSummary}.`;
}

function isValidCommentaryOutput(text: string, suppliedContextJson: string): boolean {
  if (!text || text.length > 220) return false;
  if (containsBannedCricketTerms(text)) return false;
  return validateGroundedNumbers(text, suppliedContextJson);
}

export async function generateDeliveryCommentary(
  event: CommittedBallEvent,
): Promise<GeneratedCommentary> {
  const fallback = buildFallbackCommentary(event);

  if (!isAiConfigured()) {
    return { text: fallback, source: 'FALLBACK' };
  }

  if (isAiInCooldown()) {
    return { text: fallback, source: 'FALLBACK' };
  }

  if (!aiQuotaManager.tryConsume('background', 'commentary')) {
    return { text: fallback, source: 'FALLBACK' };
  }

  const suppliedData = {
    batter: event.batter,
    bowler: event.bowler,
    battingTeam: event.battingTeam,
    bowlingTeam: event.bowlingTeam,
    runs: event.runs,
    extras: event.extras,
    extraType: event.extraType,
    isWicket: event.isWicket,
    wicketType: event.isWicket ? event.wicketType : undefined,
    innings: event.innings,
    over: event.over,
    ball: event.ball,
    score: `${event.score.runs}/${event.score.wickets}`,
    overs: event.score.overs,
    runRate: event.score.runRate,
    target: event.score.target,
    runsNeeded:
      event.score.target !== null ? Math.max(0, event.score.target - event.score.runs) : undefined,
    requiredRunRate: event.score.requiredRunRate,
  };
  const suppliedJson = JSON.stringify(suppliedData);

  try {
    const text = await generateGeminiText({
      systemInstruction: SYSTEM_INSTRUCTION,
      prompt: `Generate one factual sentence of commentary for this delivery:\n${suppliedJson}`,
      timeoutMs: 5000,
      maxRetries: 1,
      temperature: 0.2,
      maxOutputTokens: 120,
    });

    if (typeof text !== 'string') {
      return { text: fallback, source: 'FALLBACK' };
    }

    const singleLine = text.replace(/\s+/g, ' ').trim();
    if (!isValidCommentaryOutput(singleLine, suppliedJson)) {
      return { text: fallback, source: 'FALLBACK' };
    }

    return { text: singleLine, source: 'AI' };
  } catch (err) {
    recordAiQuotaError(err);
    const msg = err instanceof Error ? err.message : 'AI unavailable';
    if (!msg.includes('429') && !msg.toLowerCase().includes('resource_exhausted')) {
      console.warn('[Commentary] Falling back to deterministic commentary:', msg);
    }
    return { text: fallback, source: 'FALLBACK' };
  }
}
