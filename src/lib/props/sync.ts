// Watchlist sync across devices: the list is saved online under a private sync code
// ("maple-river-tiger-42"). Pure helpers here (shared by the server and the browser);
// storage lives in syncStore.ts.
import { sameWatch, WATCH_MAX } from "./watchCookie";
import type { WatchInput } from "./watchlist";

export const SYNC_COOKIE = "props_sync";

const WORDS = (
  "amber apple arrow aspen atlas autumn badge bagel banjo basil beacon berry birch bison blaze bloom bluff bolt " +
  "brave breeze brick brook bronze cabin cactus camel canyon carbon cedar chalk cherry cider cinder citrus clover " +
  "cobalt comet copper coral cosmic cotton crane crater crisp crown crystal cypress daisy delta denim dune eagle " +
  "echo ember falcon fern fiesta flint fluent forest fossil fox frost galaxy garnet geyser ginger glacier globe " +
  "gold granite grape gravel harbor hazel hawk heron hickory honey husky indigo iris island ivory jade jasper " +
  "jungle juniper kayak kettle kiwi lagoon lantern lark laurel lava lemon lilac lime linen lotus lunar maple " +
  "marble meadow mesa mint mocha moose mosaic nectar nimbus north oak oasis ocean olive onyx orbit orchid otter " +
  "panda paper pearl pebble pepper pilot pine pixel plaza plum polar poppy prairie prism pumpkin quartz quill " +
  "rapid raven reef ridge river robin rocket ruby saddle saffron sage salmon sapphire sequoia shadow sierra silver " +
  "slate solar sonic sparrow spruce stone summit sunny swift tango teal thunder tiger timber topaz tulip tundra " +
  "valley velvet violet walnut willow winter yarrow zephyr zinc"
).split(" ");

/** A new private code: three words and a number, e.g. "maple-river-tiger-42". */
export function newSyncCode(randomInt: (max: number) => number): string {
  const w = () => WORDS[randomInt(WORDS.length)];
  return `${w()}-${w()}-${w()}-${10 + randomInt(90)}`;
}

/** Forgiving about how a code is typed: "Maple River Tiger 42" -> "maple-river-tiger-42". */
export function normalizeSyncCode(raw: string): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const looksLikeSyncCode = (code: string) => /^[a-z]+-[a-z]+-[a-z]+-\d{2}$/.test(code);

const str = (v: unknown, max: number) => (v === null || v === undefined ? "" : String(v)).trim().slice(0, max);

/** Only well-formed entries, trimmed, no duplicates, at most WATCH_MAX. */
export function cleanList(raw: unknown): WatchInput[] {
  if (!Array.isArray(raw)) return [];
  const out: WatchInput[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const sport = str((r as WatchInput).sport, 8).toUpperCase();
    const player = str((r as WatchInput).player, 80);
    if (!sport || !player) continue;
    const e: WatchInput = {
      sport,
      player,
      team: str((r as WatchInput).team, 8).toUpperCase() || null,
      stat: str((r as WatchInput).stat, 16).toUpperCase() || null,
      line: str((r as WatchInput).line, 8) || null,
    };
    if (!out.some((x) => sameWatch(x, e))) out.push(e);
    if (out.length >= WATCH_MAX) break;
  }
  return out;
}

/** Joining a code from a device that already has props: keep everything from both, online list first. */
export function mergeLists(online: WatchInput[], local: WatchInput[]): WatchInput[] {
  return cleanList([...online, ...local]);
}

export function applyChange(list: WatchInput[], op: "add" | "remove", entry: WatchInput): WatchInput[] {
  const [e] = cleanList([entry]);
  if (!e) return list;
  const rest = list.filter((x) => !sameWatch(x, e));
  return op === "add" ? cleanList([...rest, e]) : rest;
}
