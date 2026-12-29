// The % shown on each line: the player-specific estimate (his own games + tonight's opponent),
// corrected by how lines at that estimate actually did this season. Falls back to the group rate
// (lines with the same record) when he has too few games.
import { realRate, type Calibration } from "./calibration";
import type { StatCode } from "./config";
import { matchupFor, type DefenseTable } from "./defense";
import { displayRate, estimateLine, playerGames, type PlayerGameStat } from "./model";
import type { LineOption, Side } from "./picks";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

type Row = NbaLogRow | NflLogRow;

export interface LineRate {
  /** The % shown (0..1). */
  rate: number;
  /** The raw estimate, used to break ties when ranking. */
  raw: number;
  /** His projected stat tonight (null when it comes from the group rate). */
  expected: number | null;
  /** Games behind it (his games), or past lines (group rate). */
  n: number;
  /** Where it comes from, for the tooltip. */
  source: string;
}

/** Minimum of his games before his own estimate is used. */
export const MIN_PLAYER_GAMES = 5;

export interface RateLine {
  playerId: string;
  stat: StatCode;
  side: Side;
  position?: string;
}

/** Builds a rater for one page: indexes the logs once, then rates any line of any player. */
export function makeRater(sport: Sport, rows: Row[], defense: DefenseTable | null, cal: Calibration | null, before?: string) {
  const byPlayer = new Map<string, Row[]>();
  for (const r of rows) (byPlayer.get(r.player_id) ?? byPlayer.set(r.player_id, []).get(r.player_id)!).push(r);
  const cache = new Map<string, PlayerGameStat[]>();
  return (l: RateLine, opponent: string, o: LineOption): LineRate | null => {
    const k = `${l.playerId}|${l.stat}`;
    let games = cache.get(k);
    if (!games) cache.set(k, (games = playerGames(byPlayer.get(l.playerId) ?? [], l.playerId, l.stat, before)));
    if (games.length >= MIN_PLAYER_GAMES) {
      const m = defense ? matchupFor(defense, opponent, l.stat, l.side, l.position ?? "") : null;
      const e = estimateLine({ sport, games, line: o.line, side: l.side, oppVsLeague: m?.stat.vsLeague ?? null });
      if (e) {
        const proj = e.expected >= 20 ? Math.round(e.expected) : Math.round(e.expected * 10) / 10;
        return {
          rate: displayRate(cal?.model, e.rate),
          raw: e.rate,
          expected: e.expected,
          n: games.length,
          source: `his ${games.length} games${m ? ` and ${opponent}'s defense` : ""} (projects ${proj})`,
        };
      }
    }
    const g = realRate(cal, l.side, o);
    return g ? { rate: g.rate, raw: g.rate, expected: null, n: g.n, source: `lines like this (${g.group})` } : null;
  };
}

export type Rater = ReturnType<typeof makeRater>;
