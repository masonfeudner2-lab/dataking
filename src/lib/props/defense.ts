// Team defense: what each team gives up per game, worked out from the box scores we already have
// (the opposing players' stats in every game, added up). No extra data source.
//   NBA: points, rebounds, assists, threes allowed.
//   NFL: passing / rushing / receiving yards and catches allowed, plus catches and receiving yards
//        allowed to WRs, TEs and RBs (NFL rows carry positions).
// Rank 1 = gives up the FEWEST (toughest matchup), rank N = gives up the MOST (best matchup).
import { SPORT_STATS, STAT_FIELD, type StatCode } from "./config";
import type { NbaLogRow, NflLogRow, Sport } from "./schema";

export type DefKey = StatCode | `${"REC" | "REC_YDS"}_${"WR" | "TE" | "RB"}`;

export interface DefStat {
  perGame: number;
  /** Last 10 games (or all, if fewer). */
  perGameL10: number;
  games: number;
  /** 1 = fewest allowed … teams = most allowed. */
  rank: number;
  teams: number;
  /** % above (+) or below (−) the league average. */
  vsLeague: number;
  leagueAvg: number;
}

export type DefenseTable = Map<string, Map<DefKey, DefStat>>;

type Row = NbaLogRow | NflLogRow;

export const DEF_LABEL: Record<string, string> = {
  PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes",
  PASS_YDS: "passing yds", PASS_TD: "passing TDs", REC: "catches", REC_YDS: "receiving yds", RUSH_YDS: "rushing yds",
  REC_WR: "catches to WRs", REC_TE: "catches to TEs", REC_RB: "catches to RBs",
  REC_YDS_WR: "rec yds to WRs", REC_YDS_TE: "rec yds to TEs", REC_YDS_RB: "rec yds to RBs",
};

export function defenseKeys(sport: Sport): DefKey[] {
  const base: DefKey[] = [...SPORT_STATS[sport]];
  if (sport === "NFL") for (const p of ["WR", "TE", "RB"] as const) base.push(`REC_${p}`, `REC_YDS_${p}`);
  return base;
}

const posGroup = (pos: string) => (pos === "WR" || pos === "TE" ? pos : pos === "RB" || pos === "FB" ? "RB" : null);

/** What every team allowed per game. `before`: only games before this date (YYYY-MM-DD). */
export function computeDefense(sport: Sport, rows: Row[], before?: string): DefenseTable {
  const keys = defenseKeys(sport);
  // team -> game -> { date, totals }
  const games = new Map<string, Map<string, { date: string; t: Partial<Record<DefKey, number>> }>>();
  for (const r of rows) {
    if (r.status !== "PLAYED" || !r.opponent || (before && r.game_date >= before)) continue;
    const team = games.get(r.opponent) ?? games.set(r.opponent, new Map()).get(r.opponent)!;
    const g = team.get(r.game_id) ?? team.set(r.game_id, { date: r.game_date, t: {} }).get(r.game_id)!;
    const add = (k: DefKey, v: unknown) => {
      if (v === null || v === undefined || v === "" || Number.isNaN(Number(v))) return; // failed cross-check: left out
      g.t[k] = (g.t[k] ?? 0) + Number(v);
    };
    for (const s of SPORT_STATS[sport]) add(s, (r as unknown as Record<string, unknown>)[STAT_FIELD[s]]);
    if (sport === "NFL") {
      const grp = posGroup((r as NflLogRow).position);
      if (grp) {
        add(`REC_${grp}` as DefKey, (r as NflLogRow).receptions);
        add(`REC_YDS_${grp}` as DefKey, (r as NflLogRow).rec_yds);
      }
    }
  }

  const table: DefenseTable = new Map();
  for (const [team, gs] of games) {
    const list = [...gs.values()].sort((a, b) => b.date.localeCompare(a.date));
    const m = new Map<DefKey, DefStat>();
    for (const k of keys) {
      const vals = list.map((g) => g.t[k] ?? 0);
      const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
      m.set(k, { perGame: avg(vals), perGameL10: avg(vals.slice(0, 10)), games: vals.length, rank: 0, teams: 0, vsLeague: 0, leagueAvg: 0 });
    }
    table.set(team, m);
  }
  for (const k of keys) {
    const teams = [...table.entries()].map(([t, m]) => [t, m.get(k)!] as const).sort((a, b) => a[1].perGame - b[1].perGame || a[0].localeCompare(b[0]));
    const league = teams.reduce((a, [, d]) => a + d.perGame, 0) / (teams.length || 1);
    teams.forEach(([, d], i) => {
      d.rank = i + 1;
      d.teams = teams.length;
      d.leagueAvg = league;
      d.vsLeague = league ? (d.perGame / league - 1) * 100 : 0;
    });
  }
  return table;
}

/** Which defense number matters for a prop: NFL catches/receiving yards use the player's position group. */
export function defenseKeyFor(stat: StatCode, position = ""): DefKey {
  const grp = posGroup(position);
  if ((stat === "REC" || stat === "REC_YDS") && grp) return `${stat}_${grp}` as DefKey;
  return stat;
}

export type MatchupTone = "good" | "bad" | "neutral";

export interface Matchup {
  opponent: string;
  key: DefKey;
  stat: DefStat;
  /** good = this matchup helps the bet's side; bad = it works against it. */
  tone: MatchupTone;
  /** "3rd-fewest rebounds allowed" / "most threes allowed" / "14th of 30 in assists allowed" */
  text: string;
}

/** A matchup tag counts as good/bad when the defense is this far (%) from league average. */
export const MATCHUP_THRESHOLD = 5;

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** "rebounds allowed", "catches allowed to TEs" */
export function allowedPhrase(key: DefKey): string {
  const m = /^(REC|REC_YDS)_(WR|TE|RB)$/.exec(key);
  return m ? `${DEF_LABEL[m[1]]} allowed to ${m[2]}s` : `${DEF_LABEL[key] ?? key} allowed`;
}

/** "+7%", "−13%", or "avg" when it rounds to zero. */
export function vsLeagueText(pct: number): string {
  const r = Math.round(pct);
  return r === 0 ? "avg" : `${r > 0 ? "+" : "−"}${Math.abs(r)}%`;
}

export function rankText(d: DefStat, key: DefKey): string {
  const what = allowedPhrase(key);
  const fromMost = d.teams - d.rank + 1;
  if (d.rank === 1) return `fewest ${what}`;
  if (fromMost === 1) return `most ${what}`;
  if (d.rank <= Math.ceil(d.teams / 3)) return `${ord(d.rank)}-fewest ${what}`;
  if (fromMost <= Math.ceil(d.teams / 3)) return `${ord(fromMost)}-most ${what}`;
  return `${ord(d.rank)} of ${d.teams} in ${what}`;
}

export function matchupFor(table: DefenseTable, opponent: string, stat: StatCode, side: "Yes" | "No", position = ""): Matchup | null {
  const key = defenseKeyFor(stat, position);
  const d = table.get(opponent)?.get(key);
  if (!d || !d.teams) return null;
  const generous = d.vsLeague >= MATCHUP_THRESHOLD;
  const stingy = d.vsLeague <= -MATCHUP_THRESHOLD;
  const tone: MatchupTone = !generous && !stingy ? "neutral" : (side === "Yes") === generous ? "good" : "bad";
  return { opponent, key, stat: d, tone, text: rankText(d, key) };
}
