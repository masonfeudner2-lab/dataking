// "Hot Picks": every qualifying line from all of tonight's games (NBA) or this week's (NFL) in one list,
// ranked by the real next-game hit rate, ties broken by streak. Not matchup-based; matchups are shown only.
import { realRate, type Calibration, type RealRate } from "./calibration";
import type { Ladder } from "./config";
import { findPicks, type LineOption, type PickOptions, type PickRow } from "./picks";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

export interface HotGame {
  away: string;
  home: string;
  /** ISO tip-off / kickoff, when known */
  time: string;
}

export interface HotOption extends LineOption {
  real: RealRate | null;
}

export interface HotEntry extends Omit<PickRow, "options" | "headline"> {
  opponent: string;
  game: HotGame;
  options: HotOption[];
  /** The line this entry is ranked by: highest real rate (ties: longest streak, then the bolder line). */
  best: HotOption;
}

type Row = NbaLogRow | NflLogRow;

const realOf = (o: HotOption) => o.real?.rate ?? -1;

export function buildHotList(
  sport: Sport,
  rows: Row[],
  ladders: Ladder[],
  games: HotGame[],
  cal: Calibration | null,
  before?: string,
  opts: PickOptions = {},
): HotEntry[] {
  const out: HotEntry[] = [];
  for (const game of games) {
    for (const r of findPicks(sport, rows, ladders, [game.away, game.home], before, opts)) {
      const options: HotOption[] = r.options.map((o) => ({ ...o, real: realRate(cal, r.side, o) }));
      const bold = (a: HotOption, b: HotOption) => (r.side === "Yes" ? b.line - a.line : a.line - b.line);
      const best = [...options].sort((a, b) => realOf(b) - realOf(a) || b.streak - a.streak || bold(a, b))[0];
      const { options: _o, headline: _h, ...rest } = r;
      out.push({ ...rest, opponent: r.team === game.away ? game.home : game.away, game, options, best });
    }
  }
  return out.sort(compareHot);
}

/**
 * How bold a line is next to what the player does: Yes lines closer to (or above) his average, and No
 * lines closer to (or below) it, are the more meaningful bets. Used to break ties between equally
 * reliable lines, e.g. a whole page of perfect-season lines.
 */
export function boldness(e: Pick<HotEntry, "side" | "avg">, o: Pick<HotOption, "line">): number {
  if (!e.avg) return 0;
  return e.side === "Yes" ? o.line / e.avg : e.avg / o.line;
}

/** Streaks of 10+ rank as equal (27 vs 26 straight over a whole season says nothing). */
export const STREAK_CAP = 10;

/** Real rate, then streak (10+ all equal), then boldness, then the picks score. */
export function compareHot(a: HotEntry, b: HotEntry): number {
  return (
    realOf(b.best) - realOf(a.best) ||
    Math.min(b.best.streak, STREAK_CAP) - Math.min(a.best.streak, STREAK_CAP) ||
    boldness(b, b.best) - boldness(a, a.best) ||
    b.score - a.score ||
    a.player.localeCompare(b.player)
  );
}
