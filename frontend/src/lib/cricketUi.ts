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
