"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { sameWatch, WATCH_MAX } from "@/lib/props/watchCookie";
import type { WatchInput } from "@/lib/props/watchlist";
import { callSync, readLocalList, saveLocalList, syncCode } from "./watchStorage";

/** Adds or removes one watchlist entry (player, or player + stat + line). Synced online when sync is on. */
export function WatchButton({ entry, on, label, offLabel, className = "btn ghost" }: {
  entry: WatchInput; on: boolean; label: string; offLabel?: string; className?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const toggle = async () => {
    const cur = readLocalList();
    if (!on && cur.filter((w) => !sameWatch(w, entry)).length >= WATCH_MAX) {
      window.alert(`Your list is full (${WATCH_MAX} props). Remove a few to add more.`);
      return;
    }
    if (syncCode()) {
      // Synced: change the online list; the response refreshes this device's copy.
      const r = await callSync({ action: on ? "remove" : "add", entry });
      if (!r.ok) {
        window.alert(`${r.message} Your change wasn't saved.`);
        return;
      }
    } else {
      const next = on ? cur.filter((w) => !sameWatch(w, entry)) : [...cur.filter((w) => !sameWatch(w, entry)), entry];
      if (!saveLocalList(next)) {
        window.alert("Couldn't save that change on this device. Check that cookies are allowed for this site.");
        return;
      }
    }
    start(() => router.refresh());
  };

  return (
    <button type="button" className={className} aria-pressed={on} onClick={toggle} disabled={pending}>
      {on ? offLabel ?? "★ Watching" : label}
    </button>
  );
}
