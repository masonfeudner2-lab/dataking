import { NextResponse } from "next/server";
import { cleanDoc, type ComboDoc } from "@/lib/props/combo";
import { looksLikeSyncCode, normalizeSyncCode, SYNC_COOKIE } from "@/lib/props/sync";
import { getSyncStore, loadDoc, loadSynced, saveDoc } from "@/lib/props/syncStore";

// POST /api/combo  { action: "get" } | { action: "set", doc }
// The combo builder's online copy, under this device's sync code (same code as the watchlist).
const fail = (code: string, message: string, status: number) => NextResponse.json({ ok: false, code, message }, { status });

function syncCodeFrom(req: Request): string {
  const hit = (req.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(SYNC_COOKIE + "="));
  return normalizeSyncCode(hit ? decodeURIComponent(hit.slice(SYNC_COOKIE.length + 1)) : "");
}

export async function POST(req: Request) {
  const store = getSyncStore();
  if (!store) return fail("not_configured", "Sync isn't switched on for this site.", 503);
  const code = syncCodeFrom(req);
  if (!looksLikeSyncCode(code)) return fail("not_synced", "This device isn't syncing.", 400);
  let body: { action?: string; doc?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail("bad_request", "That request couldn't be read.", 400);
  }
  try {
    // Only codes that exist (created by "Turn on sync") can store a combo.
    if (!(await loadSynced(store, code))) return fail("unknown_code", "No synced list for this device's code.", 404);
    if (body.action === "get") {
      const doc = await loadDoc<ComboDoc>(store, "combo", code);
      return NextResponse.json({ ok: true, doc: doc ? cleanDoc(doc) : null });
    }
    if (body.action === "set") {
      const doc = cleanDoc(body.doc);
      doc.updatedUtc = new Date().toISOString();
      await saveDoc(store, "combo", code, doc);
      return NextResponse.json({ ok: true, doc });
    }
    return fail("bad_request", "Unknown action.", 400);
  } catch (err) {
    console.error("[combo sync]", err);
    return fail("store_error", "Couldn't reach the sync storage. Try again in a moment.", 502);
  }
}
