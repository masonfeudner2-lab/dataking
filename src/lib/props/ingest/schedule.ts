// Upcoming games, saved by the update job from ESPN's scoreboard, so "Tonight's picks" knows which
// matchups to show: tonight's NBA games, and this week's NFL games.

export interface ScheduledGame {
  id: string;
  /** ISO tip-off time */
  time: string;
  away: string; // team code as stored in the game logs, e.g. "PHX"
  home: string;
  status: string; // ESPN status name, e.g. STATUS_SCHEDULED, STATUS_IN_PROGRESS, STATUS_FINAL
}

export interface Schedule {
  /** NBA: the ET date these games are on. NFL: the ET date it was saved (games span the week). */
  date: string;
  /** NFL week number, when known. */
  week?: number;
  updatedUtc: string;
  games: ScheduledGame[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseSchedule(body: any, date: string, now: Date): Schedule {
  const games: ScheduledGame[] = [];
  for (const ev of body?.events ?? []) {
    const stype = ev.season?.type ?? 2;
    if (stype === 1 || stype === 4) continue; // preseason / All-Star
    const comp = ev.competitions?.[0];
    const side: Record<string, string> = {};
    for (const c of comp?.competitors ?? []) if (c?.homeAway && c?.team?.abbreviation) side[c.homeAway] = String(c.team.abbreviation);
    if (!side.home || !side.away) continue;
    const status = String(ev.status?.type?.name ?? "");
    if (/POSTPONED|CANCELED/.test(status)) continue;
    games.push({ id: String(ev.id), time: String(ev.date ?? ""), away: side.away, home: side.home, status });
  }
  games.sort((a, b) => a.time.localeCompare(b.time) || a.away.localeCompare(b.away));
  const week = Number(body?.week?.number);
  return { date, ...(Number.isFinite(week) && week > 0 ? { week } : {}), updatedUtc: now.toISOString(), games };
}

export type NbaSchedule = Schedule;
export const parseNbaSchedule = parseSchedule;
/* eslint-enable @typescript-eslint/no-explicit-any */
