// Combo builder: legs you pick from Hot Picks / Tonight's picks, the real odds that they ALL hit,
// and tracked combos that grade themselves from the box scores after the games.
import { STAT_FIELD, type StatCode } from "./config";
import type { Side } from "./picks";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

export interface ComboLeg {
  /** sport|playerId|stat|side|line|after */
  id: string;
  sport: Sport;
  playerId: string;
  player: string;
  team: string;
  opponent: string;
  stat: StatCode;
  side: Side;
  line: number;
  /** Real next-game hit rate when added (0..1), if known. */
  real: number | null;
  /** The game counts from this date on (YYYY-MM-DD, ET): the player's first game on or after it. */
  after: string;
  addedUtc: string;
}

export interface TrackedCombo {
  id: string;
  createdUtc: string;
  legs: ComboLeg[];
}

/** Everything the builder keeps: the combo in progress and tracked combos. */
export interface ComboDoc {
  current: ComboLeg[];
  tracked: TrackedCombo[];
  updatedUtc: string;
}

export const MAX_LEGS = 30;
export const MAX_TRACKED = 100;

export const legId = (l: Pick<ComboLeg, "sport" | "playerId" | "stat" | "side" | "line" | "after">) =>
  [l.sport, l.playerId, l.stat, l.side, l.line, l.after].join("|");

export const emptyDoc = (): ComboDoc => ({ current: [], tracked: [], updatedUtc: new Date(0).toISOString() });

/** Chance all legs hit: per-leg real rates multiplied. Legs without a rate are counted separately. */
export function comboOdds(legs: ComboLeg[]): { odds: number | null; unknown: number } {
  const known = legs.filter((l) => l.real !== null && l.real !== undefined);
  return { odds: known.length ? known.reduce((a, l) => a * (l.real as number), 1) : null, unknown: legs.length - known.length };
}

// ---------- validation (anything coming from a browser or storage) ----------
const STATS = new Set(Object.keys(STAT_FIELD));
const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export function cleanLeg(x: unknown): ComboLeg | null {
  if (!x || typeof x !== "object") return null;
  const l = x as Record<string, unknown>;
  const sport = l.sport === "NFL" ? "NFL" : l.sport === "NBA" ? "NBA" : null;
  const stat = str(l.stat, 12);
  const side = l.side === "Yes" || l.side === "No" ? l.side : null;
  const line = Number(l.line);
  const after = /^\d{4}-\d{2}-\d{2}$/.test(String(l.after)) ? String(l.after) : null;
  const playerId = str(l.playerId, 20);
  if (!sport || !STATS.has(stat) || !side || !Number.isFinite(line) || !after || !playerId) return null;
  const real = l.real === null || l.real === undefined || !Number.isFinite(Number(l.real)) ? null : Math.min(1, Math.max(0, Number(l.real)));
  const leg: ComboLeg = {
    id: "",
    sport,
    playerId,
    player: str(l.player, 60),
    team: str(l.team, 6).toUpperCase(),
    opponent: str(l.opponent, 6).toUpperCase(),
    stat: stat as StatCode,
    side,
    line,
    real,
    after,
    addedUtc: str(l.addedUtc, 30) || new Date().toISOString(),
  };
  leg.id = legId(leg);
  return leg;
}

export function cleanDoc(x: unknown): ComboDoc {
  const d = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const legs = (v: unknown) => {
    const seen = new Set<string>();
    return (Array.isArray(v) ? v : []).map(cleanLeg).filter((l): l is ComboLeg => !!l && !seen.has(l.id) && !!seen.add(l.id)).slice(0, MAX_LEGS);
  };
  const tracked = (Array.isArray(d.tracked) ? d.tracked : [])
    .map((t) => {
      const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      const ls = legs(o.legs);
      return ls.length ? { id: str(o.id, 40) || `c-${Date.now()}`, createdUtc: str(o.createdUtc, 30), legs: ls } : null;
    })
    .filter((t): t is TrackedCombo => !!t)
    .slice(0, MAX_TRACKED);
  return { current: legs(d.current), tracked, updatedUtc: str(d.updatedUtc, 30) || new Date().toISOString() };
}

// ---------- grading from box scores ----------
export type LegStatus = "pending" | "hit" | "miss" | "void";

export interface LegGrade {
  status: LegStatus;
  /** The player's stat in that game, when played. */
  value?: number;
  date?: string;
  note?: string;
}

/**
 * Grades a leg from the game logs: the player's first game on or after `after`.
 * Played → hit or miss. Didn't play (DNP / not in the box) → void, as prop markets usually do.
 * No game yet → pending. A stat that failed a cross-check → pending ("waiting on a verified stat").
 */
export function gradeLeg(rows: (NbaLogRow | NflLogRow)[], leg: ComboLeg): LegGrade {
  const mine = rows.filter((r) => r.player_id === leg.playerId && r.game_date >= leg.after).sort((a, b) => a.game_date.localeCompare(b.game_date));
  const g = mine.find((r) => r.status !== "PENDING");
  if (!g) return { status: "pending" };
  if (g.status !== "PLAYED") return { status: "void", date: g.game_date, note: "Didn't play" };
  const raw = (g as unknown as Record<string, number | null>)[STAT_FIELD[leg.stat]];
  if (raw === null || raw === undefined) return { status: "pending", date: g.game_date, note: "Waiting on a verified stat" };
  const v = Number(raw);
  const hit = leg.side === "Yes" ? v >= leg.line : v < leg.line;
  return { status: hit ? "hit" : "miss", value: v, date: g.game_date };
}

export function comboStatus(grades: LegGrade[]): "won" | "lost" | "pending" {
  if (grades.some((g) => g.status === "miss")) return "lost";
  if (grades.every((g) => g.status === "hit" || g.status === "void")) return "won";
  return "pending";
}
