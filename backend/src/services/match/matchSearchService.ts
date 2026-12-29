import { listMatches } from './matchService.js';

export interface SearchableMatchRecord {
  id: string;
  teamA: string;
  teamB: string;
  status: string;
  source?: 'DEMO' | 'LIVE_API';
  isSimulated?: boolean;
  provider?: string | null;
  matchType?: string;
  matchNumberLabel?: string | null;
  seriesName?: string | null;
  venue?: string | null;
  resultText?: string | null;
  scheduledStartAt?: string | null;
  completedAt?: string | null;
  lastSyncedAt?: string | null;
  [key: string]: unknown;
}

const TEAM_ALIASES: Record<string, string[]> = {
  india: ['ind', 'team india', 'bcci'],
  'india women': ['indw', 'ind w', 'india w'],
  'sri lanka': ['sl', 'srilanka', 'slc'],
  'sri lanka women': ['slw', 'sl w', 'sri lanka w'],
  australia: ['aus', 'aussies'],
  'australia women': ['ausw', 'aus w'],
  'new zealand': ['nz', 'newzealand', 'blackcaps', 'black caps'],
  'new zealand women': ['nzw', 'nz w', 'white ferns'],
  england: ['eng'],
  'england women': ['engw', 'eng w'],
  'south africa': ['sa', 'rsa', 'southafrica', 'proteas'],
  'south africa women': ['saw', 'rsaw', 'sa w'],
  pakistan: ['pak'],
  'pakistan women': ['pakw', 'pak w'],
  bangladesh: ['ban', 'bdesh', 'tigers'],
  'bangladesh women': ['banw', 'ban w'],
  'west indies': ['wi', 'windies', 'westindies'],
  'west indies women': ['wiw', 'wi w'],
  afghanistan: ['afg'],
  ireland: ['ire'],
  'ireland women': ['irew', 'ire w'],
  zimbabwe: ['zim'],
  netherlands: ['ned', 'holland'],
  scotland: ['sco'],
  nepal: ['nep'],
  uae: ['united arab emirates'],
  'united arab emirates': ['uae'],
  usa: ['united states'],
  'united states': ['usa'],
  'indonesia women': ['idn', 'idnw', 'idn w'],
  'philippines women': ['phl', 'phlw', 'phl w', 'phi'],
  thailand: ['tha'],
  'thailand women': ['thaw', 'tha w'],
  uzbekistan: ['uzb'],
  'sydney sixers': ['six', 'sixers'],
  'sydney thunder': ['thu', 'thunder'],
  'brisbane heat': ['hea', 'heat'],
  'melbourne stars': ['sta', 'stars'],
  'melbourne renegades': ['ren', 'renegades'],
  'perth scorchers': ['sco', 'scorchers'],
  'adelaide strikers': ['str', 'strikers'],
  'hobart hurricanes': ['hur', 'hurricanes'],
  'mumbai indians': ['mi'],
  'chennai super kings': ['csk'],
  'royal challengers bengaluru': ['rcb', 'bangalore'],
  'kolkata knight riders': ['kkr'],
  'sunrisers hyderabad': ['srh'],
  'rajasthan royals': ['rr'],
  'delhi capitals': ['dc'],
  'gujarat titans': ['gt'],
  'lucknow super giants': ['lsg'],
  'punjab kings': ['pbks', 'kxip'],
  jharkhand: ['jha'],
  hyderabad: ['hyd'],
  knights: ['kni'],
  titans: ['tit'],
  boland: ['bol'],
  'western province': ['wp'],
  dolphins: ['dol'],
  'north west': ['nw'],
  'north west - eastvaal renault dragons': ['nw', 'north west', 'dragons'],
};

const ALIAS_CANONICAL_HINTS = new Map<string, string[]>();
for (const [canonical, aliases] of Object.entries(TEAM_ALIASES)) {
  for (const a of aliases) {
    const key = a.toLowerCase();
    const list = ALIAS_CANONICAL_HINTS.get(key) ?? [];
    list.push(canonical);
    ALIAS_CANONICAL_HINTS.set(key, list);
  }
}

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’.,/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearchQuery(rawQuery: string): {
  tokens: string[];
  leftSideTokens: string[] | null;
  rightSideTokens: string[] | null;
} {
  const rawLower = rawQuery.toLowerCase().trim();
  if (!rawLower) {
    return { tokens: [], leftSideTokens: null, rightSideTokens: null };
  }

  // Detect explicit fixture separator (vs, v, versus, hyphen/slash between teams)
  const sepMatch = rawLower.match(
    /^(.+?)\s+(?:vs\.?|versus|v\.?|[-–—/])\s+(.+)$|^(?!t20\b|u19\b)([a-z0-9\s]+?)[-–—/]([a-z0-9\s]+?)$/i,
  );

  let leftSideTokens: string[] | null = null;
  let rightSideTokens: string[] | null = null;

  if (sepMatch) {
    const leftRaw = (sepMatch[1] ?? sepMatch[3] ?? '').trim();
    const rightRaw = (sepMatch[2] ?? sepMatch[4] ?? '').trim();
    const lTokens = normalizeSearchText(leftRaw)
      .split(' ')
      .filter((t) => t && t !== 'vs' && t !== 'v' && t !== 'versus');
    const rTokens = normalizeSearchText(rightRaw)
      .split(' ')
      .filter((t) => t && t !== 'vs' && t !== 'v' && t !== 'versus');
    if (lTokens.length > 0 && rTokens.length > 0) {
      leftSideTokens = lTokens;
      rightSideTokens = rTokens;
    }
  }

  const normalized = normalizeSearchText(rawQuery);
  const allParts = normalized.split(' ').filter(Boolean);
  const stripped = allParts.filter((t) => t !== 'vs' && t !== 'v' && t !== 'versus');
  const tokens = stripped.length > 0 ? stripped : allParts;

  return { tokens, leftSideTokens, rightSideTokens };
}

function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: la + 1 }, () =>
    new Array<number>(lb + 1).fill(0),
  );
  for (let i = 0; i <= la; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lb; j += 1) dp[0][j] = j;

  for (let i = 1; i <= la; i += 1) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[la][lb];
}

function deriveTeamCodes(teamName: string): string[] {
  const norm = normalizeSearchText(teamName);
  const aliases = TEAM_ALIASES[norm] ?? [];
  const words = norm
    .split(' ')
    .filter((w) => w && !/^(team|xi|cricket|club)$/i.test(w));

  const codes = new Set<string>(aliases.map((a) => normalizeSearchText(a)));
  const isWomenTeam = words.includes('women') || words.includes('w');
  if (words.length >= 2) {
    codes.add(words.map((w) => w[0]).join(''));
    const nonWomenWords = words.filter((w) => w !== 'women' && w !== 'w');
    if (isWomenTeam) {
      if (nonWomenWords.length >= 2) {
        codes.add(`${nonWomenWords.map((w) => w[0]).join('')}w`);
      } else if (nonWomenWords.length === 1) {
        codes.add(`${nonWomenWords[0].slice(0, 3)}w`);
      }
    } else if (nonWomenWords.length >= 2) {
      codes.add(nonWomenWords.map((w) => w[0]).join(''));
    } else if (nonWomenWords.length === 1) {
      codes.add(nonWomenWords[0].slice(0, 3));
    }
  } else if (words.length === 1 && words[0].length >= 2) {
    codes.add(words[0].slice(0, 3));
    codes.add(words[0].slice(0, 2));
  }
  return Array.from(codes).filter(Boolean);
}

interface IndexedTeam {
  norm: string;
  compact: string;
  words: string[];
  codes: string[];
}

function indexTeam(teamName: string): IndexedTeam {
  const norm = normalizeSearchText(teamName);
  return {
    norm,
    compact: norm.replace(/\s+/g, ''),
    words: norm.split(' ').filter(Boolean),
    codes: deriveTeamCodes(teamName),
  };
}

function scoreTokenAgainstTeam(token: string, team: IndexedTeam): number {
  if (team.norm === token || team.codes.includes(token)) return 120;
  const expandedHints = ALIAS_CANONICAL_HINTS.get(token) ?? [];
  let hintScore = 0;
  for (const hint of expandedHints) {
    if (team.norm === hint) return 120;
    if (team.norm.includes(hint)) hintScore = Math.max(hintScore, 82);
  }
  if (hintScore > 0) return hintScore;
  if (team.words.some((w) => w === token)) return 90;
  if (token.length >= 3 && (team.norm.startsWith(token) || team.words.some((w) => w.startsWith(token)))) {
    return 65;
  }
  if (token.length >= 3 && (team.norm.includes(token) || team.compact.includes(token))) {
    return 45;
  }

  // Reasonable typo tolerance for length >= 4 tokens
  const maxEdits = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
  if (maxEdits > 0) {
    const candidates = [team.compact, ...team.words.filter((w) => w.length >= 4)];
    for (const c of candidates) {
      const dist = damerauLevenshtein(token, c, maxEdits);
      if (dist <= maxEdits) {
        return dist === 1 ? 28 : 18;
      }
    }
  }
  return 0;
}

function scoreTokenAgainstMetadata(token: string, metaWords: string[], metaJoined: string, metaCompact: string): number {
  if (metaWords.includes(token)) return 45;
  if (token.length >= 2 && metaWords.some((w) => w.startsWith(token))) return 32;
  if (token.length >= 3 && (metaJoined.includes(token) || metaCompact.includes(token))) return 22;

  const maxEdits = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
  if (maxEdits > 0) {
    for (const w of metaWords) {
      if (w.length < 4) continue;
      const dist = damerauLevenshtein(token, w, maxEdits);
      if (dist <= maxEdits) {
        return dist === 1 ? 14 : 9;
      }
    }
  }
  return 0;
}

export function scoreMatchAgainstQuery(match: SearchableMatchRecord, rawQuery: string): number {
  const { tokens, leftSideTokens, rightSideTokens } = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return 1;

  const teamAIdx = indexTeam(match.teamA);
  const teamBIdx = indexTeam(match.teamB);

  const metaJoined = normalizeSearchText(
    [
      match.seriesName ?? '',
      match.venue ?? '',
      match.matchType ?? '',
      (match.matchType ?? '').toUpperCase() === 'T20' ? 't20i' : '',
      match.matchNumberLabel ?? '',
      match.status,
      match.resultText ?? '',
      match.source === 'DEMO' || match.isSimulated ? 'demo sandbox simulator' : '',
    ].join(' '),
  );
  const metaCompact = metaJoined.replace(/\s+/g, '');
  const metaWords = metaJoined.split(' ').filter(Boolean);

  // If user typed explicit "A vs B" / "A - B" separator, score direct + reversed matchup cleanly
  let fixturePairBonus = 0;
  if (leftSideTokens && rightSideTokens) {
    const scoreSide = (sideTokens: string[], t: IndexedTeam): number => {
      let sideScore = 0;
      let matchedTeamTokens = 0;
      for (const st of sideTokens) {
        const s = scoreTokenAgainstTeam(st, t);
        if (s > 0) {
          sideScore += s;
          matchedTeamTokens += 1;
        } else if (scoreTokenAgainstMetadata(st, metaWords, metaJoined, metaCompact) === 0) {
          return 0;
        }
      }
      return matchedTeamTokens > 0 ? sideScore / matchedTeamTokens : 0;
    };

    const directA = scoreSide(leftSideTokens, teamAIdx);
    const directB = scoreSide(rightSideTokens, teamBIdx);
    const revA = scoreSide(rightSideTokens, teamAIdx);
    const revB = scoreSide(leftSideTokens, teamBIdx);

    const directPair = directA > 0 && directB > 0 ? directA + directB : 0;
    const revPair = revA > 0 && revB > 0 ? revA + revB : 0;
    const bestPair = Math.max(directPair, revPair);

    if (bestPair === 0) {
      return 0;
    }
    fixturePairBonus = 150 + Math.round(bestPair);
  }

  let totalScore = fixturePairBonus;
  for (const tok of tokens) {
    const bestTeam = Math.max(
      scoreTokenAgainstTeam(tok, teamAIdx),
      scoreTokenAgainstTeam(tok, teamBIdx),
    );
    const bestMeta = scoreTokenAgainstMetadata(tok, metaWords, metaJoined, metaCompact);
    const best = Math.max(bestTeam, bestMeta);
    if (best === 0) {
      return 0;
    }
    totalScore += best;
  }

  // Also support space-omitted multi-word team/series typos (e.g. "srilanka", "srilnka")
  if (tokens.length === 1 && tokens[0].length >= 6) {
    if (teamAIdx.compact.includes(tokens[0]) || teamBIdx.compact.includes(tokens[0])) {
      totalScore += 30;
    }
  }

  // Priority tie-breakers without overpowering exact relevance: real live > upcoming > completed > demo
  if (match.source !== 'DEMO' && !match.isSimulated) {
    if (match.status === 'LIVE' || match.status === 'DELAYED') totalScore += 12;
    else if (match.status === 'UPCOMING' || match.status === 'POSTPONED') totalScore += 8;
    else totalScore += 5;
  }

  return totalScore;
}

export async function searchMatchesFromDatabase(params: {
  query: string;
  limit?: number;
  statusFilter?: string;
  formatFilter?: string;
}): Promise<{
  query: string;
  normalizedTokens: string[];
  total: number;
  matches: SearchableMatchRecord[];
}> {
  const limit = Math.min(50, Math.max(1, params.limit ?? 20));
  const rawQuery = params.query.trim();
  const { tokens } = tokenizeSearchQuery(rawQuery);

  const allMatches = (await listMatches()) as SearchableMatchRecord[];

  const candidates = allMatches.filter((m) => {
    if (params.statusFilter && params.statusFilter !== 'ALL') {
      if (m.status.toUpperCase() !== params.statusFilter.toUpperCase()) return false;
    }
    if (params.formatFilter && params.formatFilter !== 'ALL') {
      if ((m.matchType ?? '').toUpperCase() !== params.formatFilter.toUpperCase()) return false;
    }
    return true;
  });

  const scored: Array<{ match: SearchableMatchRecord; score: number }> = [];
  for (const match of candidates) {
    const score = scoreMatchAgainstQuery(match, rawQuery);
    if (score > 0) {
      scored.push({ match, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ta = a.match.scheduledStartAt ? new Date(a.match.scheduledStartAt).getTime() : 0;
    const tb = b.match.scheduledStartAt ? new Date(b.match.scheduledStartAt).getTime() : 0;
    return tb - ta;
  });

  // Deduplicate cleanly while keeping distinct doubleheaders (1st T20I vs 2nd T20I)
  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();
  const deduped: SearchableMatchRecord[] = [];

  for (const item of scored) {
    const m = item.match;
    if (seenIds.has(m.id)) continue;
    const teamsSorted = [normalizeSearchText(m.teamA), normalizeSearchText(m.teamB)].sort().join('|');
    const dateBucket = (m.scheduledStartAt ?? m.completedAt ?? '').slice(0, 10);
    const sig = `${teamsSorted}|${(m.matchType ?? '').toUpperCase()}|${m.status}|${(m.matchNumberLabel ?? '').toLowerCase()}|${dateBucket}|${(m.resultText ?? '').toLowerCase()}`;
    if (seenSignatures.has(sig)) continue;
    seenIds.add(m.id);
    seenSignatures.add(sig);
    deduped.push(m);
  }

  return {
    query: rawQuery,
    normalizedTokens: tokens,
    total: deduped.length,
    matches: deduped.slice(0, limit),
  };
}
