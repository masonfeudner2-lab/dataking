// Player-specific hit rate for one line: the chance this player clears (Yes) or stays under (No) the
// line in his next game, from his own games rather than from a group of similar records.
//
//   1. Expected value tonight: his recent-weighted average (recent games count more). In the NBA it's
//      per minute × the minutes he's been playing lately, so a role change shows up quickly.
//   2. Opponent: nudged by how much tonight's opponent gives up in that stat vs league average.
//   3. Spread: how much his games bounce around, from his own results.
//   4. A count distribution (negative binomial; Poisson when results barely vary) turns 1–3 into a %.
//   5. Blended with his actual record at that line, so a model miss can't run away from reality.
// The settings below were chosen by checking past games (scripts/backtest-model.ts).
import type { NbaLogRow, NflLogRow, Sport } from "./schema";
import { STAT_FIELD, type StatCode } from "./config";

export interface ModelSettings {
  halfLifeGames: number;
  minutesWindow: number;
  opponentWeight: number;
  modelWeight: number;
  recordPrior: number;
  /** Widen the spread by this factor (small samples understate how much results bounce around). */
  varianceScale: number;
}

export const MODEL: ModelSettings = {
  /** Recency: a game this many games back counts half as much as the latest. */
  halfLifeGames: 10,
  /** Minutes to expect tonight (NBA): average of his last N games. 0 = off: in testing, minutes made it slightly worse. */
  minutesWindow: 0,
  /** Share of the opponent's % vs league average applied to his expected value (tested: 0.5 beat 0 and 1.0). */
  opponentWeight: 0.5,
  /** Weight of the distribution estimate vs his actual record at that line (tested: blending didn't help). */
  modelWeight: 1,
  /** His record is shrunk toward the model by this many "virtual games" (only used when blending). */
  recordPrior: 8,
  varianceScale: 1,
};

/**
 * Per-sport spread widening, chosen by checking past games: NFL players have ~12 games, so their own
 * spread understates how much they bounce around (x2 fixed most of the over-confidence); NBA x1.2.
 */
export const VARIANCE_BY_SPORT: Record<Sport, number> = { NBA: 1.2, NFL: 2 };

type Row = NbaLogRow | NflLogRow;

// ---------- distribution helpers ----------
function lgamma(x: number): number {
  // Lanczos approximation
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** P(X ≤ k) for a count with this mean and variance: negative binomial, or Poisson when var ≤ mean. */
export function countCdf(k: number, mean: number, variance: number): number {
  if (k < 0) return 0;
  const mu = Math.max(mean, 1e-6);
  let sum = 0;
  if (variance <= mu * 1.0001) {
    // Poisson
    let p = Math.exp(-mu);
    for (let i = 0; i <= k; i++) {
      if (i > 0) p *= mu / i;
      sum += p;
    }
  } else {
    const r = (mu * mu) / (variance - mu);
    const q = r / (r + mu); // success prob
    const base = r * Math.log(q);
    for (let i = 0; i <= k; i++) {
      sum += Math.exp(lgamma(i + r) - lgamma(r) - lgamma(i + 1) + base + i * Math.log(1 - q));
    }
  }
  return Math.min(1, Math.max(0, sum));
}

// ---------- the estimate ----------
export interface PlayerGameStat {
  value: number;
  minutes: number | null;
}

export interface ModelInputs {
  sport: Sport;
  /** His games, newest first (played games with this stat recorded). */
  games: PlayerGameStat[];
  line: number;
  side: "Yes" | "No";
  /** Opponent's % vs league average in this stat (e.g. +8 = gives up 8% more), if known. */
  oppVsLeague?: number | null;
  /** Override the settings (used when testing). */
  settings?: Partial<ModelSettings>;
}

export interface ModelEstimate {
  /** 0..1 */
  rate: number;
  /** Expected value tonight. */
  expected: number;
  /** The distribution part alone, before blending with his record. */
  distribution: number;
  /** His actual record at this line (all games, this side). */
  record: [hits: number, games: number];
}

export function estimateLine(x: ModelInputs): ModelEstimate | null {
  const S = { ...MODEL, varianceScale: VARIANCE_BY_SPORT[x.sport], ...x.settings };
  const g = x.games;
  if (!g.length) return null;
  const w = g.map((_, i) => Math.pow(0.5, i / S.halfLifeGames));
  const wsum = w.reduce((a, b) => a + b, 0);

  // 1. expected value (NBA: per minute × recent minutes)
  let adjusted: number[];
  const mins = g.map((r) => r.minutes);
  if (x.sport === "NBA" && S.minutesWindow > 0 && mins.every((m) => m !== null && m > 0)) {
    const recentMin = mins.slice(0, S.minutesWindow).reduce((a: number, b) => a + (b ?? 0), 0) / Math.min(S.minutesWindow, mins.length);
    adjusted = g.map((r) => (r.value / (r.minutes as number)) * recentMin);
  } else adjusted = g.map((r) => r.value);
  let mean = adjusted.reduce((a, v, i) => a + v * w[i], 0) / wsum;
  const variance0 = adjusted.reduce((a, v, i) => a + w[i] * (v - mean) ** 2, 0) / wsum;

  // 2. opponent
  if (x.oppVsLeague !== null && x.oppVsLeague !== undefined) mean *= 1 + (S.opponentWeight * x.oppVsLeague) / 100;

  // 3. spread: his own, but never tighter than a Poisson count would allow
  const variance = Math.max(variance0 * S.varianceScale, mean * 1.0001);

  // 4. distribution → % for this line ("15+" means at least 15)
  const pAtLeast = 1 - countCdf(Math.ceil(x.line) - 1, mean, variance);
  const distribution = x.side === "Yes" ? pAtLeast : 1 - pAtLeast;

  // 5. blend with his actual record (shrunk toward the distribution, so a short record can't dominate)
  const hits = g.filter((r) => (x.side === "Yes" ? r.value >= x.line : r.value < x.line)).length;
  const record = (hits + S.recordPrior * distribution) / (g.length + S.recordPrior);
  const rate = S.modelWeight * distribution + (1 - S.modelWeight) * record;
  return { rate: Math.min(0.995, Math.max(0.005, rate)), expected: mean, distribution, record: [hits, g.length] };
}

/** His played games with this stat, newest first, from game logs (optionally only before a date). */
export function playerGames(rows: Row[], playerId: string, stat: StatCode, before?: string): PlayerGameStat[] {
  const field = STAT_FIELD[stat];
  return rows
    .filter((r) => r.player_id === playerId && r.status === "PLAYED" && (!before || r.game_date < before))
    .sort((a, b) => b.game_date.localeCompare(a.game_date))
    .map((r) => {
      const v = (r as unknown as Record<string, number | null>)[field];
      const m = "minutes" in r ? (r as NbaLogRow).minutes : null;
      return v === null || v === undefined || Number.isNaN(Number(v)) ? null : { value: Number(v), minutes: m === null || m === undefined ? null : Number(m) };
    })
    .filter((x): x is PlayerGameStat => x !== null);
}


// ---------- honest display: what lines at this estimate actually hit ----------
/** Edges of the estimate bands used to check the model against past games. */
export const MODEL_BANDS = [0, 0.6, 0.7, 0.75, 0.8, 0.85, 0.875, 0.9, 0.925, 0.95, 0.975, 1.01];

export interface ModelCalibration {
  /** For each band: replayed lines, and how many came through. */
  n: number[];
  hit: number[];
  /** What each band actually hit, smoothed so a higher estimate never shows a lower %. */
  rate: (number | null)[];
}

export const bandOf = (raw: number) => {
  for (let i = MODEL_BANDS.length - 2; i >= 0; i--) if (raw >= MODEL_BANDS[i]) return i;
  return 0;
};

/** Pool-adjacent-violators: weighted, non-decreasing rates by band (bands without data stay null). */
export function smoothBands(n: number[], hit: number[]): (number | null)[] {
  const blocks: { start: number; end: number; n: number; hit: number }[] = [];
  n.forEach((cnt, i) => {
    if (!cnt) return;
    blocks.push({ start: i, end: i, n: cnt, hit: hit[i] });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1], a = blocks[blocks.length - 2];
      if (a.hit / a.n <= b.hit / b.n) break;
      blocks.splice(blocks.length - 2, 2, { start: a.start, end: b.end, n: a.n + b.n, hit: a.hit + b.hit });
    }
  });
  const out: (number | null)[] = n.map(() => null);
  for (const b of blocks) for (let i = b.start; i <= b.end; i++) if (n[i]) out[i] = b.hit / b.n;
  return out;
}

/** The % to show for a model estimate: what lines in its band actually hit this season (or the estimate itself). */
export function displayRate(cal: ModelCalibration | null | undefined, raw: number): number {
  const b = bandOf(raw);
  const r = cal?.rate[b];
  return r === null || r === undefined || (cal?.n[b] ?? 0) < 50 ? raw : r;
}
