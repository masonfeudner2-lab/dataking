import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanDoc, cleanLeg, comboOdds, comboStatus, gradeLeg, legId, type ComboLeg } from "./combo";
import { loadNbaLogs, loadSettingsCsv } from "./csv";
import { buildHotList } from "./hot";
import type { Calibration } from "./calibration";
import type { NbaLogRow } from "./schema";

const leg = (p: Partial<ComboLeg> = {}): ComboLeg => {
  const l = cleanLeg({ sport: "NBA", playerId: "1", player: "Test", team: "aaa", opponent: "bbb", stat: "PTS", side: "Yes", line: 15, real: 0.9, after: "2026-12-06", ...p })!;
  return l;
};
const row = (date: string, status: string, pts: number | null): NbaLogRow =>
  ({ player_id: "1", game_date: date, status, pts }) as unknown as NbaLogRow;

describe("combo odds", () => {
  it("multiplies real rates; counts legs without a rate", () => {
    expect(comboOdds([leg({ real: 0.9 }), leg({ real: 0.8, line: 20 })]).odds).toBeCloseTo(0.72);
    expect(comboOdds([leg({ real: 0.9 }), leg({ real: null, line: 20 })])).toMatchObject({ odds: 0.9, unknown: 1 });
    expect(comboOdds([]).odds).toBeNull();
  });
});

describe("cleaning what comes from a browser", () => {
  it("normalizes and rejects junk", () => {
    expect(leg().team).toBe("AAA");
    expect(leg().id).toBe(legId(leg()));
    expect(cleanLeg({ sport: "MLB", playerId: "1", stat: "PTS", side: "Yes", line: 1, after: "2026-12-06" })).toBeNull();
    expect(cleanLeg({ sport: "NBA", playerId: "1", stat: "XYZ", side: "Yes", line: 1, after: "2026-12-06" })).toBeNull();
    expect(cleanLeg({ sport: "NBA", playerId: "1", stat: "PTS", side: "Maybe", line: 1, after: "2026-12-06" })).toBeNull();
    expect(cleanLeg({ sport: "NBA", playerId: "1", stat: "PTS", side: "Yes", line: 1, after: "Dec 6" })).toBeNull();
    expect(leg({ real: 7 }).real).toBe(1);
  });
  it("drops duplicate legs and empty tracked combos", () => {
    const d = cleanDoc({ current: [leg(), leg(), { junk: true }], tracked: [{ id: "x", legs: [] }, { id: "y", legs: [leg()] }] });
    expect(d.current).toHaveLength(1);
    expect(d.tracked.map((t) => t.id)).toEqual(["y"]);
    expect(cleanDoc(null)).toMatchObject({ current: [], tracked: [] });
  });
});

describe("grading from box scores", () => {
  it("first game on or after the date: hit, miss, void, pending", () => {
    expect(gradeLeg([row("2026-12-04", "PLAYED", 30), row("2026-12-06", "PLAYED", 18)], leg())).toMatchObject({ status: "hit", value: 18, date: "2026-12-06" });
    expect(gradeLeg([row("2026-12-07", "PLAYED", 12)], leg())).toMatchObject({ status: "miss", value: 12 });
    expect(gradeLeg([row("2026-12-07", "PLAYED", 12)], leg({ side: "No" }))).toMatchObject({ status: "hit" });
    expect(gradeLeg([row("2026-12-06", "DNP", null)], leg())).toMatchObject({ status: "void" });
    expect(gradeLeg([row("2026-12-04", "PLAYED", 30)], leg())).toMatchObject({ status: "pending" });
    expect(gradeLeg([row("2026-12-06", "PLAYED", null)], leg())).toMatchObject({ status: "pending", note: "Waiting on a verified stat" });
  });
  it("a combo is lost on any miss, won when every leg hit or was voided", () => {
    expect(comboStatus([{ status: "hit" }, { status: "miss" }, { status: "pending" }])).toBe("lost");
    expect(comboStatus([{ status: "hit" }, { status: "void" }])).toBe("won");
    expect(comboStatus([{ status: "hit" }, { status: "pending" }])).toBe("pending");
  });
});

describe("hot list", () => {
  const rows = loadNbaLogs(readFileSync("src/lib/props/__fixtures__/phx-hou-before-2026-12-06.csv", "utf8"));
  const ladders = loadSettingsCsv(readFileSync("data/settings.csv", "utf8")).ladders.NBA;
  const cal = JSON.parse(readFileSync("data/live/calibration_nba.json", "utf8")) as Calibration;
  const hot = buildHotList("NBA", rows, ladders, [{ away: "PHX", home: "HOU", time: "" }], cal, "2026-12-06");

  it("ranks by the shown %, then the raw estimate", () => {
    for (let i = 1; i < hot.length; i++) {
      const [a, b] = [hot[i - 1].best.real, hot[i].best.real];
      const [ra, rb] = [a?.rate ?? -1, b?.rate ?? -1];
      expect(ra > rb || (ra === rb && (a?.raw ?? -1) >= (b?.raw ?? -1))).toBe(true);
    }
  });
  it("boldness: lines closer to his average count as bolder", async () => {
    const { boldness } = await import("./hot");
    expect(boldness({ side: "No", avg: 25 }, { line: 40 })).toBeGreaterThan(boldness({ side: "No", avg: 3 }, { line: 8 }));
    expect(boldness({ side: "Yes", avg: 20 }, { line: 15 })).toBeGreaterThan(boldness({ side: "Yes", avg: 20 }, { line: 10 }));
  });

  it("best line per player: one line each, the first (best) one", async () => {
    const { bestPerPlayer } = await import("./hot");
    const best = bestPerPlayer(hot);
    expect(new Set(best.map((e) => e.playerId)).size).toBe(best.length);
    expect(best.length).toBe(new Set(hot.map((e) => e.playerId)).size);
    for (const e of best) {
      expect(e.options).toEqual([e.best]);
      expect(hot.find((h) => h.playerId === e.playerId)!.key).toBe(e.key);
    }
  });

  it("each entry knows its opponent and its best line is one of its options", () => {
    for (const h of hot) {
      expect(h.opponent).toBe(h.team === "PHX" ? "HOU" : "PHX");
      expect(h.options).toContain(h.best);
    }
  });
  it("without a real-rate table it still lists everything", () => {
    expect(buildHotList("NBA", rows, ladders, [{ away: "PHX", home: "HOU", time: "" }], null, "2026-12-06")).toHaveLength(hot.length);
  });
});

describe("boldest line per player at a bar", async () => {
  const { boldestPerPlayer, boldness } = await import("./hot");
  const rows = loadNbaLogs(readFileSync("src/lib/props/__fixtures__/phx-hou-before-2026-12-06.csv", "utf8"));
  const ladders = loadSettingsCsv(readFileSync("data/settings.csv", "utf8")).ladders.NBA;
  const cal = JSON.parse(readFileSync("data/live/calibration_nba.json", "utf8")) as Calibration;
  const all = buildHotList("NBA", rows, ladders, [{ away: "PHX", home: "HOU", time: "" }], cal, "2026-12-06");
  const best = boldestPerPlayer(all, 0.85);

  it("one line per player, each at the bar, and the boldest he has there", () => {
    expect(best.length).toBeGreaterThan(5);
    expect(new Set(best.map((e) => e.playerId)).size).toBe(best.length);
    for (const e of best) {
      expect(e.best.real!.rate).toBeGreaterThanOrEqual(0.85);
      const his = all.filter((x) => x.playerId === e.playerId).flatMap((x) => x.options.filter((o) => (o.real?.rate ?? 0) >= 0.85).map((o) => boldness(x, o)));
      expect(boldness(e, e.best)).toBeCloseTo(Math.max(...his), 9);
    }
  });
  it("listed boldest first; a higher bar never adds players", () => {
    for (let i = 1; i < best.length; i++) expect(boldness(best[i - 1], best[i - 1].best)).toBeGreaterThanOrEqual(boldness(best[i], best[i].best));
    expect(boldestPerPlayer(all, 0.9).length).toBeLessThanOrEqual(best.length);
  });
});
