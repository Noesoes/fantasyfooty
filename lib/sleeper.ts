// Thin client for Sleeper's public API. No auth or API key is needed, and
// every endpoint used here sends `Access-Control-Allow-Origin: *`, so the same
// code runs in the browser and in Node (the weekly GitHub Actions report).
//
// The /v1 endpoints are documented at https://docs.sleeper.com. The
// /projections and /stats endpoints are the undocumented ones the Sleeper app
// itself uses; they have been stable for years but could change.

import { safeUrl } from "./url";

const BASE = "https://api.sleeper.app";

export const OFFENSE_POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"] as const;
export type Position = (typeof OFFENSE_POSITIONS)[number];

export interface NflState {
  week: number;
  display_week: number;
  season: string;
  league_season?: string;
  season_type: "pre" | "regular" | "post" | "off" | string;
  season_start_date: string | null;
}

export interface SleeperUser {
  user_id: string;
  username: string;
  display_name: string;
  avatar: string | null;
}

export interface League {
  league_id: string;
  name: string;
  avatar?: string | null;
  season: string;
  status: string;
  total_rosters: number;
  roster_positions: string[];
  scoring_settings: Record<string, number>;
  settings: Record<string, unknown>;
}

export interface Roster {
  roster_id: number;
  owner_id: string | null;
  co_owners?: string[] | null;
  players: string[] | null;
  starters: string[] | null;
  reserve: string[] | null;
  taxi: string[] | null;
  settings?: { waiver_position?: number; waiver_budget_used?: number; wins?: number; losses?: number };
}

export interface PlayerInfo {
  player_id: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  position: string | null;
  fantasy_positions: string[] | null;
  team: string | null;
  injury_status: string | null;
  injury_body_part?: string | null;
  status?: string | null;
  rotowire_id?: number | null;
}

export interface StatRow {
  player_id: string;
  team: string | null;
  opponent?: string | null;
  week?: number | null;
  stats: Record<string, number>;
  player?: Partial<PlayerInfo> & {
    position?: string | null;
    fantasy_positions?: string[] | null;
  };
}

export interface TrendingPlayer {
  player_id: string;
  count: number;
}

export class SleeperError extends Error {}

/**
 * `fresh` skips Sleeper's CDN cache (which can be ~10 minutes stale) by
 * adding a throwaway query param. Used for rosters, so a player someone just
 * picked up never shows as available.
 */
async function get<T>(path: string, fresh = false): Promise<T> {
  const url = fresh ? `${BASE}${path}${path.includes("?") ? "&" : "?"}_=${Date.now()}` : `${BASE}${path}`;
  const res = await fetch(url, fresh ? { cache: "no-store" } : undefined);
  if (!res.ok) {
    throw new SleeperError(`Sleeper API ${res.status} for ${path}`);
  }
  // Sleeper returns a literal `null` body for unknown users/leagues.
  return (await res.json()) as T;
}

function positionQuery(positions: readonly string[]): string {
  return positions.map((p) => `position[]=${p}`).join("&");
}

export const getNflState = () => get<NflState>("/v1/state/nfl");

export const getUser = (usernameOrId: string) =>
  get<SleeperUser | null>(`/v1/user/${encodeURIComponent(usernameOrId.trim())}`);

export const getUserLeagues = (userId: string, season: string) =>
  get<League[] | null>(`/v1/user/${userId}/leagues/nfl/${season}`).then((l) => l ?? []);

export const getLeague = (leagueId: string) => get<League | null>(`/v1/league/${leagueId}`);

export const getRosters = (leagueId: string) => get<Roster[]>(`/v1/league/${leagueId}/rosters`, true);

export const getLeagueUsers = (leagueId: string) => get<SleeperUser[]>(`/v1/league/${leagueId}/users`);

export interface MatchupRow {
  roster_id: number;
  matchup_id: number | null;
  starters: string[] | null;
  points: number;
  /** Everyone on the roster that week, and each player's actual points. */
  players?: string[] | null;
  players_points?: Record<string, number> | null;
}

export interface Transaction {
  type: "waiver" | "free_agent" | "trade" | "commissioner";
  status: string;
  roster_ids: number[];
  adds: Record<string, number> | null;
  drops: Record<string, number> | null;
  created: number;
  /** When it was processed (the waiver run time for claims). */
  status_updated?: number;
  settings?: { waiver_bid?: number } | null;
  /** e.g. { notes: "This player was claimed by another owner." } */
  metadata?: { notes?: string } | null;
}

/** Completed and failed adds, drops and trades for one week ("round"). */
export const getTransactions = (leagueId: string, week: number) =>
  get<Transaction[] | null>(`/v1/league/${leagueId}/transactions/${week}`, true).then((t) => t ?? []);

/** One game in a playoff bracket (Sleeper's winners_bracket / losers_bracket). */
export interface BracketMatch {
  /** Round, 1 = first playoff round. */
  r: number;
  m: number;
  t1: number | null;
  t2: number | null;
  /** Roster ids of the winner and loser once it's played. */
  w: number | null;
  l: number | null;
  /** Placement game: 1 = championship, 3 = third place, 5 = fifth place. */
  p?: number | null;
  t1_from?: { w?: number; l?: number } | null;
  t2_from?: { w?: number; l?: number } | null;
}

export const getBracket = (leagueId: string, which: "winners" | "losers") =>
  get<BracketMatch[] | null>(`/v1/league/${leagueId}/${which}_bracket`, true).then((b) => b ?? []);

export const getMatchups = (leagueId: string, week: number) =>
  get<MatchupRow[] | null>(`/v1/league/${leagueId}/matchups/${week}`, true).then((m) => m ?? []);

export interface ScheduledGame {
  week: number;
  game_id: string;
  date: string;
  home: string;
  away: string;
  /** "pre_game", "in_game", "complete", "canceled"... */
  status: string;
}

export const getSchedule = (season: string) => get<ScheduledGame[]>(`/schedule/nfl/regular/${season}`, true);

/** One player's projection for every week of the season (null on byes / when unprojected). */
export const getPlayerWeeklyProjections = (season: string, playerId: string) =>
  get<Record<string, StatRow | null> | null>(
    `/projections/nfl/player/${playerId}?season_type=regular&season=${season}&grouping=week`,
  ).then((d) => d ?? {});

export interface NewsItem {
  player_id: string;
  published: number;
  source: string;
  metadata: { title?: string; description?: string; url?: string };
}

/** Latest news blurbs for one player (Rotowire, RotoBaller, …), newest first. */
export const getPlayerNews = (playerId: string, limit = 15) =>
  get<NewsItem[] | null>(`/players/nfl/${playerId}/news?limit=${limit}`).then((n) =>
    // Drop links that aren't plain https before anything renders them.
    (n ?? []).map((x) => ({ ...x, metadata: { ...x.metadata, url: safeUrl(x.metadata?.url) ?? undefined } })),
  );

export const getTrendingAdds = (lookbackHours = 72, limit = 200) =>
  get<TrendingPlayer[]>(`/v1/players/nfl/trending/add?lookback_hours=${lookbackHours}&limit=${limit}`);

/** Weekly projections; each row also carries the player's bio, injury status and opponent. */
export const getWeekProjections = (season: string, week: number) =>
  get<StatRow[]>(`/projections/nfl/${season}/${week}?season_type=regular&${positionQuery(OFFENSE_POSITIONS)}`);

/** Stat lines for a week; during games they update live (pass `fresh` to skip caches). */
export const getWeekStats = (season: string, week: number, fresh = false) =>
  get<StatRow[]>(`/stats/nfl/${season}/${week}?season_type=regular&${positionQuery(OFFENSE_POSITIONS)}`, fresh);

export const getSeasonStats = (season: string) =>
  get<StatRow[]>(`/stats/nfl/${season}?season_type=regular&${positionQuery(OFFENSE_POSITIONS)}`);

/** The full player database (~5 MB). Only fetched when a rostered player is missing from projections. */
export const getAllPlayers = () => get<Record<string, PlayerInfo>>("/v1/players/nfl");

/**
 * The week whose lineup decisions matter right now. Sleeper's own `week`
 * doesn't advance until midweek, so on the Tuesday after Monday Night Football
 * it still points at the week that just finished. Weeks are treated as
 * running Tuesday through Monday, counted from the season start date.
 */
export function upcomingWeek(state: NflState, now = new Date()): number {
  if (state.season_type !== "regular" || !state.season_start_date) {
    return Math.max(1, state.week || 1);
  }
  const start = new Date(`${state.season_start_date}T00:00:00Z`);
  // Back up to the Tuesday on or before the season start.
  const daysSinceTuesday = (start.getUTCDay() - 2 + 7) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceTuesday);
  const days = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
  const byCalendar = Math.floor(days / 7) + 1;
  return Math.min(18, Math.max(1, state.week, byCalendar));
}

export const playerPhotoUrl = (id: string) => `https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg`;
export const teamLogoUrl = (team: string) => `https://sleepercdn.com/images/team_logos/nfl/${team.toLowerCase()}.png`;
export const avatarUrl = (avatar: string) => `https://sleepercdn.com/avatars/thumbs/${avatar}`;
