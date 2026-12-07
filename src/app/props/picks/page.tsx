import { join } from "node:path";
import Link from "next/link";
import { AutoForm } from "@/components/props/AutoForm";
import { SPORT_STATS, type StatCode } from "@/lib/props/config";
import { LiveStore } from "@/lib/props/ingest/files";
import { findPicks, PICK_RULES, type Frac, type PickRow } from "@/lib/props/picks";
import { loadProps } from "@/lib/props/server";
import { teamFullName } from "@/lib/props/teams";
import { ymdInTz } from "@/lib/props/util";
import { playerHref, STAT_LABEL } from "@/lib/props/view";

const SHOW = 40;
const pct = (f: Frac) => (f[1] ? Math.round((100 * f[0]) / f[1]) : 0);
const STAT_WORD: Record<string, string> = { PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes" };

export default async function PicksPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const q = await searchParams;
  const one = (k: string) => (Array.isArray(q[k]) ? q[k]![0] : q[k]) || "";
  const { ds } = await loadProps();

  // Tonight's games, saved by the morning update. Only trusted when it's for today (ET).
  const schedule = new LiveStore(join(process.cwd(), "data", "live")).readNbaSchedule();
  const todayEt = ymdInTz(new Date(), "America/New_York");
  const tonight = schedule && schedule.date >= todayEt ? schedule.games : [];

  const teamCodes = [...new Set(ds.nba.logRows.map((r) => r.team).filter(Boolean))].sort((a, b) =>
    teamFullName("NBA", a).localeCompare(teamFullName("NBA", b)),
  );
  let away = teamCodes.includes(one("away")) ? one("away") : "";
  let home = teamCodes.includes(one("home")) ? one("home") : "";
  if ((!away || !home) && tonight.length) ({ away, home } = tonight[0]);
  const before = /^\d{4}-\d{2}-\d{2}$/.test(one("before")) ? one("before") : undefined;

  const side = one("side") === "Yes" || one("side") === "No" ? one("side") : "";
  const stat = SPORT_STATS.NBA.includes(one("stat") as StatCode) ? one("stat") : "";
  const min = [80, 90, 100].includes(Number(one("min"))) ? Number(one("min")) : 80;
  const showAll = one("all") === "1";

  let rows: PickRow[] = [];
  if (away && home && away !== home) {
    rows = findPicks(ds.nba.logRows, ds.settings.ladders.NBA, [away, home], before)
      .filter((r) => (!side || r.side === side) && (!stat || r.stat === stat))
      .map((r) => ({ ...r, options: r.options.filter((o) => pct(o.l10) >= min) }))
      .filter((r) => r.options.length);
  }
  const shown = showAll ? rows : rows.slice(0, SHOW);
  const base = { away, home, ...(before ? { before } : {}) };
  const href = (extra: Record<string, string>) => "/props/picks?" + new URLSearchParams({ ...base, ...extra }).toString();

  return (
    <>
      <section className="block">
        <h2>Tonight&apos;s picks</h2>
        <p className="muted small">
          Lines that keep hitting (<b>Yes</b>) or keep missing (<b>No</b>), best first. Each row shows every line that qualifies, so you pick
          how safe to go. 100% and 0% lines stay in when they&apos;re real bets.
        </p>

        {tonight.length > 0 ? (
          <div className="chips" role="group" aria-label="Tonight's games">
            {tonight.map((g) => (
              <Link
                key={g.id}
                className="fchip"
                aria-current={g.away === away && g.home === home ? "true" : undefined}
                href={"/props/picks?" + new URLSearchParams({ away: g.away, home: g.home }).toString()}
              >
                {g.away} @ {g.home}
                <span className="muted small">&nbsp;{fmtTip(g.time)}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted small">Tonight&apos;s schedule isn&apos;t loaded yet (it arrives with the morning update). Pick a matchup below.</p>
        )}

<details className="other-matchup" open={!tonight.length}>
          <summary>{tonight.length ? "Another matchup" : "Pick a matchup"}</summary>
          <form method="get" className="filters matchup">
            <label className="wide">
              Away
              <select name="away" defaultValue={away}>
                <option value="">Choose…</option>
                {teamCodes.map((c) => <option key={c} value={c}>{teamFullName("NBA", c)}</option>)}
              </select>
            </label>
            <label className="wide">
              Home
              <select name="home" defaultValue={home}>
                <option value="">Choose…</option>
                {teamCodes.map((c) => <option key={c} value={c}>{teamFullName("NBA", c)}</option>)}
              </select>
            </label>
            {before && <input type="hidden" name="before" value={before} />}
            <button className="btn" type="submit">Show</button>
          </form>
        </details>
      </section>

      {away && home && (
        <section className="block">
          <h3 className="matchup-title">
            {teamFullName("NBA", away)} <span className="muted">at</span> {teamFullName("NBA", home)}
          </h3>
          {before && (
            <p className="flag small">
              Showing stats as they were before {before}. <Link href={"/props/picks?" + new URLSearchParams({ away, home }).toString()}>Use today&apos;s stats</Link>
            </p>
          )}

          <AutoForm className="filters">
            <input type="hidden" name="away" value={away} />
            <input type="hidden" name="home" value={home} />
            {before && <input type="hidden" name="before" value={before} />}
            <label>
              Side
              <select name="side" defaultValue={side}>
                <option value="">Yes + No</option>
                <option value="Yes">Yes (hits)</option>
                <option value="No">No (misses)</option>
              </select>
            </label>
            <label>
              Stat
              <select name="stat" defaultValue={stat}>
                <option value="">All</option>
                {SPORT_STATS.NBA.map((s) => <option key={s} value={s}>{STAT_LABEL[s]}</option>)}
              </select>
            </label>
            <label>
              Last 10 at least
              <select name="min" defaultValue={String(min)}>
                <option value="80">80% (8 of 10)</option>
                <option value="90">90% (9 of 10)</option>
                <option value="100">100%</option>
              </select>
            </label>
            <noscript><button className="btn" type="submit">Show</button></noscript>
          </AutoForm>

          <p className="small muted">
            {rows.length} picks{rows.length > shown.length && `, showing the best ${shown.length}`}.
          </p>

          <ul className="picks">
            {shown.map((r) => (
              <li key={r.key} className="pick">
                <div className="pick-head">
                  <span className={`side-badge ${r.side === "Yes" ? "yes" : "no"}`}>{r.side}</span>
                  <Link className="pname" href={playerHref("NBA", r.playerId, { stat: r.stat, line: r.headline.line })}>{r.player}</Link>
                  <span className="muted small">
                    {r.team} · {STAT_WORD[r.stat]} · avg {r.avg} · {r.minutesL5} min
                  </span>
                </div>
                <div className="opts">
                  {r.options.map((o) => {
                    const perfect = o.l10[0] === o.l10[1] && o.season[0] === o.season[1];
                    return (
                      <Link
                        key={o.line}
                        href={playerHref("NBA", r.playerId, { stat: r.stat, line: o.line })}
                        className={`opt ${perfect ? "perfect" : ""}`}
                        title={`${r.side === "Yes" ? "Hit" : "Missed"} ${o.l10[0]} of last ${o.l10[1]}, ${o.season[0]} of ${o.season[1]} this season`}
                      >
                        <b>{o.line}+</b>
                        <span>{o.l10[0]}/{o.l10[1]}</span>
                        <small>szn {pct(o.season)}%{o.streak >= 5 ? ` · ${o.streak} straight` : ""}</small>
                      </Link>
                    );
                  })}
                </div>
              </li>
            ))}
            {!rows.length && (
              <li className="muted pad">No lines qualify with these filters. Try “Last 10 at least 80%” or both sides.</li>
            )}
          </ul>
          {rows.length > shown.length && (
            <p><Link className="btn ghost" href={href({ ...(side ? { side } : {}), ...(stat ? { stat } : {}), min: String(min), all: "1" })}>Show all {rows.length}</Link></p>
          )}

          <details className="rules small muted">
            <summary>How picks are chosen</summary>
            <ul>
              <li>Players averaging {PICK_RULES.minMinutesL5}+ minutes over their last 5 games, with {PICK_RULES.minGames}+ games played and a recent game (injured players drop off).</li>
              <li>The side came through in {PICK_RULES.minL10 * 10}+ of the last 10 games, {PICK_RULES.minSeason * 100}%+ of the season, and {PICK_RULES.minL5 * 5}+ of the last 5.</li>
              <li>Yes lines skip anything trivially low (under {PICK_RULES.yesMinShareOfAvg * 100}% of his average).</li>
              <li>No lines only on stats he actually does (e.g. 2+ three-point attempts a game), and only up to the first line he hasn&apos;t reached this season.</li>
              <li>Ranked by the boldest qualifying line: its weaker of last-10 and season rate, then its streak.</li>
              <li>A great record isn&apos;t a great bet if the price is higher: if Kalshi prices a line above its hit rate here, there&apos;s no edge. Results are unofficial.</li>
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

function fmtTip(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }).format(d) + " PT";
}
