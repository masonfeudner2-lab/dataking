import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { applyChange, cleanList, looksLikeSyncCode, mergeLists, newSyncCode, normalizeSyncCode, SYNC_COOKIE } from "@/lib/props/sync";
import { getSyncStore, loadSynced, saveSynced } from "@/lib/props/syncStore";
import type { WatchInput } from "@/lib/props/watchlist";

// POST /api/watchlist
//   { action: "create", list }        -> new sync code, saves this device's list online
//   { action: "join", code, list }    -> merges this device's list into the one saved under that code
//   { action: "add" | "remove", entry } -> one change to the synced list (code comes from this device's cookie)
// Every success returns the full list so the device can keep its own copy up to date.

const YEAR = 60 * 60 * 24 * 365;
const fail = (code: string, message: string, status: number) => NextResponse.json({ ok: false, code, message }, { status });

function withCode(res: NextResponse, code: string) {
  res.cookies.set(SYNC_COOKIE, code, { path: "/", maxAge: YEAR, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  return res;
}

function cookieValue(req: Request, name: string): string {
  const hit = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(name + "="));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : "";
}

// Slow down anyone guessing codes: 10 wrong codes per 10 minutes per address (per server instance).
const misses = new Map<string, { n: number; until: number }>();
function tooManyMisses(ip: string) {
  const m = misses.get(ip);
  return !!m && m.until > Date.now() && m.n >= 10;
}
function noteMiss(ip: string) {
  const m = misses.get(ip);
  if (!m || m.until < Date.now()) misses.set(ip, { n: 1, until: Date.now() + 10 * 60_000 });
  else m.n++;
}

export async function POST(req: Request) {
  const store = getSyncStore();
  if (!store) return fail("not_configured", "Sync isn't switched on yet: the site has no storage connected.", 503);

  let body: { action?: string; code?: string; list?: unknown; entry?: WatchInput };
  try {
    body = await req.json();
  } catch {
    return fail("bad_request", "That request couldn't be read.", 400);
  }

  try {
    if (body.action === "create") {
      const list = cleanList(body.list);
      for (let i = 0; i < 5; i++) {
        const code = newSyncCode(randomInt);
        if (await saveSynced(store, code, list, true)) return withCode(NextResponse.json({ ok: true, code, list }), code);
      }
      return fail("failed", "Couldn't create a code. Try again.", 500);
    }

    if (body.action === "join") {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
      if (tooManyMisses(ip)) return fail("rate_limited", "Too many wrong codes. Wait a few minutes and try again.", 429);
      const code = normalizeSyncCode(body.code ?? "");
      const saved = looksLikeSyncCode(code) ? await loadSynced(store, code) : null;
      if (!saved) {
        noteMiss(ip);
        return fail("unknown_code", "No list found for that code. Check the spelling (e.g. maple-river-tiger-42).", 404);
      }
      const list = mergeLists(saved.list, cleanList(body.list));
      await saveSynced(store, code, list);
      return withCode(NextResponse.json({ ok: true, code, list }), code);
    }

    if (body.action === "add" || body.action === "remove") {
      const code = normalizeSyncCode(cookieValue(req, SYNC_COOKIE));
      if (!looksLikeSyncCode(code)) return fail("not_synced", "This device isn't syncing.", 400);
      const saved = await loadSynced(store, code);
      if (!saved) return fail("unknown_code", "The synced list for this device's code wasn't found.", 404);
      const list = applyChange(saved.list, body.action, body.entry as WatchInput);
      await saveSynced(store, code, list);
      return NextResponse.json({ ok: true, code, list });
    }

    return fail("bad_request", "Unknown action.", 400);
  } catch (err) {
    console.error("[watchlist sync]", err);
    return fail("store_error", "Couldn't reach the sync storage. Try again in a moment.", 502);
  }
}
