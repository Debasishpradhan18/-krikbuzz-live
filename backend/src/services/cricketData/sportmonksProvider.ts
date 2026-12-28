import { env } from '../../config/env.js';
import {
  CricketDataProvider,
  NormalizedBallEvent,
  NormalizedBatterStat,
  NormalizedBowlerStat,
  NormalizedInningsSnapshot,
  NormalizedLiveMatch,
  classifyCricketLifecycle,
  isTerminalLifecycleStatus,
  oversToLegalBalls,
  redactProviderSecrets,
} from './types.js';

interface SportmonksTeam {
  id?: number;
  name?: string;
}

interface SportmonksRun {
  team_id?: number;
  inning?: number;
  score?: number;
  wickets?: number;
  overs?: number | string;
}

interface SportmonksBattingRow {
  team_id?: number;
  scoreboard?: string;
  score?: number;
  ball?: number;
  four_x?: number;
  six_x?: number;
  wicket_id?: number | null;
  active?: boolean;
  batsman?: { fullname?: string };
}

interface SportmonksBowlingRow {
  team_id?: number;
  scoreboard?: string;
  overs?: number | string;
  runs?: number;
  wickets?: number;
  wide?: number;
  noball_runs?: number;
  active?: boolean;
  bowler?: { fullname?: string };
}

interface SportmonksBallRow {
  id?: number;
  scoreboard?: string;
  ball?: number;
  batsman?: { fullname?: string };
  bowler?: { fullname?: string };
  score?: {
    runs?: number;
    bye?: number;
    leg_bye?: number;
    noball?: number;
    noball_runs?: number;
    is_wicket?: boolean;
    ball?: boolean;
    name?: string;
  };
}

interface SportmonksFixture {
  id?: number | string;
  type?: string;
  status?: string;
  note?: string;
  localteam_id?: number;
  visitorteam_id?: number;
  localteam?: SportmonksTeam;
  visitorteam?: SportmonksTeam;
  venue?: { name?: string };
  league?: { name?: string };
  runs?: SportmonksRun[];
  batting?: SportmonksBattingRow[];
  bowling?: SportmonksBowlingRow[];
  balls?: SportmonksBallRow[];
}

export class SportmonksProvider implements CricketDataProvider {
  public readonly name = 'sportmonks' as const;
  private readonly baseUrl = 'https://cricket.sportmonks.com/api/v2.0';

  constructor(private readonly apiToken: string = env.SPORTMONKS_API_TOKEN) {}

  public isConfigured(): boolean {
    return Boolean(this.apiToken && this.apiToken.trim().length > 0);
  }

  private async requestJson<T>(path: string, query: Record<string, string> = {}): Promise<{ data?: T }> {
    if (!this.isConfigured()) {
      throw new Error('Sportmonks API token is not configured');
    }

    const url = new URL(`${this.baseUrl}${path}`);
    url.searchParams.set('api_token', this.apiToken.trim());
    for (const [k, v] of Object.entries(query)) {
      url.searchParams.set(k, v);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url.toString(), { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Sportmonks HTTP ${response.status}`);
      }
      return (await response.json()) as { data?: T };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(redactProviderSecrets(msg, [this.apiToken]));
    } finally {
      clearTimeout(timer);
    }
  }

  public normalizeFixture(raw: SportmonksFixture): NormalizedLiveMatch | null {
    if (!raw.id) return null;
    const extId = String(raw.id);
    const teamA = raw.localteam?.name?.trim() || 'Home XI';
    const teamB = raw.visitorteam?.name?.trim() || 'Away XI';

    const teamNameById = new Map<number, string>();
    if (raw.localteam_id) teamNameById.set(raw.localteam_id, teamA);
    if (raw.visitorteam_id) teamNameById.set(raw.visitorteam_id, teamB);

    const statusLower = (raw.status || '').toLowerCase();
    const runs = Array.isArray(raw.runs) ? [...raw.runs].sort((a, b) => (a.inning ?? 1) - (b.inning ?? 1)) : [];
    const lifecycle = classifyCricketLifecycle({
      state: statusLower === 'aban.' ? 'Abandoned' : statusLower === 'finished' ? 'Finished' : raw.status,
      statusText: raw.note || raw.status,
      completeFlag: statusLower === 'finished' || statusLower === 'aban.' || statusLower === 'cancelled',
      hasScores: runs.length > 0,
    });
    const isEnded = isTerminalLifecycleStatus(lifecycle.matchStatus);
    const innings: NormalizedInningsSnapshot[] = runs.map((r, idx) => {
      const innNum = r.inning ?? idx + 1;
      const battingTeam = (r.team_id ? teamNameById.get(r.team_id) : undefined) || (idx % 2 === 0 ? teamA : teamB);
      const bowlingTeam = battingTeam === teamA ? teamB : teamA;
      const sbKey = `S${innNum}`;

      const batters: NormalizedBatterStat[] = (raw.batting ?? [])
        .filter((b) => !b.scoreboard || b.scoreboard === sbKey)
        .map((b) => ({
          name: b.batsman?.fullname?.trim() || 'Unknown Batter',
          team: battingTeam,
          runs: Number(b.score ?? 0),
          balls: Number(b.ball ?? 0),
          fours: Number(b.four_x ?? 0),
          sixes: Number(b.six_x ?? 0),
          isOut: Boolean(b.wicket_id),
          dismissalText: b.wicket_id ? 'out' : null,
          isStriker: Boolean(b.active),
        }));

      const bowlers: NormalizedBowlerStat[] = (raw.bowling ?? [])
        .filter((bw) => !bw.scoreboard || bw.scoreboard === sbKey)
        .map((bw) => ({
          name: bw.bowler?.fullname?.trim() || 'Unknown Bowler',
          team: bowlingTeam,
          legalBallsBowled: oversToLegalBalls(bw.overs),
          runsConceded: Number(bw.runs ?? 0),
          wickets: Number(bw.wickets ?? 0),
          wides: Number(bw.wide ?? 0),
          noBalls: Number(bw.noball_runs ? 1 : 0),
          isCurrent: Boolean(bw.active),
        }));

      const target = innNum === 2 && runs[0]?.score !== undefined ? Number(runs[0].score) + 1 : null;
      return {
        inningsNumber: innNum,
        battingTeam,
        bowlingTeam,
        totalRuns: Number(r.score ?? 0),
        totalWickets: Number(r.wickets ?? 0),
        legalBalls: oversToLegalBalls(r.overs),
        target,
        status: !isEnded && idx === runs.length - 1 ? 'LIVE' : 'COMPLETED',
        batters,
        bowlers,
      };
    });

    const balls: NormalizedBallEvent[] | undefined = Array.isArray(raw.balls)
      ? raw.balls.map((b, idx) => {
          const innNum = Number((b.scoreboard || 'S1').replace(/^\D+/g, '')) || 1;
          const ballFloat = Number(b.ball ?? 0);
          const over = Math.floor(ballFloat);
          const ballInOver = Math.min(6, Math.max(1, Math.round((ballFloat - over) * 10) || 1));
          const isNoball = Boolean(b.score?.noball || b.score?.noball_runs);
          const isWide = Boolean(b.score?.name?.toLowerCase().includes('wide'));
          const isLegal = b.score?.ball ?? (!isNoball && !isWide);

          return {
            externalBallKey: `sm:${extId}:${b.id ?? idx}`,
            innings: innNum,
            over,
            ball: ballInOver,
            batter: b.batsman?.fullname?.trim() || 'Batter',
            bowler: b.bowler?.fullname?.trim() || 'Bowler',
            runs: Number(b.score?.runs ?? 0),
            extras: isWide || isNoball ? 1 : Number((b.score?.bye ?? 0) + (b.score?.leg_bye ?? 0)),
            extraType: isWide ? 'WIDE' : isNoball ? 'NO_BALL' : 'NONE',
            isWicket: Boolean(b.score?.is_wicket),
            wicketType: b.score?.is_wicket ? 'CAUGHT' : 'NONE',
            isLegal,
          };
        })
      : undefined;

    return {
      externalMatchId: extId,
      provider: this.name,
      name: `${teamA} vs ${teamB}`,
      teamA,
      teamB,
      matchType: (raw.type || 'T20').toUpperCase(),
      seriesName: raw.league?.name?.trim() || null,
      venue: raw.venue?.name?.trim() || null,
      statusText: raw.note?.trim() || raw.status?.trim() || (isEnded ? 'Completed' : 'Live'),
      matchStatus: lifecycle.matchStatus,
      rawProviderState: raw.status?.trim() || null,
      completedAt: isEnded ? new Date().toISOString() : null,
      isActivelyPlaying: lifecycle.isActivelyPlaying,
      isBreakOrDelayed: lifecycle.isBreakOrDelayed,
      innings,
      balls,
    };
  }

  public async fetchCurrentMatches() {
    const res = await this.requestJson<SportmonksFixture[]>('/livescores', {
      include: 'localteam,visitorteam,runs,league,venue',
    });
    const rows = Array.isArray(res.data) ? res.data : [];
    const matches = rows
      .map((f) => this.normalizeFixture(f))
      .filter((m): m is NormalizedLiveMatch => m !== null);
    return { matches, hitsConsumed: 1 };
  }

  public async fetchMatchDetail(externalMatchId: string) {
    const res = await this.requestJson<SportmonksFixture>(`/fixtures/${encodeURIComponent(externalMatchId)}`, {
      include: 'localteam,visitorteam,runs,league,venue,batting.batsman,bowling.bowler,balls.batsman,balls.bowler,balls.score',
    });
    return {
      match: res.data ? this.normalizeFixture(res.data) : null,
      hitsConsumed: 1,
    };
  }
}
