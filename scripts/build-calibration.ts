// Rebuild the real next-game hit-rate tables now (the nightly update also does this).
// Usage: npx tsx scripts/build-calibration.ts
import { readFileSync } from "node:fs";
import { buildCalibration } from "../src/lib/props/calibration";
import { loadSettingsCsv } from "../src/lib/props/csv";
import { LiveStore } from "../src/lib/props/ingest/files";

const cfg = loadSettingsCsv(readFileSync("data/settings.csv", "utf8"));
const store = new LiveStore();
for (const sport of ["NBA", "NFL"] as const) {
  const c = buildCalibration(sport, sport === "NBA" ? store.readNbaLogs() : store.readNflLogs(), cfg.ladders[sport]);
  store.writeCalibration(c);
  console.log(`${sport}: ${c.lines} lines over ${c.days} game days since ${c.firstDay}`);
}
