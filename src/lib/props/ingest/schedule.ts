// Tonight's NBA games, saved by the update job (from the same ESPN scoreboard it already reads)
// so "Tonight's picks" knows which matchups to show.

export interface ScheduledGame {
  id: string;
  /** ISO tip-off time */
  time: string;
  away: string; // team code as stored in the game logs, e.g. "PHX"
  home: string;
  status: string; // ESPN status name, e.g. STATUS_SCHEDULED, STATUS_IN_PROGRESS, STATUS_FINAL
}

export interface NbaSchedule {
  /** The ET date these games are on (YYYY-MM-DD). */
  date: string;
  updatedUtc: string;
  games: ScheduledGame[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function parseNbaSchedule(body: any, date: string, now: Date): NbaSchedule {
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
  return { date, updatedUtc: now.toISOString(), games };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
