// Server-side entry point for the hit-rate pages: reads the watchlist, returns the dataset.
// With sync on (a sync code saved on this device), the online list is the source of truth;
// if it can't be reached, the copy saved on this device is used instead.
import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { getDataset } from "./store";
import { looksLikeSyncCode, normalizeSyncCode, SYNC_COOKIE } from "./sync";
import { getSyncStore, loadSynced } from "./syncStore";
import { parseWatchCookies } from "./watchCookie";
import { toWatchEntries, type WatchInput } from "./watchlist";

export interface SyncStatus {
  /** Storage is connected, so sync can be turned on. */
  available: boolean;
  /** This device's sync code, when syncing. */
  code: string | null;
  /** Syncing, but the online list couldn't be read: showing this device's copy. */
  problem: string | null;
}

// cache(): the layout and the page both call this; read the cookies and the database once per request.
export const loadProps = cache(async () => {
  const jar = await cookies();
  let watchInput: WatchInput[] = parseWatchCookies((name) => jar.get(name)?.value);
  const store = getSyncStore();
  const code = normalizeSyncCode(jar.get(SYNC_COOKIE)?.value ?? "");
  const sync: SyncStatus = { available: !!store, code: null, problem: null };
  if (looksLikeSyncCode(code)) {
    sync.code = code;
    if (!store) sync.problem = "Sync storage isn't connected right now. Showing the copy saved on this device.";
    else {
      try {
        const saved = await loadSynced(store, code);
        if (saved) watchInput = saved.list;
        else sync.problem = "No online list was found for this device's code. Showing the copy saved on this device.";
      } catch (err) {
        console.error("[watchlist sync] read failed", err);
        sync.problem = "Couldn't reach sync storage. Showing the copy saved on this device.";
      }
    }
  }
  const watch = toWatchEntries(watchInput);
  return { ds: getDataset(watch), watch, watchInput, sync };
});
