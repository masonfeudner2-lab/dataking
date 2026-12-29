import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadNbaLogs, loadSettingsCsv } from "./csv";
import { findPicks, type PickRow } from "./picks";

// Frozen copy of Suns + Rockets game logs before their Dec 6 game, so this test never drifts.
const rows = loadNbaLogs(readFileSync("src/lib/props/__fixtures__/phx-hou-before-2026-12-06.csv", "utf8"));
const ladders = loadSettingsCsv(readFileSync("data/settings.csv", "utf8")).ladders.NBA;
const picks = findPicks("NBA", rows, ladders, ["PHX", "HOU"], "2026-12-06");

const STAT: Record<string, string> = { threes: "3PM", points: "PTS", assists: "AST", rebounds: "REB" };
const has = (side: "Yes" | "No", player: string, line: number, stat: string) =>
  picks.some((p) => p.side === side && p.player === player && p.stat === STAT[stat] && p.options.some((o) => o.line === line));
const row = (side: string, player: string, stat: string) => picks.find((p) => p.side === side && p.player === player && p.stat === STAT[stat]) as PickRow;

// The real 17-leg Kalshi combo placed on this game.
const SLIP: [("Yes" | "No"), string, number, string][] = [
  ["No", "Marcus Smart", 3, "threes"], ["No", "Dillon Brooks", 5, "threes"], ["Yes", "Fred VanVleet", 1, "threes"],
  ["Yes", "Jabari Smith Jr.", 1, "threes"], ["Yes", "Kevin Durant", 1, "threes"], ["Yes", "Collin Gillespie", 1, "threes"],
  ["Yes", "Devin Booker", 1, "threes"], ["Yes", "Miles Bridges", 1, "threes"], ["No", "Amen Thompson", 6, "assists"],
  ["No", "Jabari Smith Jr.", 4, "assists"], ["No", "Miles Bridges", 6, "assists"], ["Yes", "Alperen Sengun", 4, "assists"],
  ["No", "Khaman Maluach", 15, "points"], ["Yes", "Alperen Sengun", 15, "points"], ["Yes", "Kevin Durant", 15, "points"],
  ["Yes", "Collin Gillespie", 10, "points"], ["No", "Fred VanVleet", 6, "rebounds"],
];

describe("tonight's picks, checked against a real slip", () => {
  it("finds at least 16 of the 17 legs", () => {
    const found = SLIP.filter(([s, p, l, st]) => has(s, p, l, st));
    const missed = SLIP.filter((x) => !found.includes(x)).map((x) => x.join(" "));
    expect(found.length, `missed: ${missed.join("; ")}`).toBeGreaterThanOrEqual(16);
  });

  it("keeps 100% and 0% lines when they're relevant", () => {
    expect(row("Yes", "Kevin Durant", "points").options.find((o) => o.line === 15)?.l10).toEqual([10, 10]);
    expect(row("No", "Fred VanVleet", "rebounds").options.find((o) => o.line === 6)?.l10).toEqual([10, 10]); // 0/10 reached 6+
    expect(row("No", "Marcus Smart", "threes").options.find((o) => o.line === 3)?.l10).toEqual([10, 10]);
  });

  it("drops irrelevant lines", () => {
    // trivial Yes: 5+ points for Booker (a 20+ point scorer)
    expect(has("Yes", "Devin Booker", 5, "points")).toBe(false);
    // absurd No: far past anything he has reached
    expect(has("No", "Jordan Goodwin", 40, "points")).toBe(false);
    expect(has("No", "Devin Booker", 14, "rebounds")).toBe(false);
    // No threes for anyone who barely shoots them
    for (const p of picks.filter((x) => x.side === "No" && x.stat === "3PM")) {
      const shooter = rows.filter((r) => r.player_id === p.playerId && r.status === "PLAYED");
      expect(shooter.reduce((a, r) => a + Number(r.fg3a ?? 0), 0) / shooter.length, p.player).toBeGreaterThanOrEqual(2);
    }
  });

  it("keeps lines in a Kalshi-style range around the average (Siakam, ~22 ppg: 15+ to 30+)", async () => {
    const { inRange } = await import("./picks");
    expect([10, 15, 20, 25, 30, 35, 40].filter((l) => inRange("PTS", l, 22.4))).toEqual([15, 20, 25, 30]);
    // Rebound lines you actually bet stay in: Yes 2+ for Toppin (avg 4.0) / Podziemski (4.8), No 12+ for Mobley (7.8) / Lendeborg (7.5)
    expect([inRange("REB", 2, 4.0), inRange("REB", 2, 4.8), inRange("REB", 12, 7.8), inRange("REB", 12, 7.5)]).toEqual([true, true, true, true]);
    // …but not far-off ones: No 14+ rebounds for a 5.6-rebound player
    expect(inRange("REB", 14, 5.6)).toBe(false);
    // Kalshi doesn't offer No 12+ assists to Luka (avg 7.8) or Sengun (7.3); No 10+ is the top rung
    expect([inRange("AST", 12, 7.8), inRange("AST", 12, 7.3), inRange("AST", 10, 7.8)]).toEqual([false, false, true]);
    for (const p of picks) for (const o of p.options) expect(inRange(p.stat, o.line, p.avg), `${p.player} ${p.stat} ${o.line}`).toBe(true);
    // Booker averages 20+: "Yes 5+ points" and "No 40+ points" never show
    expect(picks.some((p) => p.player === "Devin Booker" && p.stat === "PTS" && p.options.some((o) => o.line <= 10 || o.line >= 35))).toBe(false);
  });

  it("only lists players on the two teams, with real minutes, best first", () => {
    expect(new Set(picks.map((p) => p.team))).toEqual(new Set(["PHX", "HOU"]));
    expect(picks.every((p) => parseInt(p.role) >= 15)).toBe(true);
    for (let i = 1; i < picks.length; i++) expect(picks[i - 1].score).toBeGreaterThanOrEqual(picks[i].score);
  });

  it("ignores games on or after the 'before' date", () => {
    expect(findPicks("NBA", rows, ladders, ["PHX", "HOU"], "2026-10-01")).toEqual([]);
  });
});

describe("grouped by player", async () => {
  const { groupByPlayer } = await import("./picks");
  const groups = groupByPlayer(picks);

  it("one card per player holding every one of his lines", () => {
    expect(groups.length).toBe(new Set(picks.map((p) => p.playerId)).size);
    expect(groups.reduce((n, g) => n + g.rows.length, 0)).toBe(picks.length);
    for (const g of groups) expect(new Set(g.rows.map((r) => r.playerId))).toEqual(new Set([g.playerId]));
  });

  it("lines are in stat order with Yes before No; best players first", () => {
    const order = ["PTS", "REB", "AST", "3PM"];
    for (const g of groups)
      for (let i = 1; i < g.rows.length; i++) {
        const [a, b] = [g.rows[i - 1], g.rows[i]];
        expect(order.indexOf(a.stat) < order.indexOf(b.stat) || (a.stat === b.stat && a.side === "Yes" && b.side === "No")).toBe(true);
      }
    for (let i = 1; i < groups.length; i++) expect(groups[i - 1].score).toBeGreaterThanOrEqual(groups[i].score);
  });

  it("Durant's card has both his Yes and No lines", () => {
    const kd = groups.find((g) => g.player === "Kevin Durant")!;
    expect(new Set(kd.rows.map((r) => r.side))).toEqual(new Set(["Yes", "No"]));
  });
});
