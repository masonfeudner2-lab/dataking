"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { SyncStatus } from "@/lib/props/server";
import type { WatchInput } from "@/lib/props/watchlist";
import { callSync, readLocalList, saveLocalList, stopSyncHere } from "./watchStorage";

/** "Sync across devices": turn sync on (get a code), enter a code from another device, or stop on this device. */
export function SyncCard({ sync, list }: { sync: SyncStatus; list: WatchInput[] }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [mode, setMode] = useState<"idle" | "join">("idle");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [showCode, setShowCode] = useState(false);

  // While synced, keep this device's copy matching the online list (also picks up changes made elsewhere),
  // so it's current if sync is ever stopped here or the online list can't be reached.
  useEffect(() => {
    if (sync.code && !sync.problem) saveLocalList(list);
  }, [sync.code, sync.problem, list]);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg("");
    const r = await callSync(body);
    setBusy(false);
    if (!r.ok) return setMsg(r.message);
    setMode("idle");
    setShowCode(body.action === "create");
    start(() => router.refresh());
  };

  if (sync.code) {
    return (
      <div className="sync on" role="region" aria-label="Sync across devices">
        <p>
          <b>✓ Synced across your devices.</b> Changes here show up everywhere you&apos;ve entered your code.
        </p>
        {sync.problem && <p className="flag small">{sync.problem}</p>}
        {showCode ? (
          <p className="sync-code">
            Your code: <code>{sync.code}</code>
            <br />
            <span className="muted small">On your other devices: Hit rates → Sync across devices → I have a code. Keep it private: anyone with it can see and change your list.</span>
          </p>
        ) : null}
        <div className="sync-actions">
          <button type="button" className="linkbtn" onClick={() => setShowCode((v) => !v)}>
            {showCode ? "Hide code" : "Show my code"}
          </button>
          <button
            type="button"
            className="linkbtn"
            onClick={() => {
              if (!window.confirm("Stop syncing on this device? Your list stays saved online and on your other devices.")) return;
              stopSyncHere();
              start(() => router.refresh());
            }}
          >
            Stop syncing on this device
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="sync" role="region" aria-label="Sync across devices">
      <p>
        <b>Sync across devices.</b> Keep the same list on your phone and computer.
      </p>
      {!sync.available ? (
        <p className="muted small">Sync isn&apos;t switched on for this site yet (storage needs connecting in Vercel; see the README). Your list is saved on this device.</p>
      ) : mode === "join" ? (
        <form
          className="sync-join"
          onSubmit={(e) => {
            e.preventDefault();
            run({ action: "join", code, list: readLocalList() });
          }}
        >
          <label>
            <span className="small muted">Code from your other device</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="maple-river-tiger-42"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
            />
          </label>
          <button className="btn" type="submit" disabled={busy || !code.trim()}>
            {busy ? "Joining…" : "Join"}
          </button>
          <button className="btn ghost" type="button" onClick={() => setMode("idle")}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="sync-actions">
          <button className="btn" type="button" disabled={busy} onClick={() => run({ action: "create", list: readLocalList() })}>
            {busy ? "Turning on…" : "Turn on sync"}
          </button>
          <button className="btn ghost" type="button" onClick={() => setMode("join")}>
            I have a code
          </button>
        </div>
      )}
      {msg && <p className="flag small" role="alert">{msg}</p>}
    </div>
  );
}
