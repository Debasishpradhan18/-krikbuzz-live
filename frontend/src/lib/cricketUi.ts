import { MatchSummary } from '@/types';

export interface TeamMeta {
  code: string;
  accentColor: string;
}

const KNOWN_TEAM_CODES: Record<string, { code: string; accent: string }> = {
  india: { code: 'IND', accent: '#00B8F5' },
  'india women': { code: 'INDW', accent: '#00B8F5' },
  australia: { code: 'AUS', accent: '#F59E0B' },
  'australia women': { code: 'AUSW', accent: '#F59E0B' },
  'south africa': { code: 'RSA', accent: '#00E676' },
  'south africa women': { code: 'RSAW', accent: '#00E676' },
  england: { code: 'ENG', accent: '#3B82F6' },
  'england women': { code: 'ENGW', accent: '#3B82F6' },
  'new zealand': { code: 'NZ', accent: '#94A3B8' },
  'new zealand women': { code: 'NZW', accent: '#94A3B8' },
  pakistan: { code: 'PAK', accent: '#10B981' },
  'sri lanka': { code: 'SL', accent: '#2563EB' },
  bangladesh: { code: 'BAN', accent: '#16A34A' },
  'west indies': { code: 'WI', accent: '#991B1B' },
  afghanistan: { code: 'AFG', accent: '#0EA5E9' },
  ireland: { code: 'IRE', accent: '#22C55E' },
  zimbabwe: { code: 'ZIM', accent: '#EF4444' },
  'sydney sixers': { code: 'SIX', accent: '#EC4899' },
  'sydney thunder': { code: 'THU', accent: '#22C55E' },
  'brisbane heat': { code: 'HEA', accent: '#00B8F5' },
  'melbourne stars': { code: 'STA', accent: '#10B981' },
  'melbourne renegades': { code: 'REN', accent: '#EF4444' },
  'perth scorchers': { code: 'SCO', accent: '#F97316' },
  'adelaide strikers': { code: 'STR', accent: '#0EA5E9' },
  'hobart hurricanes': { code: 'HUR', accent: '#A855F7' },
  'mumbai indians': { code: 'MI', accent: '#0284C7' },
  'chennai super kings': { code: 'CSK', accent: '#FACC15' },
  'royal challengers bengaluru': { code: 'RCB', accent: '#EF4444' },
  'kolkata knight riders': { code: 'KKR', accent: '#9333EA' },
  'sunrisers hyderabad': { code: 'SRH', accent: '#F97316' },
  'rajasthan royals': { code: 'RR', accent: '#EC4899' },
  'delhi capitals': { code: 'DC', accent: '#2563EB' },
  'gujarat titans': { code: 'GT', accent: '#0EA5E9' },
  'lucknow super giants': { code: 'LSG', accent: '#38BDF8' },
  'punjab kings': { code: 'PBKS', accent: '#DC2626' },
};

const PALETTE = ['#00B8F5', '#00E676', '#F59E0B', '#EC4899', '#A855F7', '#38BDF8'];

export function getTeamMeta(teamName: string): TeamMeta {
  const key = teamName.trim().toLowerCase();
  if (KNOWN_TEAM_CODES[key]) {
    return {
      code: KNOWN_TEAM_CODES[key].code,
      accentColor: KNOWN_TEAM_CODES[key].accent,
    };
  }

  const words = teamName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(team|xi|cricket|club)$/i.test(w));

  let code = 'TM';
  if (words.length >= 2) {
    code = words
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('');
  } else if (words.length === 1) {
    code = words[0].slice(0, 3).toUpperCase();
  }

  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }

  return {
    code,
    accentColor: PALETTE[hash % PALETTE.length],
  };
}

export type MatchCategory = 'International' | 'Womens' | 'Franchise' | 'Domestic' | 'Demo';

export function classifyMatchCategory(match: MatchSummary): MatchCategory {
  if (match.source === 'DEMO' || match.isSimulated) return 'Demo';
  const combined = `${match.seriesName ?? ''} ${match.teamA} ${match.teamB}`.toLowerCase();
  if (/\bwomen\b|wbbl|wpl/.test(combined)) return 'Womens';
  if (/bbl|big bash|ipl|psl|cpl|ilt20|sa20|mlc|bpl|hundred|lanka premier|super smash|franchise/.test(combined)) {
    return 'Franchise';
  }
  if (/ranji|vijay hazare|sheffield|county|plunket|ford trophy|domestic|a team/.test(combined)) {
    return 'Domestic';
  }
  return 'International';
}

export function formatRelativeAge(iso?: string | null, nowMs: number = Date.now()): string {
  if (!iso) return 'Not synced';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function getTeamScoreLine(match: MatchSummary, teamName: string): {
  runs: number;
  wickets: number;
  overs: string;
} | null {
  const inn = match.allInningsScores?.find(
    (s) => s.battingTeam.toLowerCase() === teamName.toLowerCase(),
  );
  if (inn) {
    return { runs: inn.runs, wickets: inn.wickets, overs: inn.overs };
  }
  if (match.battingTeam?.toLowerCase() === teamName.toLowerCase() && match.status !== 'UPCOMING') {
    return {
      runs: match.score.runs,
      wickets: match.score.wickets,
      overs: match.score.overs,
    };
  }
  return null;
}

export function isLiveOrDelayedStatus(status?: string | null): boolean {
  return status === 'LIVE' || status === 'DELAYED';
}

export function isScheduledStatus(status?: string | null): boolean {
  return status === 'UPCOMING' || status === 'POSTPONED';
}

export function isTerminalStatus(status?: string | null): boolean {
  return status === 'COMPLETED' || status === 'ABANDONED';
}

export function formatUtcToIst(
  iso?: string | null,
  options: { includeDate?: boolean; includeYear?: boolean; includeSeconds?: boolean } = {},
): string {
  if (!iso) return 'Not available';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Not available';

  const fmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: options.includeDate === false ? undefined : '2-digit',
    month: options.includeDate === false ? undefined : 'short',
    year: options.includeYear ? 'numeric' : undefined,
    hour: 'numeric',
    minute: '2-digit',
    second: options.includeSeconds ? '2-digit' : undefined,
    hour12: true,
  });

  return `${fmt.format(date).replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase())} IST`;
}

export function formatLifecycleStatusText(match: MatchSummary): string {
  const isDemo = match.source === 'DEMO' || match.isSimulated;
  if (isDemo) {
    return match.resultText || 'Continuous T20 simulator active';
  }

  const rawResult = match.resultText?.trim() || '';
  const hasRawGmtSchedule =
    /\b(?:starts\s+at|match\s+starts\s+at)\b.*\b(?:gmt|utc)\b/i.test(rawResult);

  if (match.status === 'ABANDONED') {
    return rawResult || 'Match abandoned';
  }
  if (match.status === 'POSTPONED') {
    return rawResult || 'Match postponed';
  }
  if (match.status === 'COMPLETED') {
    return rawResult && !hasRawGmtSchedule ? rawResult : 'Match completed';
  }
  if (match.status === 'DELAYED') {
    if (rawResult && !hasRawGmtSchedule) {
      return rawResult;
    }
    return match.scheduledStartAt
      ? `Play delayed (scheduled ${formatUtcToIst(match.scheduledStartAt)})`
      : 'Play delayed — awaiting provider update';
  }
  if (match.status === 'UPCOMING') {
    if (match.scheduledStartAt) {
      const ist = formatUtcToIst(match.scheduledStartAt);
      return match.staleStatusWarning
        ? `Scheduled ${ist} — awaiting official status update`
        : `Starts ${ist}`;
    }
    if (rawResult && !hasRawGmtSchedule) {
      return rawResult;
    }
    return match.staleStatusWarning
      ? 'Start time passed — awaiting official update'
      : 'Fixture scheduled';
  }

  if (rawResult && !hasRawGmtSchedule) {
    return rawResult;
  }
  if (match.score.target && match.score.target > match.score.runs) {
    return `${match.battingTeam} need ${match.score.target - match.score.runs} runs${
      match.remainingBalls ? ` from ${match.remainingBalls} balls` : ''
    }`;
  }
  return `${match.battingTeam} at the crease`;
}

export function getDataFreshnessState(match: MatchSummary, nowMs: number = Date.now()): {
  label:
    | 'Live'
    | 'Updating'
    | 'Delayed'
    | 'Completed'
    | 'Abandoned'
    | 'Postponed'
    | 'Scheduled'
    | 'Demo Live'
    | 'Data unavailable';
  tone: 'live' | 'green' | 'warning' | 'muted' | 'cyan';
  detail: string;
} {
  if (match.source === 'DEMO' || match.isSimulated) {
    return {
      label: 'Demo Live',
      tone: 'warning',
      detail: 'Isolated competition simulator active',
    };
  }
  if (match.status === 'ABANDONED') {
    return {
      label: 'Abandoned',
      tone: 'muted',
      detail: match.lastSyncedAt
        ? `Verified ${formatUtcToIst(match.lastSyncedAt, { includeDate: false })}`
        : 'Match abandoned',
    };
  }
  if (match.status === 'POSTPONED') {
    return {
      label: 'Postponed',
      tone: 'warning',
      detail: match.scheduledStartAt
        ? `Revised ${formatUtcToIst(match.scheduledStartAt)}`
        : 'Fixture postponed',
    };
  }
  if (match.status === 'COMPLETED') {
    return {
      label: 'Completed',
      tone: 'muted',
      detail: match.completedAt
        ? formatUtcToIst(match.completedAt)
        : match.lastSyncedAt
          ? `Verified ${formatRelativeAge(match.lastSyncedAt, nowMs)}`
          : 'Final result stored',
    };
  }
  if (match.status === 'UPCOMING') {
    if (match.staleStatusWarning) {
      return {
        label: 'Delayed',
        tone: 'warning',
        detail: 'Start time passed · Awaiting update',
      };
    }
    return {
      label: 'Scheduled',
      tone: 'cyan',
      detail: match.scheduledStartAt
        ? formatUtcToIst(match.scheduledStartAt)
        : 'Match has not started',
    };
  }
  if (match.status === 'DELAYED') {
    return {
      label: 'Delayed',
      tone: 'warning',
      detail: match.lastSyncedAt
        ? `Checked ${formatRelativeAge(match.lastSyncedAt, nowMs)}`
        : 'Play delayed',
    };
  }
  if (!match.lastSyncedAt) {
    return {
      label: 'Data unavailable',
      tone: 'warning',
      detail: 'Awaiting live provider sync',
    };
  }
  const ageSec = Math.max(0, Math.floor((nowMs - new Date(match.lastSyncedAt).getTime()) / 1000));
  if (match.staleStatusWarning || ageSec > 120) {
    return {
      label: 'Delayed',
      tone: 'warning',
      detail: `Last updated ${formatRelativeAge(match.lastSyncedAt, nowMs)}`,
    };
  }
  if (ageSec <= 25) {
    return {
      label: 'Live',
      tone: 'live',
      detail: `Updated ${ageSec}s ago`,
    };
  }
  return {
    label: 'Updating',
    tone: 'green',
    detail: `Synced ${ageSec}s ago`,
  };
}

const TEAM_SEARCH_ALIASES: Record<string, string[]> = {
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

const CLIENT_ALIAS_HINTS = new Map<string, string[]>();
for (const [canonical, aliases] of Object.entries(TEAM_SEARCH_ALIASES)) {
  for (const a of aliases) {
    const key = a.toLowerCase();
    const list = CLIENT_ALIAS_HINTS.get(key) ?? [];
    list.push(canonical);
    CLIENT_ALIAS_HINTS.set(key, list);
  }
}

function normalizeClientSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’.,/\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSearchTokens(rawQuery: string): string[] {
  const normalized = normalizeClientSearchText(rawQuery);
  if (!normalized) return [];
  const rawTokens = normalized.split(' ').filter(Boolean);
  const withoutVersus = rawTokens.filter((t) => t !== 'vs' && t !== 'v' && t !== 'versus');
  return withoutVersus.length > 0 ? withoutVersus : rawTokens;
}

function splitSearchSides(rawQuery: string): {
  tokens: string[];
  leftSideTokens: string[] | null;
  rightSideTokens: string[] | null;
} {
  const rawLower = rawQuery.toLowerCase().trim();
  const tokens = normalizeSearchTokens(rawQuery);
  if (!rawLower) return { tokens: [], leftSideTokens: null, rightSideTokens: null };

  const sepMatch = rawLower.match(
    /^(.+?)\s+(?:vs\.?|versus|v\.?|[-–—/])\s+(.+)$|^(?!t20\b|u19\b)([a-z0-9\s]+?)[-–—/]([a-z0-9\s]+?)$/i,
  );
  if (sepMatch) {
    const lTokens = normalizeSearchTokens(sepMatch[1] ?? sepMatch[3] ?? '');
    const rTokens = normalizeSearchTokens(sepMatch[2] ?? sepMatch[4] ?? '');
    if (lTokens.length > 0 && rTokens.length > 0) {
      return { tokens, leftSideTokens: lTokens, rightSideTokens: rTokens };
    }
  }
  return { tokens, leftSideTokens: null, rightSideTokens: null };
}

function editDistanceBounded(a: string, b: string, maxDist = 2): number {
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
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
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

function indexClientTeam(teamName: string) {
  const norm = normalizeClientSearchText(teamName);
  const words = norm.split(' ').filter((w) => w && !/^(team|xi|cricket|club)$/i.test(w));
  const codes = new Set<string>([
    getTeamMeta(teamName).code.toLowerCase(),
    ...(TEAM_SEARCH_ALIASES[norm] ?? []).map((a) => normalizeClientSearchText(a)),
  ]);
  const isWomenTeam = words.includes('women') || words.includes('w');
  if (words.length >= 2) {
    codes.add(words.map((w) => w[0]).join(''));
    const nonWomen = words.filter((w) => w !== 'women' && w !== 'w');
    if (isWomenTeam) {
      if (nonWomen.length >= 2) codes.add(`${nonWomen.map((w) => w[0]).join('')}w`);
      else if (nonWomen.length === 1) codes.add(`${nonWomen[0].slice(0, 3)}w`);
    } else if (nonWomen.length >= 2) {
      codes.add(nonWomen.map((w) => w[0]).join(''));
    } else if (nonWomen.length === 1) {
      codes.add(nonWomen[0].slice(0, 3));
    }
  } else if (words.length === 1 && words[0].length >= 2) {
    codes.add(words[0].slice(0, 3));
    codes.add(words[0].slice(0, 2));
  }
  return {
    norm,
    compact: norm.replace(/\s+/g, ''),
    words,
    codes: Array.from(codes).filter(Boolean),
  };
}

function scoreClientTeamToken(tok: string, team: ReturnType<typeof indexClientTeam>): number {
  if (team.norm === tok || team.codes.includes(tok)) return 120;
  const hints = CLIENT_ALIAS_HINTS.get(tok) ?? [];
  let hintScore = 0;
  for (const h of hints) {
    if (team.norm === h) return 120;
    if (team.norm.includes(h)) hintScore = Math.max(hintScore, 82);
  }
  if (hintScore > 0) return hintScore;
  if (team.words.some((w) => w === tok)) return 90;
  if (tok.length >= 3 && (team.norm.startsWith(tok) || team.words.some((w) => w.startsWith(tok)))) {
    return 65;
  }
  if (tok.length >= 3 && (team.norm.includes(tok) || team.compact.includes(tok))) return 45;

  const maxEdits = tok.length >= 7 ? 2 : tok.length >= 4 ? 1 : 0;
  if (maxEdits > 0) {
    for (const cand of [team.compact, ...team.words.filter((w) => w.length >= 4)]) {
      const dist = editDistanceBounded(tok, cand, maxEdits);
      if (dist <= maxEdits) return dist === 1 ? 28 : 18;
    }
  }
  return 0;
}

function scoreClientMetaToken(tok: string, metaWords: string[], metaJoined: string, metaCompact: string): number {
  if (metaWords.includes(tok)) return 45;
  if (tok.length >= 2 && metaWords.some((w) => w.startsWith(tok))) return 32;
  if (tok.length >= 3 && (metaJoined.includes(tok) || metaCompact.includes(tok))) return 22;
  const maxEdits = tok.length >= 7 ? 2 : tok.length >= 4 ? 1 : 0;
  if (maxEdits > 0) {
    for (const w of metaWords) {
      if (w.length < 4) continue;
      const dist = editDistanceBounded(tok, w, maxEdits);
      if (dist <= maxEdits) return dist === 1 ? 14 : 9;
    }
  }
  return 0;
}

export function scoreMatchSearch(match: MatchSummary, rawQuery: string): number {
  const { tokens, leftSideTokens, rightSideTokens } = splitSearchSides(rawQuery);
  if (tokens.length === 0) return 1;

  const teamAIdx = indexClientTeam(match.teamA);
  const teamBIdx = indexClientTeam(match.teamB);
  const metaJoined = normalizeClientSearchText(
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

  let fixturePairBonus = 0;
  if (leftSideTokens && rightSideTokens) {
    const scoreSide = (sideTokens: string[], t: ReturnType<typeof indexClientTeam>): number => {
      let sideScore = 0;
      let matched = 0;
      for (const st of sideTokens) {
        const s = scoreClientTeamToken(st, t);
        if (s > 0) {
          sideScore += s;
          matched += 1;
        } else if (scoreClientMetaToken(st, metaWords, metaJoined, metaCompact) === 0) {
          return 0;
        }
      }
      return matched > 0 ? sideScore / matched : 0;
    };

    const directA = scoreSide(leftSideTokens, teamAIdx);
    const directB = scoreSide(rightSideTokens, teamBIdx);
    const revA = scoreSide(rightSideTokens, teamAIdx);
    const revB = scoreSide(leftSideTokens, teamBIdx);
    const bestPair = Math.max(
      directA > 0 && directB > 0 ? directA + directB : 0,
      revA > 0 && revB > 0 ? revA + revB : 0,
    );
    if (bestPair === 0) return 0;
    fixturePairBonus = 150 + Math.round(bestPair);
  }

  let totalScore = fixturePairBonus;
  for (const tok of tokens) {
    const best = Math.max(
      scoreClientTeamToken(tok, teamAIdx),
      scoreClientTeamToken(tok, teamBIdx),
      scoreClientMetaToken(tok, metaWords, metaJoined, metaCompact),
    );
    if (best === 0) return 0;
    totalScore += best;
  }

  if (match.source !== 'DEMO' && !match.isSimulated) {
    if (match.status === 'LIVE' || match.status === 'DELAYED') totalScore += 12;
    else if (match.status === 'UPCOMING' || match.status === 'POSTPONED') totalScore += 8;
    else totalScore += 5;
  }
  return totalScore;
}

export function matchesSearchQuery(match: MatchSummary, rawQuery: string): boolean {
  return scoreMatchSearch(match, rawQuery) > 0;
}
