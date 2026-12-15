// Upcoming games for the picks pages, from the schedules the morning update saves.
// NBA: tonight's games (only trusted when the file is for today, ET). NFL: this week's games not yet final.
import { join } from "node:path";
import { LiveStore } from "./ingest/files";
import type { ScheduledGame } from "./ingest/schedule";
import type { Sport } from "./schema";
import { ymdInTz } from "./util";

export const ET = "America/New_York";
export const todayEt = () => ymdInTz(new Date(), ET);
/** The ET calendar date of a game (what combo legs are graded from). */
export const gameDateEt = (iso: string) => (iso && !Number.isNaN(Date.parse(iso)) ? ymdInTz(new Date(iso), ET) : todayEt());

export function upcomingGames(sport: Sport, now = Date.now()): { games: ScheduledGame[]; weekLabel: string } {
  const live = new LiveStore(join(process.cwd(), "data", "live"));
  if (sport === "NBA") {
    const sch = live.readNbaSchedule();
    return { games: sch && sch.date >= todayEt() ? sch.games : [], weekLabel: "" };
  }
  const sch = live.readNflSchedule();
  const cutoff = now - 5 * 3600_000; // keep games in progress
  const games = (sch?.games ?? []).filter((g) => !/FINAL/.test(g.status) && Date.parse(g.time) >= cutoff);
  return { games, weekLabel: sch?.week && games.length ? `Week ${sch.week}` : "" };
}
