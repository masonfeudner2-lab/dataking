"use client";

// The browser side of the watchlist: this device's copy (cookies) and, when sync is on, the online list.
import { SYNC_COOKIE } from "@/lib/props/sync";
import { parseWatchCookies, watchCookieStrings } from "@/lib/props/watchCookie";
import type { WatchInput } from "@/lib/props/watchlist";

function cookieJar() {
  return new Map(document.cookie.split("; ").map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)] as const));
}

export function readLocalList(): WatchInput[] {
  const jar = cookieJar();
  return parseWatchCookies((name) => jar.get(name));
}

/** Saves this device's copy, then reads it back so a failed save is reported instead of silently lost. */
export function saveLocalList(list: WatchInput[]): boolean {
  for (const s of watchCookieStrings(list)) document.cookie = s;
  return readLocalList().length === list.length;
}

export function syncCode(): string | null {
  const v = cookieJar().get(SYNC_COOKIE);
  return v ? decodeURIComponent(v) : null;
}

export function stopSyncHere() {
  document.cookie = `${SYNC_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

export type SyncResult = { ok: true; code: string; list: WatchInput[] } | { ok: false; message: string };

export async function callSync(body: Record<string, unknown>): Promise<SyncResult> {
  try {
    const res = await fetch("/api/watchlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (!data) return { ok: false, message: "Couldn't reach the site. Check your connection and try again." };
    if (!data.ok) return { ok: false, message: data.message };
    saveLocalList(data.list); // keep this device's copy in step with the online list
    return data;
  } catch {
    return { ok: false, message: "Couldn't reach the site. Check your connection and try again." };
  }
}
