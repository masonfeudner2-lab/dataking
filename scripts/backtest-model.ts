// Does the player-specific hit rate beat the group rate? Usage: npx tsx scripts/backtest-model.ts [nba|nfl|both]
// Replays every past game day with only that morning's stats and scores each estimate on every shown line:
//   Brier = average squared error of the % (lower is better); top 50 = hit rate of each day's 50 highest lines
//   (what Hot picks shows); best/player = the same, one line per player.
// The group rate uses this season's full table (a small head start, so it's favored if anything).
import { readFileSync } from "node:fs";
import { realRate, replayPicks, replayStart, type Calibration } from "../src/lib/props/calibration";
import { loadNbaLogs, loadNflLogs, loadSettingsCsv } from "../src/lib/props/csv";
import { estimateLine, type ModelSettings, type PlayerGameStat } from "../src/lib/props/model";
import { STAT_FIELD } from "../src/lib/props/config";
import type { NbaLogRow, NflLogRow, Sport } from "../src/lib/props/schema";

type Row = NbaLogRow | NflLogRow;
const cfg = loadSettingsCsv(readFileSync("data/settings.csv", "utf8"));
const which = (process.argv[2] || "both").toLowerCase();

const VARIANTS: Record<string, Partial<ModelSettings> | "group" | "record"> = {
  "group ≈% (current)": "group",
  "his record only": "record",
  "distribution only": { modelWeight: 1, opponentWeight: 0, minutesWindow: 0 },
  "dist + opponent 0.5": { modelWeight: 1, minutesWindow: 0, opponentWeight: 0.5 },
  "dist + opponent 1.0": { modelWeight: 1, minutesWindow: 0, opponentWeight: 1 },
  "dist + opp 0.5, half-life 20": { modelWeight: 1, minutesWindow: 0, opponentWeight: 0.5, halfLifeGames: 20 },
  "dist + opp 0.5, half-life 6": { modelWeight: 1, minutesWindow: 0, opponentWeight: 0.5, halfLifeGames: 6 },
  "dist + opp 0.5, blend 0.8": { modelWeight: 0.8, minutesWindow: 0, opponentWeight: 0.5 },
  "+ minutes + opponent": { modelWeight: 1 },
};

function run(sport: Sport, rows: Row[], cal: Calibration) {
  const byPlayer = new Map<string, Row[]>();
  for (const r of rows) if (r.status === "PLAYED") (byPlayer.get(r.player_id) ?? byPlayer.set(r.player_id, []).get(r.player_id)!).push(r);
  for (const l of byPlayer.values()) l.sort((a, b) => b.game_date.localeCompare(a.game_date));
  const gamesCache = new Map<string, PlayerGameStat[]>();
  const gamesBefore = (id: string, stat: string, day: string) => {
    const k = `${id}|${stat}|${day}`;
    let g = gamesCache.get(k);
    if (!g) {
      g = (byPlayer.get(id) ?? []).filter((r) => r.game_date < day).flatMap((r) => {
        const v = (r as unknown as Record<string, number | null>)[STAT_FIELD[stat as keyof typeof STAT_FIELD]];
        const m = "minutes" in r ? (r as NbaLogRow).minutes : null;
        return v === null || v === undefined ? [] : [{ value: Number(v), minutes: m === null || m === undefined ? null : Number(m) }];
      });
      gamesCache.set(k, g);
    }
    return g;
  };
  const names = Object.keys(VARIANTS);
  const brier: Record<string, number> = Object.fromEntries(names.map((n) => [n, 0]));
  const perDay = new Map<string, { scores: number[]; hit: boolean; player: string }[]>();
  let n = 0;
  replayPicks(sport, rows, cfg.ladders[sport], replayStart(rows), ({ day, pick, option, hit, vsLeague }) => {
    const g = gamesBefore(pick.playerId, pick.stat, day);
    const scores = names.map((name) => {
      const v = VARIANTS[name];
      if (v === "group") return realRate(cal, pick.side, option)?.rate ?? 0.85;
      if (v === "record") return (option.season[0] + 4 * 0.85) / (option.season[1] + 4);
      return estimateLine({ sport, games: g, line: option.line, side: pick.side, oppVsLeague: vsLeague ?? null, settings: v })?.rate ?? 0.85;
    });
    names.forEach((name, i) => (brier[name] += (scores[i] - (hit ? 1 : 0)) ** 2));
    (perDay.get(day) ?? perDay.set(day, []).get(day)!).push({ scores, hit, player: pick.playerId });
    n++;
  }, { withMatchups: true });

  const top = (i: number, k: number, onePerPlayer: boolean) => {
    let hits = 0, cnt = 0;
    for (const lines of perDay.values()) {
      const seen = new Set<string>();
      const sorted = [...lines].sort((a, b) => b.scores[i] - a.scores[i]);
      for (const l of sorted) {
        if (cnt && false) break;
        if (onePerPlayer && seen.has(l.player)) continue;
        seen.add(l.player);
        if (seen.size > k && onePerPlayer) break;
        cnt++; if (l.hit) hits++;
        if (!onePerPlayer && cnt % k === 0 && sorted.indexOf(l) >= k - 1) break;
      }
    }
    return cnt ? hits / cnt : 0;
  };
  // simpler, exact top-k per day
  const topK = (i: number, k: number, onePerPlayer: boolean) => {
    let hits = 0, cnt = 0;
    for (const lines of perDay.values()) {
      const seen = new Set<string>();
      let taken = 0;
      for (const l of [...lines].sort((a, b) => b.scores[i] - a.scores[i])) {
        if (taken >= k) break;
        if (onePerPlayer) { if (seen.has(l.player)) continue; seen.add(l.player); }
        taken++; cnt++; if (l.hit) hits++;
      }
    }
    return hits / cnt;
  };
  void top;
  console.log(`\n=== ${sport}: ${n} lines over ${perDay.size} game days ===`);
  console.log(`  ${"estimate".padEnd(28)} ${"Brier".padStart(7)}  ${"top 50/day".padStart(10)}  ${"best/player top 50".padStart(18)}`);
  names.forEach((name, i) =>
    console.log(`  ${name.padEnd(28)} ${(brier[name] / n).toFixed(4).padStart(7)}  ${(100 * topK(i, 50, false)).toFixed(1).padStart(9)}%  ${(100 * topK(i, 50, true)).toFixed(1).padStart(17)}%`),
  );
}

for (const sport of ["NBA", "NFL"] as const) {
  if (which !== "both" && which !== sport.toLowerCase()) continue;
  const rows = sport === "NBA" ? loadNbaLogs(readFileSync("data/live/nba_game_logs.csv", "utf8")).filter((r) => r.status !== "NOT_IN_BOX") : loadNflLogs(readFileSync("data/live/nfl_game_logs.csv", "utf8"));
  const cal = JSON.parse(readFileSync(`data/live/calibration_${sport.toLowerCase()}.json`, "utf8")) as Calibration;
  run(sport, rows as Row[], cal);
}
