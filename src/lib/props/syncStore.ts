// Where synced watchlists are saved: a small Redis database (Upstash, added from Vercel's Storage tab).
// Vercel puts its address and key in environment variables; we never store them in code.
// Lists are filed under a hash of the sync code, so the database never holds the codes themselves.
import { createHash } from "node:crypto";
import type { WatchInput } from "./watchlist";

export interface SyncedList {
  list: WatchInput[];
  updatedAt: string;
}

interface Store {
  kind: "upstash" | "memory";
  get(key: string): Promise<string | null>;
  /** onlyIfNew: don't overwrite an existing key (used when creating a code). Returns false if it existed. */
  set(key: string, value: string, onlyIfNew?: boolean): Promise<boolean>;
}

function upstash(): Store | null {
  // Vercel's Upstash integration names these KV_REST_API_*; Upstash's own docs use UPSTASH_REDIS_REST_*.
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  const cmd = async (args: string[]) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as { result?: unknown; error?: string } | null;
    if (!res.ok || !data || data.error) throw new Error(`sync store: ${data?.error ?? res.status}`);
    return data.result;
  };
  return {
    kind: "upstash",
    get: async (key) => ((await cmd(["GET", key])) as string | null) ?? null,
    set: async (key, value, onlyIfNew) => (await cmd(onlyIfNew ? ["SET", key, value, "NX"] : ["SET", key, value])) === "OK",
  };
}

// Local development and tests only: an in-memory store, so sync can be tried without a database.
const g = globalThis as unknown as { __dkSyncMem?: Map<string, string> };
function memory(): Store {
  const m = (g.__dkSyncMem ??= new Map());
  return {
    kind: "memory",
    get: async (k) => m.get(k) ?? null,
    set: async (k, v, onlyIfNew) => {
      if (onlyIfNew && m.has(k)) return false;
      m.set(k, v);
      return true;
    },
  };
}

export function getSyncStore(): Store | null {
  return upstash() ?? (process.env.NODE_ENV === "production" ? null : memory());
}

const keyFor = (code: string) => "watch:v1:" + createHash("sha256").update(code).digest("hex");

export async function loadSynced(store: Store, code: string): Promise<SyncedList | null> {
  const raw = await store.get(keyFor(code));
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as SyncedList;
    return Array.isArray(v?.list) ? v : null;
  } catch {
    return null;
  }
}

export async function saveSynced(store: Store, code: string, list: WatchInput[], onlyIfNew = false): Promise<boolean> {
  return store.set(keyFor(code), JSON.stringify({ list, updatedAt: new Date().toISOString() } satisfies SyncedList), onlyIfNew);
}

// ---------- Other synced documents under the same private code (e.g. the combo builder) ----------
const docKey = (ns: string, code: string) => `${ns}:v1:` + createHash("sha256").update(code).digest("hex");

export async function loadDoc<T>(store: Store, ns: string, code: string): Promise<T | null> {
  const raw = await store.get(docKey(ns, code));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function saveDoc(store: Store, ns: string, code: string, value: unknown): Promise<void> {
  await store.set(docKey(ns, code), JSON.stringify(value));
}
