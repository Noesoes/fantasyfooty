// Who you actually play in the fantasy playoffs. From the playoff start week on,
// Sleeper's weekly matchups keep pairing teams on the regular-season schedule;
// the real games live in the playoff brackets. This reads the brackets to say,
// for one team and week: a playoff game (and against whom), a consolation game,
// a bye, or out of it.

import type { BracketMatch } from "./sleeper";

export type WeekStatus =
  | { kind: "regular" }
  | {
      kind: "playoff" | "consolation";
      round: number;
      /** "Championship", "Semifinal", "3rd-place game", "Consolation"... */
      label: string;
      /** null while the opponent isn't decided yet (the previous round isn't over). */
      opponentId: number | null;
    }
  | { kind: "bye"; round: number; label: string }
  | { kind: "out"; label: string };

/** Which playoff round a week is, from the league's settings (null before the playoffs). */
export function playoffRound(settings: Record<string, unknown>, week: number, rounds: number): number | null {
  const start = typeof settings.playoff_week_start === "number" ? settings.playoff_week_start : null;
  if (!start || week < start) return null;
  const type = Number(settings.playoff_round_type ?? 0);
  const n = week - start;
  // 0: one week per round. 1: two-week championship. 2: every round is two weeks.
  const round = type === 2 ? Math.floor(n / 2) + 1 : n + 1;
  return Math.min(round, rounds);
}

const has = (m: BracketMatch, id: number) => m.t1 === id || m.t2 === id;

function label(m: BracketMatch, rounds: number): string {
  if (m.p === 1) return "Championship";
  if (m.p === 3) return "3rd-place game";
  if (m.p === 5) return "5th-place game";
  if (m.p) return `${m.p}th-place game`;
  if (m.r === rounds - 1) return "Semifinal";
  if (m.r === rounds - 2) return "Quarterfinal";
  return `Playoffs, round ${m.r}`;
}

export function weekStatus(
  settings: Record<string, unknown>,
  week: number,
  rosterId: number,
  winners: BracketMatch[],
  losers: BracketMatch[],
): WeekStatus {
  if (!winners.length) return { kind: "regular" };
  const rounds = Math.max(...winners.map((m) => m.r));
  const round = playoffRound(settings, week, rounds);
  if (round === null) return { kind: "regular" };

  const game = winners.find((m) => m.r === round && has(m, rosterId));
  if (game) {
    const other = game.t1 === rosterId ? game.t2 : game.t1;
    return { kind: "playoff", round, label: label(game, rounds), opponentId: other ?? null };
  }
  // In the bracket for a later round with no game this round: a bye.
  const eliminated = winners.some((m) => m.l === rosterId && !m.p);
  if (!eliminated && winners.some((m) => m.r > round && has(m, rosterId)))
    return { kind: "bye", round, label: round === 1 ? "First-round bye" : "Bye" };

  const lgame = losers.find((m) => m.r === round && has(m, rosterId));
  if (lgame) {
    const other = lgame.t1 === rosterId ? lgame.t2 : lgame.t1;
    return { kind: "consolation", round, label: "Consolation bracket", opponentId: other ?? null };
  }
  if (losers.some((m) => m.r > round && has(m, rosterId))) return { kind: "bye", round, label: "Consolation bye" };
  return { kind: "out", label: eliminated ? "Eliminated" : "Season over" };
}
