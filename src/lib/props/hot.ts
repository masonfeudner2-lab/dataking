// "Hot Picks": every qualifying line from all of tonight's games (NBA) or this week's (NFL) in one list.
// Ranked by the player-specific % (his own games + tonight's opponent, checked against past results),
// ties broken by the raw estimate, then streak, then how close the line sits to his average.
import type { Calibration } from "./calibration";
import type { Ladder } from "./config";
import type { DefenseTable } from "./defense";
import { findPicks, type LineOption, type PickOptions, type PickRow } from "./picks";
import { makeRater, type LineRate } from "./rates";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

export interface HotGame {
  away: string;
  home: string;
  /** ISO tip-off / kickoff, when known */
  time: string;
}

export interface HotOption extends LineOption {
  real: LineRate | null;
}

export interface HotEntry extends Omit<PickRow, "options" | "headline"> {
  opponent: string;
  game: HotGame;
  options: HotOption[];
  /** The line this entry is ranked by: highest % (ties: raw estimate, streak, then the bolder line). */
  best: HotOption;
}

type Row = NbaLogRow | NflLogRow;

const rateOf = (o: HotOption) => o.real?.rate ?? -1;
const rawOf = (o: HotOption) => o.real?.raw ?? -1;

export function buildHotList(
  sport: Sport,
  rows: Row[],
  ladders: Ladder[],
  games: HotGame[],
  cal: Calibration | null,
  before?: string,
  opts: PickOptions = {},
  defense: DefenseTable | null = null,
): HotEntry[] {
  const rate = makeRater(sport, rows, defense, cal, before);
  const out: HotEntry[] = [];
  for (const game of games) {
    for (const r of findPicks(sport, rows, ladders, [game.away, game.home], before, opts)) {
      const opponent = r.team === game.away ? game.home : game.away;
      const options: HotOption[] = r.options.map((o) => ({ ...o, real: rate(r, opponent, o) }));
      const best = bestOption(r.side, r.avg, options);
      const { options: _o, headline: _h, ...rest } = r;
      out.push({ ...rest, opponent, game, options, best });
    }
  }
  return out.sort(compareHot);
}

export function bestOption(side: "Yes" | "No", avg: number, options: HotOption[]): HotOption {
  return [...options].sort(
    (a, b) =>
      rateOf(b) - rateOf(a) || rawOf(b) - rawOf(a) || Math.min(b.streak, STREAK_CAP) - Math.min(a.streak, STREAK_CAP) || boldness({ side, avg }, b) - boldness({ side, avg }, a),
  )[0];
}

/**
 * How bold a line is next to what the player does: Yes lines closer to (or above) his average, and No
 * lines closer to (or below) it, are the more meaningful bets. Used to break remaining ties.
 */
export function boldness(e: Pick<HotEntry, "side" | "avg">, o: Pick<HotOption, "line">): number {
  if (!e.avg) return 0;
  return e.side === "Yes" ? o.line / e.avg : e.avg / o.line;
}

/** Streaks of 10+ rank as equal (27 vs 26 straight over a whole season says nothing). */
export const STREAK_CAP = 10;

/** Shown %, then the raw estimate, then streak (10+ all equal), then boldness, then the picks score. */
export function compareHot(a: HotEntry, b: HotEntry): number {
  return (
    rateOf(b.best) - rateOf(a.best) ||
    rawOf(b.best) - rawOf(a.best) ||
    Math.min(b.best.streak, STREAK_CAP) - Math.min(a.best.streak, STREAK_CAP) ||
    boldness(b, b.best) - boldness(a, a.best) ||
    b.score - a.score ||
    a.player.localeCompare(b.player)
  );
}

/** One line per player: his best (the list must already be sorted best first). */
export function bestPerPlayer(list: HotEntry[]): HotEntry[] {
  const seen = new Set<string>();
  const out: HotEntry[] = [];
  for (const e of list) {
    if (seen.has(e.playerId)) continue;
    seen.add(e.playerId);
    out.push({ ...e, options: [e.best] });
  }
  return out;
}

/** Default bar for "best line per player": his boldest line that still has at least this %. */
export const BOLD_BAR = 0.85;

/**
 * One line per player: his boldest line (closest to what he averages) whose % is at least `bar`.
 * Players are listed boldest first (ties: higher %). Players without a line at the bar are left out.
 */
export function boldestPerPlayer(list: HotEntry[], bar = BOLD_BAR): HotEntry[] {
  const best = new Map<string, { e: HotEntry; o: HotOption; bold: number }>();
  for (const e of list) {
    for (const o of e.options) {
      if (rateOf(o) < bar) continue;
      const bold = boldness(e, o);
      const cur = best.get(e.playerId);
      if (!cur || bold > cur.bold || (bold === cur.bold && (rateOf(o) > rateOf(cur.o) || (rateOf(o) === rateOf(cur.o) && rawOf(o) > rawOf(cur.o))))) {
        best.set(e.playerId, { e, o, bold });
      }
    }
  }
  return [...best.values()]
    .sort((a, b) => b.bold - a.bold || rateOf(b.o) - rateOf(a.o) || rawOf(b.o) - rawOf(a.o) || a.e.player.localeCompare(b.e.player))
    .map(({ e, o }) => ({ ...e, options: [o], best: o }));
}
