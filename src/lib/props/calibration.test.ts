import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildCalibration, comboChance, l10Group, MIN_SAMPLE, realRate, seasonGroup, type Calibration } from "./calibration";
import { loadNbaLogs, loadSettingsCsv } from "./csv";
import type { LineOption } from "./picks";

const opt = (l10: [number, number], season: [number, number]): LineOption => ({ line: 5, l10, l5: [5, 5], season, streak: 3 });

describe("record groups", () => {
  it("last 10 and season", () => {
    expect([l10Group(opt([10, 10], [20, 20])), l10Group(opt([7, 7], [7, 7])), l10Group(opt([9, 10], [1, 1])), l10Group(opt([8, 10], [1, 1]))]).toEqual(["10/10", "10/10", "9/10", "8/10"]);
    expect([seasonGroup(opt([1, 1], [19, 20])), seasonGroup(opt([1, 1], [17, 20])), seasonGroup(opt([1, 1], [16, 20]))]).toEqual(["95%+", "85–94%", "under 85%"]);
  });
});

describe("real rate lookup", () => {
  const cal = { sport: "NBA", updatedUtc: "", firstDay: "", days: 1, lines: 1, cells: {
    "No|10/10|95%+": { n: 1000, hit: 950 },
    "No|10/10|85–94%": { n: 40, hit: 30 }, // too few: falls back to No|10/10
    "No|10/10": { n: 1200, hit: 1130 },
  } } as Calibration;
  it("uses the most specific group with enough history", () => {
    expect(realRate(cal, "No", opt([10, 10], [20, 20]))).toMatchObject({ rate: 0.95, n: 1000 });
    expect(realRate(cal, "No", opt([10, 10], [18, 20]))).toMatchObject({ n: 1200, group: "No · last 10 10/10" });
    expect(realRate(cal, "Yes", opt([10, 10], [20, 20]))).toBeNull();
    expect(realRate(null, "No", opt([10, 10], [20, 20]))).toBeNull();
    expect(MIN_SAMPLE).toBeGreaterThan(40);
  });
  it("combo chance multiplies legs", () => {
    expect(comboChance([0.9, 0.9])).toBeCloseTo(0.81);
    expect(comboChance(Array(17).fill(0.94))).toBeCloseTo(0.35, 2);
  });
});

describe("building the table from a replay", () => {
  // Frozen Suns + Rockets logs: a small but real replay.
  const rows = loadNbaLogs(readFileSync("src/lib/props/__fixtures__/phx-hou-before-2026-12-06.csv", "utf8"));
  const ladders = loadSettingsCsv(readFileSync("data/settings.csv", "utf8")).ladders.NBA;
  const c = buildCalibration("NBA", rows, ladders, new Date("2026-12-06T12:00:00Z"));
  it("replays only after a warm-up, and every line lands in one group at each level", () => {
    expect(c.firstDay > rows.reduce((m, r) => (r.game_date < m ? r.game_date : m), "9999")).toBe(true);
    expect(c.lines).toBeGreaterThan(50);
    for (const side of ["Yes", "No"]) {
      const coarse = c.cells[side]?.n ?? 0;
      const mid = Object.entries(c.cells).filter(([k]) => k.split("|").length === 2 && k.startsWith(side + "|")).reduce((a, [, t]) => a + t.n, 0);
      const fine = Object.entries(c.cells).filter(([k]) => k.split("|").length === 3 && k.startsWith(side + "|")).reduce((a, [, t]) => a + t.n, 0);
      expect(mid).toBe(coarse);
      expect(fine).toBe(coarse);
    }
    expect(c.cells.Yes.n + c.cells.No.n).toBe(c.lines);
  });
});
