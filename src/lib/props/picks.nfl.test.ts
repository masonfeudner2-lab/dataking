import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadNflLogs, loadSettingsCsv } from "./csv";
import { findPicks, PICK_RULES, ROLE_RULES } from "./picks";
import type { NflLogRow } from "./schema";

// Frozen copy of four teams' NFL logs (through week 12), so this test never drifts.
const rows = loadNflLogs(readFileSync("src/lib/props/__fixtures__/nfl-kc-buf-det-gb-thru-week12.csv", "utf8"));
const ladders = loadSettingsCsv(readFileSync("data/settings.csv", "utf8")).ladders.NFL;
const picks = [...findPicks("NFL", rows, ladders, ["KC", "BUF"]), ...findPicks("NFL", rows, ladders, ["DET", "GB"])];
const games = (id: string) => rows.filter((r) => r.player_id === id && r.status === "PLAYED").sort((a, b) => b.game_date.localeCompare(a.game_date));
const avg = (rs: NflLogRow[], f: keyof NflLogRow, n: number) => rs.slice(0, n).reduce((a, r) => a + Number(r[f] ?? 0), 0) / Math.min(n, rs.length);

describe("NFL picks", () => {
  it("finds the obvious ones", () => {
    expect(picks.length).toBeGreaterThan(40);
    const has = (side: string, player: string, stat: string) => picks.some((p) => p.side === side && p.player === player && p.stat === stat);
    expect(has("Yes", "James Cook III", "RUSH_YDS")).toBe(true);
    // Mahomes averages ~262 passing yds: his only steady Yes lines (125–175+) are far below anything offered, so none show.
    expect(has("Yes", "Patrick Mahomes", "PASS_YDS")).toBe(false);
    expect(has("Yes", "Amon-Ra St. Brown", "REC")).toBe(true);
  });

  it("passing lines only for starting QBs", () => {
    for (const p of picks.filter((x) => x.stat === "PASS_YDS" || x.stat === "PASS_TD")) {
      expect(p.position, p.player).toBe("QB");
      expect(avg(games(p.playerId), "pass_att", 3), p.player).toBeGreaterThanOrEqual(ROLE_RULES.NFL.qbMinAttemptsL3);
    }
  });

  it("receiving lines only for players who get targets; rushing only for real ball-carriers", () => {
    for (const p of picks.filter((x) => x.stat === "REC" || x.stat === "REC_YDS")) expect(avg(games(p.playerId), "targets", 5), p.player).toBeGreaterThanOrEqual(ROLE_RULES.NFL.minTargetsL5);
    for (const p of picks.filter((x) => x.stat === "RUSH_YDS")) expect(avg(games(p.playerId), "carries", 5), p.player).toBeGreaterThanOrEqual(ROLE_RULES.NFL.minCarriesL5);
  });

  it("skips players who missed their team's last game (usually injured)", () => {
    const teamLast = new Map<string, string>();
    for (const r of rows) if (r.status === "PLAYED" && (teamLast.get(r.team) ?? "") < r.game_date) teamLast.set(r.team, r.game_date);
    for (const p of picks) expect(games(p.playerId)[0].game_date, p.player).toBe(teamLast.get(p.team));
  });

  it(`shows at most ${PICK_RULES.maxOptions} rungs per row`, () => {
    for (const p of picks) expect(p.options.length).toBeLessThanOrEqual(PICK_RULES.maxOptions);
  });

  it("a blank stat (failed cross-check) is skipped, not counted as zero", () => {
    const qb = picks.find((p) => p.side === "Yes" && p.stat === "PASS_YDS")!;
    const blanked = rows.map((r) => (r.player_id === qb.playerId && r.game_date === games(qb.playerId)[0].game_date ? { ...r, pass_yds: null } : r));
    const again = findPicks("NFL", blanked, ladders, [qb.team]).find((p) => p.key === qb.key)!;
    expect(again.headline.season[1]).toBe(qb.headline.season[1] - 1);
  });

  it("only lines in the usual range around the player's average (unless 'all lines')", async () => {
    const { inRange } = await import("./picks");
    for (const p of picks) for (const o of p.options) expect(inRange(p.stat, o.line, p.avg), `${p.player} ${p.stat} ${o.line}`).toBe(true);
    const wide = [...findPicks("NFL", rows, ladders, ["KC", "BUF"], undefined, { wide: true })];
    expect(wide.some((p) => p.player === "Patrick Mahomes" && p.side === "Yes" && p.stat === "PASS_YDS")).toBe(true);
  });
});
