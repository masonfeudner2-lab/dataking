// Season-long check of Tonight's picks. Usage: npx tsx scripts/backtest-picks.ts [nba|nfl|both]
//
// Replays every past game day honestly: picks and opponent defense are rebuilt from ONLY the games
// played before that day (exactly what the page would have shown that morning), then each shown
// line is checked against what the player actually did that night.
// Answers: (1) does a favorable / tough matchup change how often lines hit?  (2) does "8 of 10"
// really hit ~80% the next game?  A player who didn't play that night is skipped (props void).
import { readFileSync } from "node:fs";
import { STAT_FIELD } from "../src/lib/props/config";
import { loadNbaLogs, loadNflLogs, loadSettingsCsv } from "../src/lib/props/csv";
import { computeDefense, matchupFor, type MatchupTone } from "../src/lib/props/defense";
import { findPicks } from "../src/lib/props/picks";
import type { NbaLogRow, NflLogRow, Sport } from "../src/lib/props/schema";

type Row = NbaLogRow | NflLogRow;
const which = (process.argv[2] || "both").toLowerCase();
const cfg = loadSettingsCsv(readFileSync("data/settings.csv", "utf8"));

interface Tally { n: number; hit: number }
const add = (m: Map<string, Tally>, k: string, hit: boolean) => {
  const t = m.get(k) ?? m.set(k, { n: 0, hit: 0 }).get(k)!;
  t.n++;
  if (hit) t.hit++;
};
const pct = (t?: Tally) => (t && t.n ? `${((100 * t.hit) / t.n).toFixed(1)}%` : "—");
/** ±: 95% margin of error for a hit rate (treats lines as independent, so it's optimistic). */
const moe = (t?: Tally) => (t && t.n ? `±${(196 * Math.sqrt((t.hit / t.n) * (1 - t.hit / t.n) / t.n)).toFixed(1)}` : "");

export function backtest(sport: Sport, rows: Row[], firstDay: string) {
  const ladders = cfg.ladders[sport];
  const played = rows.filter((r) => r.status === "PLAYED");
  // game -> teams, and player-game -> stat values for the result check
  const gamesByDay = new Map<string, Map<string, [string, string]>>();
  const result = new Map<string, Row>();
  for (const r of played) {
    result.set(`${r.player_id}|${r.game_id}`, r);
    if (r.game_date < firstDay) continue;
    const day = gamesByDay.get(r.game_date) ?? gamesByDay.set(r.game_date, new Map()).get(r.game_date)!;
    const g = day.get(r.game_id) ?? day.set(r.game_id, [r.team, r.opponent]).get(r.game_id)!;
    if (r.home_away === "H") day.set(r.game_id, [r.opponent, r.team]); // [away, home]
    void g;
  }

  const byTone = new Map<string, Tally>(), byL10 = new Map<string, Tally>(), bySide = new Map<string, Tally>();
  const byToneSide = new Map<string, Tally>(), byStrength = new Map<string, Tally>(), byHeadTone = new Map<string, Tally>();
  // Top of the list: per game, the K best rows by the current ranking vs. a matchup-adjusted one.
  const TOP = 20;
  const [g0, b0] = (process.env.ADJ || "20,-30").split(",").map(Number);
  const ADJ: Record<MatchupTone, number> = { good: g0, neutral: 0, bad: b0 }; // 10 points = 1 percentage point of hit rate
  const topPlain: Tally = { n: 0, hit: 0 }, topAdj: Tally = { n: 0, hit: 0 };
  let days = 0;
  for (const day of [...gamesByDay.keys()].sort()) {
    days++;
    const defense = computeDefense(sport, rows, day);
    for (const [gameId, [away, home]] of gamesByDay.get(day)!) {
      const scoredRows: { score: number; adj: number; hit: boolean }[] = [];
      for (const p of findPicks(sport, rows, ladders, [away, home], day)) {
        const actual = result.get(`${p.playerId}|${gameId}`);
        if (!actual) continue; // didn't play: a void bet
        const raw = (actual as unknown as Record<string, number | null>)[STAT_FIELD[p.stat]];
        if (raw === null || raw === undefined) continue; // stat failed a cross-check
        const v = Number(raw);
        const m = matchupFor(defense, p.team === away ? home : away, p.stat, p.side, p.position);
        const tone: MatchupTone = m?.tone ?? "neutral";
        const strength = !m ? "n/a" : Math.abs(m.stat.vsLeague) < 5 ? "within 5%" : Math.abs(m.stat.vsLeague) < 10 ? "5–10% off avg" : "10%+ off avg";
        p.options.forEach((o) => {
          const hit = p.side === "Yes" ? v >= o.line : v < o.line;
          add(byTone, tone, hit);
          add(byToneSide, `${p.side} · ${tone}`, hit);
          add(bySide, p.side, hit);
          add(byStrength, `${tone} · ${strength}`, hit);
          const l10 = o.l10[1] ? o.l10[0] / o.l10[1] : 0;
          add(byL10, l10 >= 1 ? "100% (10/10)" : l10 >= 0.9 ? "90–99% (9/10)" : "80–89% (8/10)", hit);
          if (o === p.headline) {
            add(byHeadTone, tone, hit);
            scoredRows.push({ score: p.score, adj: p.score + ADJ[tone], hit });
          }
        });
      }
      for (const [key, t] of [["score", topPlain], ["adj", topAdj]] as const) {
        for (const x of [...scoredRows].sort((a, b) => b[key] - a[key]).slice(0, TOP)) { t.n++; if (x.hit) t.hit++; }
      }
    }
  }
  return { days, byTone, byToneSide, bySide, byL10, byStrength, byHeadTone, topPlain, topAdj, TOP };
}

function print(sport: Sport, r: ReturnType<typeof backtest>, firstDay: string) {
  const all = [...r.byTone.values()].reduce((a, t) => ({ n: a.n + t.n, hit: a.hit + t.hit }), { n: 0, hit: 0 });
  const line = (label: string, t?: Tally) => console.log(`  ${label.padEnd(26)} ${pct(t).padStart(6)} ${moe(t).padStart(6)}   (${t?.n ?? 0} lines)`);
  console.log(`\n=== ${sport}: ${r.days} game days from ${firstDay}, ${all.n} lines shown, ${pct(all)} hit ===`);
  console.log(" By matchup:");
  for (const k of ["good", "neutral", "bad"]) line(k === "good" ? "helps the bet" : k === "bad" ? "works against it" : "neutral", r.byTone.get(k));
  console.log(" By matchup, boldest line per row only:");
  for (const k of ["good", "neutral", "bad"]) line(k, r.byHeadTone.get(k));
  console.log(" By side and matchup:");
  for (const k of [...r.byToneSide.keys()].sort()) line(k, r.byToneSide.get(k));
  console.log(" By how far the defense is from average:");
  for (const k of [...r.byStrength.keys()].sort()) line(k, r.byStrength.get(k));
  console.log(" Calibration (last-10 rate shown → next game):");
  for (const k of ["80–89% (8/10)", "90–99% (9/10)", "100% (10/10)"]) line(k, r.byL10.get(k));
  console.log(" By side:");
  for (const k of ["Yes", "No"]) line(k, r.bySide.get(k));
  console.log(` Top ${r.TOP} lines per game (boldest line of each row):`);
  line("current ranking", r.topPlain);
  line("with matchup adjustment", r.topAdj);
}

if (which === "nba" || which === "both") {
  const first = "2026-11-10"; // ~3 weeks in, so players and defenses have a record
  const rows = loadNbaLogs(readFileSync("data/live/nba_game_logs.csv", "utf8")).filter((r) => r.status !== "NOT_IN_BOX");
  print("NBA", backtest("NBA", rows, first), first);
}
if (which === "nfl" || which === "both") {
  const first = "2026-10-01"; // week 4+, so players have 3+ games and defenses a record
  const rows = loadNflLogs(readFileSync("data/live/nfl_game_logs.csv", "utf8"));
  print("NFL", backtest("NFL", rows, first), first);
}
