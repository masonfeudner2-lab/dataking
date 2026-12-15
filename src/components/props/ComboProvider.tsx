"use client";

// The combo builder's state, shared by every hit-rate page: the combo in progress and tracked combos.
// Saved on this device (localStorage); when sync is on, also saved online under your sync code so
// it follows you between phone and computer (the online copy wins when a page loads).
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { cleanDoc, cleanLeg, emptyDoc, legId, MAX_LEGS, type ComboDoc, type ComboLeg } from "@/lib/props/combo";
import { syncCode } from "./watchStorage";

const KEY = "dk:combo:v1";

export type LegInput = Omit<ComboLeg, "id" | "addedUtc">;

interface ComboCtx {
  doc: ComboDoc;
  ready: boolean;
  synced: boolean;
  /** Last sync problem, shown in the bar. */
  problem: string;
  has: (l: LegInput) => boolean;
  toggle: (l: LegInput) => void;
  remove: (id: string) => void;
  clear: () => void;
  /** Moves the combo in progress to "My combos". Returns its id. */
  track: () => string | null;
  deleteTracked: (id: string) => void;
}

const Ctx = createContext<ComboCtx | null>(null);

export function useCombo(): ComboCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCombo outside ComboProvider");
  return c;
}

function readLocal(): ComboDoc {
  try {
    return cleanDoc(JSON.parse(localStorage.getItem(KEY) || "null"));
  } catch {
    return emptyDoc();
  }
}
function writeLocal(d: ComboDoc) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* private mode / full: the builder still works for this visit */
  }
}

async function callServer(body: Record<string, unknown>): Promise<{ ok: boolean; doc?: ComboDoc | null; message?: string }> {
  try {
    const res = await fetch("/api/combo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) ?? { ok: false };
  } catch {
    return { ok: false, message: "Couldn't reach the site." };
  }
}

export function ComboProvider({ children }: { children: React.ReactNode }) {
  const [doc, setDoc] = useState<ComboDoc>(emptyDoc);
  const [ready, setReady] = useState(false);
  const [synced, setSynced] = useState(false);
  const [problem, setProblem] = useState("");
  const pushing = useRef(Promise.resolve());

  useEffect(() => {
    const local = readLocal();
    setDoc(local);
    setReady(true);
    if (!syncCode()) return;
    setSynced(true);
    callServer({ action: "get" }).then((r) => {
      if (!r.ok) return setProblem(r.message ?? "Couldn't load your synced combo; using this device's copy.");
      if (r.doc) {
        setDoc(r.doc);
        writeLocal(r.doc);
      } else if (local.current.length || local.tracked.length) {
        callServer({ action: "set", doc: local }); // first sync from this device
      }
    });
  }, []);

  const save = useCallback(
    (next: ComboDoc) => {
      next.updatedUtc = new Date().toISOString();
      setDoc(next);
      writeLocal(next);
      if (!synced) return;
      // keep saves in order so a slow request can't overwrite a newer one
      pushing.current = pushing.current.then(async () => {
        const r = await callServer({ action: "set", doc: next });
        setProblem(r.ok ? "" : (r.message ?? "Couldn't sync this change; it's saved on this device."));
      });
    },
    [synced],
  );

  const idOf = (l: LegInput) => legId(l);
  const value: ComboCtx = {
    doc,
    ready,
    synced,
    problem,
    has: (l) => doc.current.some((x) => x.id === idOf(l)),
    toggle: (l) => {
      const id = idOf(l);
      if (doc.current.some((x) => x.id === id)) return save({ ...doc, current: doc.current.filter((x) => x.id !== id) });
      if (doc.current.length >= MAX_LEGS) return setProblem(`A combo can hold up to ${MAX_LEGS} legs.`);
      const leg = cleanLeg({ ...l, addedUtc: new Date().toISOString() });
      if (leg) save({ ...doc, current: [...doc.current, leg] });
    },
    remove: (id) => save({ ...doc, current: doc.current.filter((x) => x.id !== id) }),
    clear: () => save({ ...doc, current: [] }),
    track: () => {
      if (!doc.current.length) return null;
      const id = `c-${Date.now().toString(36)}`;
      save({ ...doc, current: [], tracked: [{ id, createdUtc: new Date().toISOString(), legs: doc.current }, ...doc.tracked] });
      return id;
    },
    deleteTracked: (id) => save({ ...doc, tracked: doc.tracked.filter((t) => t.id !== id) }),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
