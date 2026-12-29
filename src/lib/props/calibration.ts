// "Real" hit rates: how lines with a given record actually did in their NEXT game this season.
// Built by replaying every past game day with only the stats available that morning (picks are
// rebuilt as the page would have shown them), then checking each shown line against that night.
// The nightly update saves the result (data/live/calibration_<sport>.json); the picks page shows,
// on each line, the real next-game rate for lines with the same sport, side and record.
import { STAT_FIELD, type Ladder } from "./config";
import { computeDefense, matchupFor, type MatchupTone } from "./defense";
import { findPicks, type LineOption, type PickRow, type Side } from "./picks";
import { bandOf, estimateLine, MODEL_BANDS, playerGames, smoothBands, type ModelCalibration } from "./model";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

type Row = NbaLogRow | NflLogRow;

export interface ReplayLine {
  day: string;
  pick: PickRow;
  option: LineOption;
  hit: boolean;
  tone?: MatchupTone;
  /** How far the opponent is from league average in that stat (%), when tones are requested. */
  vsLeague?: number;
}

/** Start the replay this many days into the season, so players and defenses have a record. */
export const WARMUP_DAYS = 21;

export function replayStart(rows: Row[]): string {
  const first = rows.reduce((m, r) => (r.status === "PLAYED" && (!m || r.game_date < m) ? r.game_date : m), "");
  if (!first) return "";
  const d = new Date(first + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + WARMUP_DAYS);
  return d.toISOString().slice(0, 10);
}

/**
 * Replay every game day from `firstDay` on. For each line the picks page would have shown that
 * morning, call `visit` with whether it hit. Players who didn't play are skipped (void bets);
 * a stat that failed a cross-check is skipped too.
 */
export function replayPicks(
  sport: Sport,
  rows: Row[],
  ladders: Ladder[],
  firstDay: string,
  visit: (x: ReplayLine) => void,
  opts: { withMatchups?: boolean; lastDay?: string } = {},
): { days: number } {
  const played = rows.filter((r) => r.status === "PLAYED");
  const gamesByDay = new Map<string, Map<string, [string, string]>>(); // day -> game -> [away, home]
  const result = new Map<string, Row>();
  for (const r of played) {
    result.set(`${r.player_id}|${r.game_id}`, r);
    if (r.game_date < firstDay || (opts.lastDay && r.game_date > opts.lastDay)) continue;
    const day = gamesByDay.get(r.game_date) ?? gamesByDay.set(r.game_date, new Map()).get(r.game_date)!;
    if (!day.has(r.game_id) || r.home_away === "H") day.set(r.game_id, r.home_away === "H" ? [r.opponent, r.team] : [r.team, r.opponent]);
  }
  let days = 0;
  for (const day of [...gamesByDay.keys()].sort()) {
    days++;
    const defense = opts.withMatchups ? computeDefense(sport, rows, day) : null;
    for (const [gameId, [away, home]] of gamesByDay.get(day)!) {
      for (const pick of findPicks(sport, rows, ladders, [away, home], day)) {
        const actual = result.get(`${pick.playerId}|${gameId}`);
        if (!actual) continue;
        const raw = (actual as unknown as Record<string, number | null>)[STAT_FIELD[pick.stat]];
        if (raw === null || raw === undefined) continue;
        const v = Number(raw);
        const m = defense ? matchupFor(defense, pick.team === away ? home : away, pick.stat, pick.side, pick.position) : null;
        for (const option of pick.options) {
          visit({
            day,
            pick,
            option,
            hit: pick.side === "Yes" ? v >= option.line : v < option.line,
            ...(defense ? { tone: m?.tone ?? "neutral", vsLeague: m?.stat.vsLeague } : {}),
          });
        }
      }
    }
  }
  return { days };
}

// ---------- The table the page uses ----------

const rate = (f: [number, number]) => (f[1] ? f[0] / f[1] : 0);

/** Last-10 record group: "10/10" (perfect, incl. 7/7 etc.), "9/10", "8/10". */
export function l10Group(o: LineOption): "10/10" | "9/10" | "8/10" {
  const r = rate(o.l10);
  return r >= 1 ? "10/10" : r >= 0.9 ? "9/10" : "8/10";
}

/** Season record group. */
export function seasonGroup(o: LineOption): "95%+" | "85–94%" | "under 85%" {
  const r = rate(o.season);
  return r >= 0.95 ? "95%+" : r >= 0.85 ? "85–94%" : "under 85%";
}

export interface Tally {
  n: number;
  hit: number;
}

export interface Calibration {
  sport: Sport;
  updatedUtc: string;
  firstDay: string;
  days: number;
  lines: number;
  /** Keys: "Yes", "Yes|10/10", "Yes|10/10|95%+" … (coarse to fine). */
  cells: Record<string, Tally>;
  /** How the player-specific estimate did, by band (what the page shows as ≈%). */
  model?: ModelCalibration;
}

/** A group needs at least this many replayed lines before its rate is shown; smaller ones fall back to a broader group. */
export const MIN_SAMPLE = 150;

export function buildCalibration(sport: Sport, rows: Row[], ladders: Ladder[], now = new Date()): Calibration {
  const firstDay = replayStart(rows);
  const cells: Record<string, Tally> = {};
  const n = MODEL_BANDS.slice(1).map(() => 0), hit = MODEL_BANDS.slice(1).map(() => 0);
  let lines = 0;
  const bump = (k: string, h: boolean) => {
    const t = (cells[k] ??= { n: 0, hit: 0 });
    t.n++;
    if (h) t.hit++;
  };
  const byPlayer = new Map<string, Row[]>();
  for (const r of rows) (byPlayer.get(r.player_id) ?? byPlayer.set(r.player_id, []).get(r.player_id)!).push(r);
  const { days } = firstDay
    ? replayPicks(
        sport,
        rows,
        ladders,
        firstDay,
        ({ day, pick, option, hit: h, vsLeague }) => {
          lines++;
          const a = pick.side, b = l10Group(option), c = seasonGroup(option);
          bump(a, h);
          bump(`${a}|${b}`, h);
          bump(`${a}|${b}|${c}`, h);
          const games = playerGames(byPlayer.get(pick.playerId) ?? [], pick.playerId, pick.stat, day);
          const e = estimateLine({ sport, games, line: option.line, side: pick.side, oppVsLeague: vsLeague ?? null });
          if (e) {
            const k = bandOf(e.rate);
            n[k]++;
            if (h) hit[k]++;
          }
        },
        { withMatchups: true },
      )
    : { days: 0 };
  return { sport, updatedUtc: now.toISOString(), firstDay, days, lines, cells, model: { n, hit, rate: smoothBands(n, hit) } };
}

export interface RealRate {
  /** 0..1 */
  rate: number;
  n: number;
  /** Which group it came from, e.g. "Yes · 10/10 · 95%+ season". */
  group: string;
}

/** The real next-game rate for a line: the most specific group with enough history. */
export function realRate(cal: Calibration | null | undefined, side: Side, o: LineOption): RealRate | null {
  if (!cal) return null;
  const a = side, b = l10Group(o), c = seasonGroup(o);
  for (const [key, label] of [
    [`${a}|${b}|${c}`, `${a} · last 10 ${b} · season ${c}`],
    [`${a}|${b}`, `${a} · last 10 ${b}`],
  ] as const) {
    const t = cal.cells[key];
    if (t && t.n >= MIN_SAMPLE) return { rate: t.hit / t.n, n: t.n, group: label };
  }
  return null;
}

/** All legs hit: per-leg rates multiplied. */
export const comboChance = (rates: number[]) => rates.reduce((a, r) => a * r, 1);
