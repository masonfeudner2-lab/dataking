import { describe, expect, it } from "vitest";
import { encodeWatchChunks, parseWatchCookie, parseWatchCookies, watchCookieNames, watchCookieStrings, WATCH_MAX } from "./watchCookie";
import type { WatchInput } from "./watchlist";

// Rebuild what a browser would send back from the strings we write.
function roundTrip(list: WatchInput[]) {
  const jar = new Map<string, string>();
  for (const s of watchCookieStrings(list)) {
    const [pair, ...attrs] = s.split("; ");
    const i = pair.indexOf("=");
    if (attrs.includes("max-age=0")) jar.delete(pair.slice(0, i));
    else jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
  return { jar, list: parseWatchCookies((n) => jar.get(n)) };
}

const many = (n: number): WatchInput[] =>
  Array.from({ length: n }, (_, i) => ({ sport: "NBA", player: `Shai Gilgeous-Alexander ${i}`, team: "OKC", stat: "PTS", line: 25 + (i % 10) }));

describe("watchlist cookies", () => {
  it("keeps players and lines exactly, including tricky names", () => {
    const list: WatchInput[] = [
      { sport: "NBA", player: "De'Aaron Fox", team: "SA", stat: null, line: null },
      { sport: "NBA", player: "Nikola Jokić", team: "DEN", stat: "REB", line: 10 },
      { sport: "NFL", player: "Amon-Ra St. Brown", team: "DET", stat: "REC_YDS", line: 70 },
      { sport: "NFL", player: "Ja'Marr Chase | ^ & test", team: "CIN", stat: "REC", line: "6" },
    ];
    expect(roundTrip(list).list).toEqual([
      { sport: "NBA", player: "De'Aaron Fox", team: "SA", stat: null, line: null, notes: null },
      { sport: "NBA", player: "Nikola Jokić", team: "DEN", stat: "REB", line: "10", notes: null },
      { sport: "NFL", player: "Amon-Ra St. Brown", team: "DET", stat: "REC_YDS", line: "70", notes: null },
      { sport: "NFL", player: "Ja'Marr Chase | ^ & test", team: "CIN", stat: "REC", line: "6", notes: null },
    ]);
  });

  it(`holds ${WATCH_MAX} props, every cookie under the browser's size limit`, () => {
    const { jar, list } = roundTrip(many(WATCH_MAX));
    expect(list).toHaveLength(WATCH_MAX);
    for (const [name, value] of jar) expect(`${name}=${value}`.length).toBeLessThan(4000);
    expect(jar.size).toBeGreaterThan(1);
  });

  it("refuses to go over the limit instead of saving a broken list", () => {
    expect(() => encodeWatchChunks(many(WATCH_MAX + 1))).toThrow("full");
  });

  it("removing props clears the cookies no longer needed", () => {
    const big = roundTrip(many(120));
    expect(big.jar.size).toBeGreaterThan(1);
    const small = roundTrip(many(3));
    expect(small.jar.size).toBe(1);
    expect(small.list).toHaveLength(3);
  });

  it("reads lists saved in the old format, so nothing is lost", () => {
    const old = encodeURIComponent(JSON.stringify([{ sport: "NBA", player: "Stephen Curry", team: "GS", stat: "PTS", line: 25 }]));
    expect(parseWatchCookie(old)).toEqual([{ sport: "NBA", player: "Stephen Curry", team: "GS", stat: "PTS", line: 25 }]);
    expect(parseWatchCookies((n) => (n === watchCookieNames()[0] ? old : undefined))).toHaveLength(1);
  });

  it("ignores junk", () => {
    expect(parseWatchCookie("%5Bnot json")).toEqual([]);
    expect(parseWatchCookie("|||")).toEqual([]);
    expect(parseWatchCookie(undefined)).toEqual([]);
  });
});
