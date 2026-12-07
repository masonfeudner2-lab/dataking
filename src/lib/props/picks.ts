// "Tonight's picks": finds the prop lines worth a look for a matchup, from game logs alone.
// Tuned on a real 17-leg Kalshi slip (Suns vs Rockets, Dec 6): finds 16 of its 17 legs.
//
// For each player and stat, both sides:
//   Yes = the line keeps hitting      e.g. Kevin Durant 1+ threes, 10/10
//   No  = the line keeps missing      e.g. Marcus Smart 3+ threes, 0/10
// 100% and 0% lines are kept. What gets dropped is the irrelevant:
//   - Yes lines far below what he does (5+ points for a 25-point scorer)
//   - No lines on a stat he doesn't really do (a center who never shoots threes)
//   - No lines far past anything he's reached (40+ points for a bench guard)
import { SPORT_STATS, STAT_FIELD, type Ladder, type StatCode } from "./config";
import type { NbaLogRow } from "./schema";

export const PICK_RULES = {
  /** Side must have come through in at least this share of the last 10 games… */
  minL10: 0.8,
  /** …and this share of the season… */
  minSeason: 0.75,
  /** …and not be slumping: at least this share of the last 5. */
  minL5: 0.6,
  /** Enough of a record to judge. */
  minGames: 6,
  /** Playing real minutes lately (average of last 5 games). */
  minMinutesL5: 15,
  /** Played recently: last game within this many days of his team's last game (skips injured players). */
  maxDaysOut: 10,
  /** Yes: the line must be at least this share of his season average. */
  yesMinShareOfAvg: 0.35,
  /** No: he has to actually do the stat (season averages). */
  noProduces: { PTS: 6, REB: 2, AST: 1.5, "3PM_ATTEMPTS": 2 },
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
  playerId: string;
  player: string;
  team: string;
  stat: StatCode;
  side: Side;
  /** Qualifying lines, lowest first. */
  options: LineOption[];
  /** The line the row is ranked by: the boldest one (highest Yes, lowest No). */
  headline: LineOption;
  avg: number;
  minutesL5: number;
  games: number;
  score: number;
}

const pct = (f: Frac) => (f[1] ? f[0] / f[1] : 0);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Picks for the given teams (e.g. both sides of tonight's game).
 * `before`: only use games before this date (YYYY-MM-DD), to check a past matchup the way it looked that day.
 */
export function findPicks(rows: NbaLogRow[], ladders: Ladder[], teams: string[], before?: string): PickRow[] {
  const R = PICK_RULES;
  const played = rows.filter((r) => r.status === "PLAYED" && (!before || r.game_date < before));
  const teamLast = new Map<string, string>();
  for (const r of played) if ((teamLast.get(r.team) ?? "") < r.game_date) teamLast.set(r.team, r.game_date);

  const byPlayer = new Map<string, NbaLogRow[]>();
  for (const r of played) (byPlayer.get(r.player_id) ?? byPlayer.set(r.player_id, []).get(r.player_id)!).push(r);

  const out: PickRow[] = [];
  for (const [playerId, all] of byPlayer) {
    const games = all.sort((a, b) => b.game_date.localeCompare(a.game_date));
    const latest = games[0];
    if (!teams.includes(latest.team) || games.length < R.minGames) continue;
    if (daysBetween(latest.game_date, teamLast.get(latest.team)!) > R.maxDaysOut) continue;
    const minutesL5 = avgOf(games.slice(0, 5).map((g) => g.minutes));
    if (minutesL5 < R.minMinutesL5) continue;

    for (const stat of SPORT_STATS.NBA) {
      const ladder = ladders.find((l) => l.stat === stat);
      if (!ladder?.lines.length) continue;
      const field = STAT_FIELD[stat] as keyof NbaLogRow;
      const vals = games.map((g) => Number(g[field] ?? 0));
      const avg = avgOf(vals);
      const lines = [...ladder.lines].sort((a, b) => a - b);

      for (const side of ["Yes", "No"] as Side[]) {
        const comes = (v: number, line: number) => (side === "Yes" ? v >= line : v < line);
        const frac = (vs: number[], line: number): Frac => [vs.filter((v) => comes(v, line)).length, vs.length];
        let candidates = lines;
        if (side === "Yes") candidates = lines.filter((l) => l >= R.yesMinShareOfAvg * avg);
        else {
          const produces =
            stat === "3PM" ? avgOf(games.map((g) => g.fg3a)) >= R.noProduces["3PM_ATTEMPTS"] : avg >= R.noProduces[stat as "PTS" | "REB" | "AST"];
          if (!produces) continue;
          const top = Math.max(...vals);
          const firstNever = lines.find((l) => l > top) ?? lines[lines.length - 1];
          candidates = lines.filter((l) => l <= firstNever);
        }
        const options: LineOption[] = [];
        for (const line of candidates) {
          const o: LineOption = {
            line,
            l10: frac(vals.slice(0, 10), line),
            l5: frac(vals.slice(0, 5), line),
            season: frac(vals, line),
            streak: vals.findIndex((v) => !comes(v, line)) === -1 ? vals.length : vals.findIndex((v) => !comes(v, line)),
          };
          if (pct(o.l10) >= R.minL10 && pct(o.season) >= R.minSeason && pct(o.l5) >= R.minL5) options.push(o);
        }
        if (!options.length) continue;
        const headline = side === "Yes" ? options[options.length - 1] : options[0];
        out.push({
          key: `${playerId}|${stat}|${side}`,
          playerId,
          player: latest.player,
          team: latest.team,
          stat,
          side,
          options,
          headline,
          avg: Math.round(avg * 10) / 10,
          minutesL5: Math.round(minutesL5),
          games: games.length,
          // Rank by the boldest qualifying line: weakest of its L10/season rate first, then streak, then sample size.
          score: Math.min(pct(headline.l10), pct(headline.season)) * 1000 + Math.min(headline.streak, 30) * 10 + Math.min(games.length, 82) / 100,
        });
      }
    }
  }
  return out.sort((a, b) => b.score - a.score || a.player.localeCompare(b.player));
}

function avgOf(xs: (number | null | undefined)[]): number {
  const v = xs.filter((x): x is number => x !== null && x !== undefined && !Number.isNaN(Number(x))).map(Number);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
