// "Tonight's picks": finds the prop lines worth a look for a matchup, from game logs alone (NBA and NFL).
// Tuned on a real 17-leg Kalshi slip (Suns vs Rockets, Dec 6): finds 16 of its 17 legs.
//
// For each player and stat, both sides:
//   Yes = the line keeps hitting      e.g. Kevin Durant 1+ threes, 10/10
//   No  = the line keeps missing      e.g. Marcus Smart 3+ threes, 0/10
// 100% and 0% lines are kept. What gets dropped is the irrelevant:
//   - Yes lines far below what he does (5+ points for a 25-point scorer)
//   - lines on a stat he doesn't really do (No threes for a center who never shoots them;
//     NFL: passing lines for a backup QB, receiving lines for someone who isn't targeted)
//   - No lines far past anything he's reached (40+ points for a bench guard)
import { SPORT_STATS, STAT_FIELD, type Ladder, type StatCode } from "./config";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

/** Shared rules: how consistent a side must be. */
export const PICK_RULES = {
  /** Side must have come through in at least this share of the last 10 games… */
  minL10: 0.8,
  /** …and this share of the season… */
  minSeason: 0.75,
  /** …and not be slumping: at least this share of the last 5. */
  minL5: 0.6,
  /** Yes: the line must be at least this share of his season average. */
  yesMinShareOfAvg: 0.35,
  /** Rungs shown per row: the boldest few (highest Yes / lowest No), so 10-yard NFL ladders stay readable. */
  maxOptions: 3,
  /**
   * Kalshi-style range: only lines within this distance of the player's season average (below, above).
   * E.g. Siakam averaging 22.4 gets 15+ … 30+, the same range Kalshi offers him; "Yes 10+" or "No 40+"
   * would be near-certain and pay almost nothing. Covers every leg of the real Dec 6 combo.
   */
  lineRange: {
    PTS: [10, 10], REB: [4.5, 5], AST: [4.5, 5], "3PM": [2.5, 3.5],
    PASS_YDS: [60, 60], PASS_TD: [1.6, 1.6], REC: [3, 3], REC_YDS: [35, 35], RUSH_YDS: [35, 35],
  } as Record<string, [below: number, above: number]>,
} as const;

export interface PickOptions {
  /** Show every qualifying line, ignoring the Kalshi-style range around the player's average. */
  wide?: boolean;
}

/** Is this line within the usual range around his average? */
export function inRange(stat: StatCode, line: number, avg: number): boolean {
  const r = PICK_RULES.lineRange[stat];
  return !r || (line >= avg - r[0] && line <= avg + r[1]);
}

/** Who counts as playing a real role, per sport. */
export const ROLE_RULES = {
  NBA: {
    minGames: 6,
    /** Average minutes over his last 5 games. */
    minMinutesL5: 15,
    /** Last game within this many days of his team's last game (skips injured players). */
    maxDaysOut: 10,
    /** No side: he has to actually do the stat (season averages). */
    noProduces: { PTS: 6, REB: 2, AST: 1.5, "3PM_ATTEMPTS": 2 },
  },
  NFL: {
    minGames: 4,
    /** Must have played in his team's most recent game (NFL is weekly; missing it usually means injured). */
    playedTeamsLastGame: true,
    /** Passing lines: a starting QB, averaging this many pass attempts over his last 3 games. */
    qbMinAttemptsL3: 20,
    /** Receiving lines (catches, receiving yards): averaging this many targets over his last 5 games. */
    minTargetsL5: 3,
    /** Rushing lines: averaging this many carries over his last 5 games. */
    minCarriesL5: 5,
  },
} as const;

export type Side = "Yes" | "No";
export type Frac = [hits: number, games: number];

export interface LineOption {
  line: number;
  l10: Frac;
  l5: Frac;
  season: Frac;
  /** Games in a row (newest first) this side came through. */
  streak: number;
}

export interface PickRow {
  key: string;
  sport: Sport;
  playerId: string;
  player: string;
  team: string;
  position: string;
  stat: StatCode;
  side: Side;
  /** Qualifying lines, lowest first. */
  options: LineOption[];
  /** The line the row is ranked by: the boldest one (highest Yes, lowest No). */
  headline: LineOption;
  avg: number;
  /** "32 min" (NBA) or "78% snaps" (NFL), recent playing time. */
  role: string;
  games: number;
  score: number;
}

type Row = NbaLogRow | NflLogRow;
const pct = (f: Frac) => (f[1] ? f[0] / f[1] : 0);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

function avgOf(xs: (number | null | undefined)[]): number {
  const v = xs.filter((x): x is number => x !== null && x !== undefined && x !== ("" as unknown) && !Number.isNaN(Number(x))).map(Number);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
const recentAvg = (games: Row[], field: string, n: number) => avgOf(games.slice(0, n).map((g) => (g as unknown as Record<string, number | null>)[field]));

/** Per sport: is the player in the picture at all, which stats apply to him, and how his playing time reads. */
interface SportLogic {
  eligible(games: Row[], teamLastDate: string): boolean;
  /** Stat applies to him for this side (role check). */
  applies(stat: StatCode, side: Side, games: Row[], seasonAvg: number): boolean;
  /** NBA counts a blank stat as 0 (it is); NFL skips blanks (a stat that failed a cross-check). */
  blanksAreZero: boolean;
  role(games: Row[]): string;
}

const NBA_LOGIC: SportLogic = {
  eligible(games, teamLast) {
    const R = ROLE_RULES.NBA;
    if (games.length < R.minGames) return false;
    if (daysBetween(games[0].game_date, teamLast) > R.maxDaysOut) return false;
    return recentAvg(games, "minutes", 5) >= R.minMinutesL5;
  },
  applies(stat, side, games, avg) {
    if (side === "Yes") return true;
    const P = ROLE_RULES.NBA.noProduces;
    return stat === "3PM" ? avgOf(games.map((g) => (g as NbaLogRow).fg3a)) >= P["3PM_ATTEMPTS"] : avg >= P[stat as "PTS" | "REB" | "AST"];
  },
  blanksAreZero: true,
  role: (games) => `${Math.round(recentAvg(games, "minutes", 5))} min`,
};

const NFL_LOGIC: SportLogic = {
  eligible(games, teamLast) {
    const R = ROLE_RULES.NFL;
    if (games.length < R.minGames) return false;
    return !R.playedTeamsLastGame || games[0].game_date === teamLast;
  },
  applies(stat, _side, games) {
    const R = ROLE_RULES.NFL;
    const pos = (games[0] as NflLogRow).position;
    if (stat === "PASS_YDS" || stat === "PASS_TD") return pos === "QB" && recentAvg(games, "pass_att", 3) >= R.qbMinAttemptsL3;
    if (stat === "REC" || stat === "REC_YDS") return recentAvg(games, "targets", 5) >= R.minTargetsL5;
    if (stat === "RUSH_YDS") return recentAvg(games, "carries", 5) >= R.minCarriesL5;
    return false;
  },
  blanksAreZero: false,
  role: (games) => {
    const s = recentAvg(games, "off_snap_pct", 3);
    return s ? `${Math.round(s)}% snaps` : "";
  },
};

/**
 * Picks for the given teams (e.g. both sides of tonight's game).
 * `before`: only use games before this date (YYYY-MM-DD), to check a past matchup the way it looked that day.
 */
export function findPicks(sport: Sport, rows: Row[], ladders: Ladder[], teams: string[], before?: string, opts: PickOptions = {}): PickRow[] {
  const R = PICK_RULES;
  const logic = sport === "NFL" ? NFL_LOGIC : NBA_LOGIC;
  const played = rows.filter((r) => r.status === "PLAYED" && (!before || r.game_date < before));
  const teamLast = new Map<string, string>();
  for (const r of played) if ((teamLast.get(r.team) ?? "") < r.game_date) teamLast.set(r.team, r.game_date);

  const byPlayer = new Map<string, Row[]>();
  for (const r of played) (byPlayer.get(r.player_id) ?? byPlayer.set(r.player_id, []).get(r.player_id)!).push(r);

  const out: PickRow[] = [];
  for (const [playerId, all] of byPlayer) {
    const games = all.sort((a, b) => b.game_date.localeCompare(a.game_date));
    const latest = games[0];
    if (!teams.includes(latest.team)) continue;
    if (!logic.eligible(games, teamLast.get(latest.team)!)) continue;
    const role = logic.role(games);

    for (const stat of SPORT_STATS[sport]) {
      const ladder = ladders.find((l) => l.stat === stat);
      if (!ladder?.lines.length) continue;
      const field = STAT_FIELD[stat];
      const raw = games.map((g) => (g as unknown as Record<string, number | null>)[field]);
      const vals = logic.blanksAreZero
        ? raw.map((v) => Number(v ?? 0))
        : raw.filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(Number(v))).map(Number);
      if (vals.length < (sport === "NFL" ? ROLE_RULES.NFL.minGames : ROLE_RULES.NBA.minGames)) continue;
      const avg = avgOf(vals);
      const lines = [...ladder.lines].sort((a, b) => a - b);

      for (const side of ["Yes", "No"] as Side[]) {
        if (!logic.applies(stat, side, games, avg)) continue;
        const comes = (v: number, line: number) => (side === "Yes" ? v >= line : v < line);
        const frac = (vs: number[], line: number): Frac => [vs.filter((v) => comes(v, line)).length, vs.length];
        let candidates: number[];
        if (side === "Yes") candidates = lines.filter((l) => l >= R.yesMinShareOfAvg * avg);
        else {
          const top = Math.max(...vals);
          const firstNever = lines.find((l) => l > top) ?? lines[lines.length - 1];
          candidates = lines.filter((l) => l <= firstNever);
        }
        if (!opts.wide) candidates = candidates.filter((l) => inRange(stat, l, avg));
        const options: LineOption[] = [];
        for (const line of candidates) {
          const miss = vals.findIndex((v) => !comes(v, line));
          const o: LineOption = {
            line,
            l10: frac(vals.slice(0, 10), line),
            l5: frac(vals.slice(0, 5), line),
            season: frac(vals, line),
            streak: miss === -1 ? vals.length : miss,
          };
          if (pct(o.l10) >= R.minL10 && pct(o.season) >= R.minSeason && pct(o.l5) >= R.minL5) options.push(o);
        }
        if (!options.length) continue;
        const kept = side === "Yes" ? options.slice(-R.maxOptions) : options.slice(0, R.maxOptions);
        options.splice(0, options.length, ...kept);
        const headline = side === "Yes" ? options[options.length - 1] : options[0];
        out.push({
          key: `${playerId}|${stat}|${side}`,
          sport,
          playerId,
          player: latest.player,
          team: latest.team,
          position: "position" in latest ? latest.position : "",
          stat,
          side,
          options,
          headline,
          avg: Math.round(avg * 10) / 10,
          role,
          games: games.length,
          // Rank by the boldest qualifying line: weakest of its L10/season rate first, then streak, then sample size.
          score: Math.min(pct(headline.l10), pct(headline.season)) * 1000 + Math.min(headline.streak, 30) * 10 + Math.min(games.length, 82) / 100,
        });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score || a.player.localeCompare(b.player));
}

export interface PlayerPicks {
  playerId: string;
  player: string;
  team: string;
  position: string;
  role: string;
  /** Every recommended line for this player, by stat (in the sport's usual order), Yes before No. */
  rows: PickRow[];
  /** Best row score: players are listed best first. */
  score: number;
}

/** One card per player: all his recommended lines (every stat, both sides) together. */
export function groupByPlayer(rows: PickRow[]): PlayerPicks[] {
  const by = new Map<string, PlayerPicks>();
  for (const r of rows) {
    const g = by.get(r.playerId) ?? { playerId: r.playerId, player: r.player, team: r.team, position: r.position, role: r.role, rows: [], score: -Infinity };
    g.rows.push(r);
    g.score = Math.max(g.score, r.score);
    by.set(r.playerId, g);
  }
  for (const g of by.values()) {
    const order = SPORT_STATS[g.rows[0].sport];
    g.rows.sort((a, b) => order.indexOf(a.stat) - order.indexOf(b.stat) || (a.side === b.side ? 0 : a.side === "Yes" ? -1 : 1));
  }
  return [...by.values()].sort((a, b) => b.score - a.score || a.player.localeCompare(b.player));
}
