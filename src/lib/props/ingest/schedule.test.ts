import { describe, expect, it } from "vitest";
import { parseNbaSchedule } from "./schedule";

// Trimmed to the fields we read, in ESPN's scoreboard shape.
const ev = (id: string, date: string, away: string, home: string, status = "STATUS_SCHEDULED", stype = 2) => ({
  id, date, season: { type: stype }, status: { type: { name: status } },
  competitions: [{ competitors: [{ homeAway: "home", team: { abbreviation: home } }, { homeAway: "away", team: { abbreviation: away } }] }],
});

describe("tonight's schedule from the ESPN scoreboard", () => {
  it("lists the night's games in tip-off order with stored team codes", () => {
    const s = parseNbaSchedule({ events: [
      ev("2", "2026-12-08T03:00Z", "GS", "LAL"),
      ev("1", "2026-12-08T00:00Z", "PHX", "HOU"),
      ev("3", "2026-12-08T01:00Z", "NY", "BOS", "STATUS_POSTPONED"),
      ev("4", "2026-12-08T01:00Z", "EAST", "WEST", "STATUS_SCHEDULED", 4),
    ] }, "2026-12-07", new Date("2026-12-07T12:00:00Z"));
    expect(s.date).toBe("2026-12-07");
    expect(s.games.map((g) => `${g.away}@${g.home}`)).toEqual(["PHX@HOU", "GS@LAL"]);
  });
  it("handles an empty or broken response", () => {
    expect(parseNbaSchedule(null, "2026-12-07", new Date()).games).toEqual([]);
    expect(parseNbaSchedule({ events: [{ id: "x" }] }, "2026-12-07", new Date()).games).toEqual([]);
  });
});

describe("NFL week schedule", () => {
  it("keeps the week number and every game of the week", async () => {
    const { parseSchedule } = await import("./schedule");
    const s = parseSchedule({ week: { number: 14 }, events: [ev("9", "2026-12-11T01:15Z", "DAL", "DET"), ev("8", "2026-12-13T18:00Z", "KC", "BUF")] }, "2026-12-08", new Date());
    expect(s.week).toBe(14);
    expect(s.games.map((g) => `${g.away}@${g.home}`)).toEqual(["DAL@DET", "KC@BUF"]);
  });
  it("saves through the update job with a fake network", async () => {
    const { updateNflSchedule } = await import("./update");
    const { LiveStore } = await import("./files");
    const { mkdtempSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const store = new LiveStore(mkdtempSync(join(tmpdir(), "dk-")));
    const ok = await updateNflSchedule(store, new Date("2026-12-08T15:00:00Z"), {
      fetchAll: async (urls: string[]) => urls.map((url) => ({ url, ok: true, code: 200, body: { week: { number: 14 }, events: [ev("8", "2026-12-13T18:00Z", "KC", "BUF")] } as never })),
    } as never);
    expect(ok).toBe(true);
    expect(store.readNflSchedule()?.games[0]).toMatchObject({ away: "KC", home: "BUF" });
  });
});
