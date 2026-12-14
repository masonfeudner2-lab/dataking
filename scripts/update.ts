// Scheduled update. Usage: npx tsx scripts/update.ts nba|nfl|both
// Reads/writes data/live (committed by the GitHub Actions workflow). Settings: data/settings.csv.
import { readFileSync } from "node:fs";
import { loadSettingsCsv } from "../src/lib/props/csv";
import { LiveStore } from "../src/lib/props/ingest/files";
import { updateNba, updateNfl, updateNflSchedule } from "../src/lib/props/ingest/update";
import { buildCalibration } from "../src/lib/props/calibration";

const which = (process.argv[2] || "both").toLowerCase();
const cfg = loadSettingsCsv(readFileSync("data/settings.csv", "utf8"));
const store = new LiveStore();

async function main() {
  let failed = false;
  for (const sport of ["nba", "nfl"] as const) {
    if (which !== sport && which !== "both") continue;
    const r = sport === "nba" ? await updateNba(store, cfg, []) : await updateNfl(store, cfg, []);
    console.log(`\n== ${sport.toUpperCase()}: ${r.info.message}`);
    for (const [sec, item, detail] of r.items) console.log(`${sec.padEnd(16)} ${item} — ${detail.slice(0, 200)}`);
    if (!r.info.ok) failed = true;
  }
  // This week's NFL games for Tonight's picks: refreshed on every run (the daily NBA run too).
  const sched = await updateNflSchedule(store).catch(() => false);
  console.log(`\n== NFL schedule: ${sched ? "saved" : "not available (kept the previous one)"}`);
  // Real next-game hit rates for the picks page, rebuilt from the (now updated) logs. Never fails a run.
  for (const sport of ["NBA", "NFL"] as const) {
    try {
      const rows = sport === "NBA" ? store.readNbaLogs() : store.readNflLogs();
      const c = buildCalibration(sport, rows, cfg.ladders[sport]);
      store.writeCalibration(c);
      console.log(`== ${sport} real hit rates: ${c.lines} lines over ${c.days} game days`);
    } catch (e) {
      console.log(`== ${sport} real hit rates: not rebuilt (${(e as Error).message})`);
    }
  }
  // a partial run still saves what it got; the exit code just makes the problem visible in GitHub
  if (failed) process.exitCode = 1;
}
main();
