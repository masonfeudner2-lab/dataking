// Watchlist ("My props") storage: cookies on this phone/browser, kept for a year and re-saved on
// every change. Nothing resets daily. The server reads them to pin and summarize your players.
//
// One cookie holds about 4 KB, which the old one-cookie JSON format filled at ~25 props (and then
// silently stopped saving). Now each prop is stored compactly ("NBA|Stephen%20Curry|GS|PTS|25")
// and the list is spread over up to WATCH_CHUNKS cookies: room for WATCH_MAX props.
import type { WatchInput } from "./watchlist";

export const WATCH_COOKIE = "props_watch";
export const WATCH_CHUNKS = 4;
export const WATCH_MAX = 250;
const CHUNK_BYTES = 3800; // stay safely under the ~4096-byte limit per cookie (name + value)
const MAX_AGE = 60 * 60 * 24 * 365;
const FIELD = "|"; // encodeURIComponent turns these two into %7C / %5E, so they never appear inside a field
const ENTRY = "^";

/** Cookie names in order: props_watch, props_watch_2, props_watch_3, props_watch_4. */
export const watchCookieNames = () => Array.from({ length: WATCH_CHUNKS }, (_, i) => (i ? `${WATCH_COOKIE}_${i + 1}` : WATCH_COOKIE));

const enc = (v: unknown) => encodeURIComponent(v === null || v === undefined ? "" : String(v));
const dec = (v: string) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return "";
  }
};

function encodeEntry(w: WatchInput): string {
  const fields = [w.sport, w.player, w.team, w.stat, w.line].map(enc);
  if (w.notes) fields.push(enc(w.notes));
  return fields.join(FIELD);
}

function decodeEntry(s: string): WatchInput | null {
  const [sport, player, team, stat, line, notes] = s.split(FIELD).map(dec);
  if (!sport || !player) return null;
  return { sport, player, team: team || null, stat: stat || null, line: line === "" || line === undefined ? null : line, notes: notes || null };
}

/** One cookie's value -> entries. Also reads the old JSON format, so existing lists carry over. */
export function parseWatchCookie(v: string | undefined): WatchInput[] {
  if (!v) return [];
  if (v.startsWith("%5B") || v.startsWith("[")) {
    try {
      const a = JSON.parse(decodeURIComponent(v));
      return Array.isArray(a) ? a.filter((x) => x && typeof x.sport === "string" && typeof x.player === "string") : [];
    } catch {
      return [];
    }
  }
  return v.split(ENTRY).map(decodeEntry).filter((x): x is WatchInput => x !== null);
}

/** The whole list, from all chunk cookies, in order. `get` looks up one cookie's value by name. */
export function parseWatchCookies(get: (name: string) => string | undefined): WatchInput[] {
  return watchCookieNames().flatMap((n) => parseWatchCookie(get(n))).slice(0, WATCH_MAX);
}

/** Splits the list into chunk values (whole entries only). Throws if it can't fit. */
export function encodeWatchChunks(list: WatchInput[]): string[] {
  if (list.length > WATCH_MAX) throw new Error("full");
  const chunks: string[] = [];
  let cur = "";
  for (const w of list) {
    const e = encodeEntry(w);
    const next = cur ? cur + ENTRY + e : e;
    if (`${WATCH_COOKIE}_${WATCH_CHUNKS}=`.length + next.length > CHUNK_BYTES && cur) {
      chunks.push(cur);
      cur = e;
    } else cur = next;
  }
  if (cur) chunks.push(cur);
  if (chunks.length > WATCH_CHUNKS) throw new Error("full");
  return chunks;
}

/** document.cookie strings that save the list (and clear any chunk it no longer needs). */
export function watchCookieStrings(list: WatchInput[]): string[] {
  const chunks = encodeWatchChunks(list);
  return watchCookieNames().map((name, i) =>
    chunks[i] ? `${name}=${chunks[i]}; path=/; max-age=${MAX_AGE}; samesite=lax` : `${name}=; path=/; max-age=0; samesite=lax`,
  );
}

export const sameWatch = (a: WatchInput, b: WatchInput) =>
  a.sport === b.sport && a.player === b.player && (a.team || "") === (b.team || "") && (a.stat || "") === (b.stat || "") &&
  String(a.line ?? "") === String(b.line ?? "");
