"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { parseWatchCookies, sameWatch, watchCookieStrings, WATCH_MAX } from "@/lib/props/watchCookie";
import type { WatchInput } from "@/lib/props/watchlist";

function readList(): WatchInput[] {
  const jar = new Map(document.cookie.split("; ").map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)] as const));
  return parseWatchCookies((name) => jar.get(name));
}

/** Saves the list, then reads it back so a failed save is reported instead of silently lost. */
function saveList(list: WatchInput[]): boolean {
  for (const s of watchCookieStrings(list)) document.cookie = s;
  return readList().length === list.length;
}

/** Adds or removes one watchlist entry (player, or player + stat + line). */
export function WatchButton({ entry, on, label, offLabel, className = "btn ghost" }: {
  entry: WatchInput; on: boolean; label: string; offLabel?: string; className?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const toggle = () => {
    const cur = readList();
    const next = on ? cur.filter((w) => !sameWatch(w, entry)) : [...cur.filter((w) => !sameWatch(w, entry)), entry];
    if (next.length > WATCH_MAX) {
      window.alert(`Your list is full (${WATCH_MAX} props). Remove a few to add more.`);
      return;
    }
    if (!saveList(next)) {
      window.alert("Couldn't save that change on this device. Check that cookies are allowed for this site.");
      return;
    }
    start(() => router.refresh());
  };
  return (
    <button type="button" className={className} aria-pressed={on} onClick={toggle} disabled={pending}>
      {on ? offLabel ?? "★ Watching" : label}
    </button>
  );
}
