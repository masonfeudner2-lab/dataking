import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadNbaLogs, loadNflLogs } from "./csv";
import { computeDefense, defenseKeyFor, matchupFor, rankText } from "./defense";
import type { NbaLogRow, NflLogRow } from "./schema";

// Tiny made-up league: three teams, a few games. Only the fields defense reads.
const nba = (game: string, date: string, team: string, opponent: string, reb: number, fg3m = 1, pts = 10, ast = 2) =>
  ({ game_id: game, game_date: date, team, opponent, status: "PLAYED", reb, fg3m, pts, ast }) as unknown as NbaLogRow;

const rows: NbaLogRow[] = [
  // game 1: A vs B. A's players grab 30 + 10 rebounds (B allowed 40); B's grab 20 (A allowed 20).
  nba("g1", "2026-12-01", "A", "B", 30), nba("g1", "2026-12-01", "A", "B", 10), nba("g1", "2026-12-01", "B", "A", 20),
  // game 2: A vs C. A grabs 50 (C allowed 50); C grabs 44 (A allowed 44).
  nba("g2", "2026-12-03", "A", "C", 50), nba("g2", "2026-12-03", "C", "A", 44),
  // game 3: B vs C, later date. B grabs 30 (C allowed 30); C grabs 36 (B allowed 36).
  nba("g3", "2026-12-05", "B", "C", 30), nba("g3", "2026-12-05", "C", "B", 36),
];

describe("team defense from box scores", () => {
  const t = computeDefense("NBA", rows);
  it("adds up what each team gave up, per game", () => {
    expect(t.get("A")!.get("REB")!.perGame).toBe(32); // (20 + 44) / 2
    expect(t.get("B")!.get("REB")!.perGame).toBe(38); // (40 + 36) / 2
    expect(t.get("C")!.get("REB")!.perGame).toBe(40); // (50 + 30) / 2
  });
  it("ranks 1 = fewest allowed, and compares with the league average", () => {
    expect(["A", "B", "C"].map((x) => t.get(x)!.get("REB")!.rank)).toEqual([1, 2, 3]);
    const c = t.get("C")!.get("REB")!;
    expect(c.leagueAvg).toBeCloseTo(110 / 3);
    expect(c.vsLeague).toBeCloseTo((40 / (110 / 3) - 1) * 100);
  });
  it("can be computed as of an earlier date", () => {
    const early = computeDefense("NBA", rows, "2026-12-04");
    expect(early.get("C")!.get("REB")!.games).toBe(1);
    expect(early.get("C")!.get("REB")!.perGame).toBe(50);
  });
  it("tags whether the matchup helps the bet's side", () => {
    // C gives up the most rebounds (+9%): good for Yes, bad for No. A gives up the fewest (−13%): the reverse.
    expect(matchupFor(t, "C", "REB", "Yes")!.tone).toBe("good");
    expect(matchupFor(t, "C", "REB", "No")!.tone).toBe("bad");
    expect(matchupFor(t, "A", "REB", "No")!.tone).toBe("good");
    expect(matchupFor(t, "A", "REB", "Yes")!.text).toBe("fewest rebounds allowed");
    expect(matchupFor(t, "C", "REB", "Yes")!.text).toBe("most rebounds allowed");
    expect(matchupFor(t, "ZZZ", "REB", "Yes")).toBeNull();
  });
  it("ordinal wording for the middle of the pack", () => {
    const d = { perGame: 0, perGameL10: 0, games: 1, rank: 14, teams: 30, vsLeague: 0, leagueAvg: 0 };
    expect(rankText(d, "3PM")).toBe("14th of 30 in threes allowed");
    expect(rankText({ ...d, rank: 3 }, "3PM")).toBe("3rd-fewest threes allowed");
    expect(rankText({ ...d, rank: 28 }, "AST")).toBe("3rd-most assists allowed");
    expect(rankText({ ...d, rank: 21 }, "AST")).toBe("10th-most assists allowed");
    expect(rankText({ ...d, rank: 30 }, "REC_YDS_TE")).toBe("most receiving yds allowed to TEs");
  });
  it("percent wording", async () => {
    const { vsLeagueText } = await import("./defense");
    expect([vsLeagueText(7.4), vsLeagueText(-13.2), vsLeagueText(-0.3)]).toEqual(["+7%", "−13%", "avg"]);
  });
});

describe("on the real season data", () => {
  const live = loadNbaLogs(readFileSync("data/live/nba_game_logs.csv", "utf8"));
  const t = computeDefense("NBA", live);
  it("covers all 30 NBA teams, ranks 1..30", () => {
    expect(t.size).toBe(30);
    expect([...t.values()].map((m) => m.get("REB")!.rank).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });
  it("points allowed across the league equal points scored (every point is someone's allowed point)", () => {
    const allowed = [...t.values()].reduce((a, m) => a + m.get("PTS")!.perGame * m.get("PTS")!.games, 0);
    const scored = live.filter((r) => r.status === "PLAYED").reduce((a, r) => a + Number(r.pts ?? 0), 0);
    expect(allowed).toBeCloseTo(scored, 0);
  });
  it("NFL: catches allowed are split by position and add up to the total", () => {
    const nfl = loadNflLogs(readFileSync("data/live/nfl_game_logs.csv", "utf8")) as NflLogRow[];
    const d = computeDefense("NFL", nfl);
    expect(d.size).toBe(32);
    for (const m of d.values()) {
      const parts = m.get("REC_WR")!.perGame + m.get("REC_TE")!.perGame + m.get("REC_RB")!.perGame;
      expect(parts).toBeLessThanOrEqual(m.get("REC")!.perGame + 1e-9);
      expect(parts).toBeGreaterThan(m.get("REC")!.perGame * 0.9);
    }
    expect(defenseKeyFor("REC_YDS", "TE")).toBe("REC_YDS_TE");
    expect(defenseKeyFor("REC", "FB")).toBe("REC_RB");
    expect(defenseKeyFor("PASS_YDS", "QB")).toBe("PASS_YDS");
  });
});
