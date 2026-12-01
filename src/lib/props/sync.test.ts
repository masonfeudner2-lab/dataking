import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/watchlist/route";
import { applyChange, cleanList, looksLikeSyncCode, mergeLists, newSyncCode, normalizeSyncCode, SYNC_COOKIE } from "./sync";

const curry = { sport: "NBA", player: "Stephen Curry", team: "GS", stat: "PTS", line: "25" };
const jokic = { sport: "NBA", player: "Nikola Jokić", team: "DEN", stat: null, line: null };
const chase = { sport: "NFL", player: "Ja'Marr Chase", team: "CIN", stat: "REC_YDS", line: "70" };

describe("sync codes", () => {
  it("look like maple-river-tiger-42 and are forgiving to type", () => {
    let i = 0;
    const code = newSyncCode((max) => (i++ * 37) % max);
    expect(looksLikeSyncCode(code)).toBe(true);
    expect(normalizeSyncCode("  Maple River Tiger 42 ")).toBe("maple-river-tiger-42");
    expect(normalizeSyncCode("maple_river--tiger.42")).toBe("maple-river-tiger-42");
    expect(looksLikeSyncCode("maple-river-42")).toBe(false);
  });
});

describe("list changes", () => {
  it("merging keeps everything from both devices once", () => {
    expect(mergeLists([curry, jokic], [jokic, chase]).map((x) => x.player)).toEqual(["Stephen Curry", "Nikola Jokić", "Ja'Marr Chase"]);
  });
  it("add and remove", () => {
    const l = applyChange(cleanList([curry]), "add", chase);
    expect(l).toHaveLength(2);
    expect(applyChange(l, "remove", curry).map((x) => x.player)).toEqual(["Ja'Marr Chase"]);
    expect(applyChange(l, "add", curry)).toHaveLength(2); // no duplicates
  });
  it("drops junk entries", () => {
    expect(cleanList([null, { sport: "", player: "x" }, { sport: "nba", player: " Curry " }, 5])).toEqual([
      { sport: "NBA", player: "Curry", team: null, stat: null, line: null },
    ]);
  });
});

// The real route, with the in-memory store used outside production.
const post = (body: unknown, cookie = "", ip = "1.2.3.4") =>
  POST(new Request("http://x/api/watchlist", { method: "POST", headers: { cookie, "x-forwarded-for": ip }, body: JSON.stringify(body) }));
const codeFrom = (res: Response) => /props_sync=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1] ?? "";

describe("syncing two devices through the server", () => {
  it("desktop turns sync on, phone joins with the code, both see one list", async () => {
    const created = await post({ action: "create", list: [curry] });
    const c = await created.json();
    expect(c.ok).toBe(true);
    expect(looksLikeSyncCode(c.code)).toBe(true);
    expect(codeFrom(created)).toBe(c.code);

    // phone already had one prop of its own; joining keeps both
    const joined = await (await post({ action: "join", code: c.code.toUpperCase().replace(/-/g, " "), list: [chase] })).json();
    expect(joined.list.map((x: { player: string }) => x.player)).toEqual(["Stephen Curry", "Ja'Marr Chase"]);

    // a change on the phone is visible to the desktop
    const cookie = `${SYNC_COOKIE}=${c.code}`;
    const added = await (await post({ action: "add", entry: jokic }, cookie)).json();
    expect(added.list).toHaveLength(3);
    const removed = await (await post({ action: "remove", entry: curry }, cookie)).json();
    expect(removed.list.map((x: { player: string }) => x.player)).toEqual(["Ja'Marr Chase", "Nikola Jokić"]);
  });

  it("a wrong code finds nothing, and repeated guessing is slowed down", async () => {
    const r = await post({ action: "join", code: "nope-nope-nope-11", list: [] }, "", "9.9.9.9");
    expect(r.status).toBe(404);
    for (let i = 0; i < 10; i++) await post({ action: "join", code: "nope-nope-nope-11", list: [] }, "", "9.9.9.9");
    expect((await post({ action: "join", code: "nope-nope-nope-11", list: [] }, "", "9.9.9.9")).status).toBe(429);
  });

  it("changes need this device's code", async () => {
    expect((await post({ action: "add", entry: curry })).status).toBe(400);
  });
});
