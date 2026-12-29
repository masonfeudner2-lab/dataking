import { describe, expect, it } from "vitest";
import { countCdf, displayRate, estimateLine, smoothBands, type PlayerGameStat } from "./model";

const g = (vals: number[], minutes = 30): PlayerGameStat[] => vals.map((value) => ({ value, minutes }));

describe("count distribution", () => {
  it("Poisson and negative binomial add up sensibly", () => {
    expect(countCdf(-1, 3, 3)).toBe(0);
    expect(countCdf(100, 3, 3)).toBeCloseTo(1, 6);
    expect(countCdf(0, 2, 2)).toBeCloseTo(Math.exp(-2), 6); // Poisson P(0)
    expect(countCdf(3, 5, 15)).toBeGreaterThan(countCdf(3, 5, 5)); // wider spread puts more weight low
    for (let k = 1; k < 20; k++) expect(countCdf(k, 8, 20)).toBeGreaterThanOrEqual(countCdf(k - 1, 8, 20));
  });
});

describe("player-specific estimate", () => {
  const steady = g([8, 9, 7, 8, 9, 8, 7, 9, 8, 8, 9, 7]);
  it("Yes and No add up to 100% (before honest-display correction)", () => {
    const y = estimateLine({ sport: "NBA", games: steady, line: 8, side: "Yes" })!;
    const n = estimateLine({ sport: "NBA", games: steady, line: 8, side: "No" })!;
    expect(y.distribution + n.distribution).toBeCloseTo(1, 6);
  });
  it("higher lines are harder to clear", () => {
    const at = (line: number) => estimateLine({ sport: "NBA", games: steady, line, side: "Yes" })!.rate;
    expect(at(4)).toBeGreaterThan(at(8));
    expect(at(8)).toBeGreaterThan(at(12));
  });
  it("a generous opponent raises a Yes and lowers a No", () => {
    const base = estimateLine({ sport: "NBA", games: steady, line: 9, side: "Yes" })!.rate;
    expect(estimateLine({ sport: "NBA", games: steady, line: 9, side: "Yes", oppVsLeague: 10 })!.rate).toBeGreaterThan(base);
    expect(estimateLine({ sport: "NBA", games: steady, line: 9, side: "No", oppVsLeague: 10 })!.rate).toBeLessThan(1 - base + 1e-9);
  });
  it("recent games count more", () => {
    const risingRecent = g([14, 13, 14, 12, 6, 5, 6, 5, 6, 5, 6, 5]); // newest first
    const fallingRecent = [...risingRecent].reverse();
    const r = (games: PlayerGameStat[]) => estimateLine({ sport: "NBA", games, line: 10, side: "Yes" })!.rate;
    expect(r(risingRecent)).toBeGreaterThan(r(fallingRecent));
  });
  it("a jumpier player is less certain at the same average", () => {
    const jumpy = g([2, 14, 3, 13, 4, 12, 2, 14, 3, 13, 4, 12]);
    const r = (games: PlayerGameStat[]) => estimateLine({ sport: "NBA", games, line: 5, side: "Yes" })!.rate;
    expect(r(steady)).toBeGreaterThan(r(jumpy));
  });
});

describe("honest display", () => {
  it("smoothing keeps higher estimates from showing a lower %", () => {
    const rates = smoothBands([0, 100, 100, 100], [0, 80, 90, 85]);
    expect(rates[0]).toBeNull();
    expect(rates[1]).toBeCloseTo(0.8);
    expect(rates[2]).toBeCloseTo(0.875);
    expect(rates[3]).toBeCloseTo(0.875);
  });
  it("uses the band's real result when there's enough history, else the estimate", () => {
    const cal = { n: Array(11).fill(0), hit: Array(11).fill(0), rate: Array(11).fill(null) as (number | null)[] };
    cal.n[9] = 200; cal.hit[9] = 170; cal.rate[9] = 0.85; // the 0.95–0.975 band
    expect(displayRate(cal, 0.96)).toBeCloseTo(0.85);
    expect(displayRate(cal, 0.7)).toBeCloseTo(0.7);
    expect(displayRate(null, 0.7)).toBeCloseTo(0.7);
  });
});
