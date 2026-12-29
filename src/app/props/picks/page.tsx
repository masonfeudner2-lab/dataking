import { join } from "node:path";
import Link from "next/link";
import { AutoForm } from "@/components/props/AutoForm";
import { SPORT_STATS, type StatCode } from "@/lib/props/config";
import { LiveStore } from "@/lib/props/ingest/files";
import { AddLegButton } from "@/components/props/ComboBits";
import { makeRater } from "@/lib/props/rates";
import { gameDateEt } from "@/lib/props/upcoming";
import { computeDefense, MATCHUP_THRESHOLD, matchupFor, vsLeagueText, type Matchup } from "@/lib/props/defense";
import { findPicks, groupByPlayer, PICK_RULES, ROLE_RULES, type Frac, type PickRow } from "@/lib/props/picks";
import type { Sport } from "@/lib/props/schema";
import { loadProps } from "@/lib/props/server";
import { teamFullName } from "@/lib/props/teams";
import { ymdInTz } from "@/lib/props/util";
import { playerHref, STAT_LABEL } from "@/lib/props/view";

const SHOW = 15; // players
const pct = (f: Frac) => (f[1] ? Math.round((100 * f[0]) / f[1]) : 0);
const STAT_WORD: Record<string, string> = {
  PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes",
  PASS_YDS: "passing yds", PASS_TD: "passing TDs", REC: "catches", REC_YDS: "receiving yds", RUSH_YDS: "rushing yds",
};

export default async function PicksPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const q = await searchParams;
  const one = (k: string) => (Array.isArray(q[k]) ? q[k]![0] : q[k]) || "";
  const { ds } = await loadProps();
  const sport: Sport = one("sport") === "NFL" ? "NFL" : "NBA";
  const logRows = sport === "NFL" ? ds.nfl.logRows : ds.nba.logRows;

  // Upcoming games, saved by the morning update. NBA: tonight's (only trusted when it's for today, ET).
  // NFL: this week's games that haven't finished.
  const live = new LiveStore(join(process.cwd(), "data", "live"));
  // Real next-game hit rates, rebuilt nightly from this season's replay.
  const cal = live.readCalibration(sport);
  const todayEt = ymdInTz(new Date(), "America/New_York");
  let tonight: { id: string; time: string; away: string; home: string; status: string }[] = [];
  let weekLabel = "";
  if (sport === "NBA") {
    const sch = live.readNbaSchedule();
    tonight = sch && sch.date >= todayEt ? sch.games : [];
  } else {
    const sch = live.readNflSchedule();
    const cutoff = Date.now() - 5 * 3600_000; // keep games in progress
    tonight = (sch?.games ?? []).filter((g) => !/FINAL/.test(g.status) && Date.parse(g.time) >= cutoff);
    if (sch?.week && tonight.length) weekLabel = `Week ${sch.week}`;
  }

  const teamCodes = [...new Set(logRows.map((r) => r.team).filter(Boolean))].sort((a, b) =>
    teamFullName(sport, a).localeCompare(teamFullName(sport, b)),
  );
  let away = teamCodes.includes(one("away")) ? one("away") : "";
  let home = teamCodes.includes(one("home")) ? one("home") : "";
  if ((!away || !home) && tonight.length) ({ away, home } = tonight[0]);
  const before = /^\d{4}-\d{2}-\d{2}$/.test(one("before")) ? one("before") : undefined;

  const side = one("side") === "Yes" || one("side") === "No" ? one("side") : "";
  const stat = SPORT_STATS[sport].includes(one("stat") as StatCode) ? one("stat") : "";
  const min = [80, 90, 100].includes(Number(one("min"))) ? Number(one("min")) : 80;
  const showAll = one("all") === "1";
  const mfilter = one("matchup") === "good" || one("matchup") === "notbad" ? one("matchup") : "";
  const wide = one("range") === "all";

  // Each line's matchup: what tonight's opponent gives up in that stat (same "before" date as the picks).
  const defense = computeDefense(sport, logRows, before);
  // The % on each line: his own estimate (his games + tonight's opponent), checked against past results.
  const rater = makeRater(sport, logRows, defense, cal, before);
  const matchups = new Map<string, Matchup | null>();
  let rows: PickRow[] = [];
  if (away && home && away !== home) {
    rows = findPicks(sport, logRows, ds.settings.ladders[sport], [away, home], before, { wide })
      .filter((r) => (!side || r.side === side) && (!stat || r.stat === stat))
      .map((r) => ({ ...r, options: r.options.filter((o) => pct(o.l10) >= min) }))
      .filter((r) => r.options.length);
    for (const r of rows) matchups.set(r.key, matchupFor(defense, r.team === away ? home : away, r.stat, r.side, r.position));
    if (mfilter) rows = rows.filter((r) => (mfilter === "good" ? matchups.get(r.key)?.tone === "good" : matchups.get(r.key)?.tone !== "bad"));
  }
  const players = groupByPlayer(rows);
  // Combo legs count from this game's date (the scheduled game, else today).
  const legAfter = gameDateEt(tonight.find((g) => g.away === away && g.home === home)?.time ?? "");
  const shown = showAll ? players : players.slice(0, SHOW);
  const base = { sport, away, home, ...(before ? { before } : {}) };
  const gameHref = (a: string, h: string) => "/props/picks?" + new URLSearchParams({ sport, away: a, home: h }).toString();
  const href = (extra: Record<string, string>) => "/props/picks?" + new URLSearchParams({ ...base, ...extra }).toString();

  return (
    <>
      <section className="block">
        <div className="chips sport-switch" role="group" aria-label="Sport">
          {(["NBA", "NFL"] as const).map((s) => (
            <Link key={s} className="fchip" aria-current={s === sport ? "true" : undefined} href={`/props/picks?sport=${s}`}>{s}</Link>
          ))}
        </div>
        <h2>{sport === "NFL" ? "This week's picks" : "Tonight's picks"}{weekLabel && <span className="muted"> · {weekLabel}</span>}</h2>
        <p className="muted small">
          Lines that keep hitting (<b>Yes</b>) or keep missing (<b>No</b>), best first. Each row shows every line that qualifies, so you pick
          how safe to go. 100% and 0% lines stay in when they&apos;re real bets.
        </p>

        {tonight.length > 0 ? (
          <div className="chips" role="group" aria-label="Upcoming games">
            {tonight.map((g) => (
              <Link
                key={g.id}
                className="fchip"
                aria-current={g.away === away && g.home === home ? "true" : undefined}
                href={gameHref(g.away, g.home)}
              >
                {g.away} @ {g.home}
                <span className="muted small">&nbsp;{fmtTip(g.time, sport === "NFL")}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted small">
            {sport === "NFL" ? "This week's NFL schedule isn't loaded yet" : "Tonight's schedule isn't loaded yet"} (it arrives with the morning update). Pick a matchup below.
          </p>
        )}

        <details className="other-matchup" open={!tonight.length}>
          <summary>{tonight.length ? "Another matchup" : "Pick a matchup"}</summary>
          <form method="get" className="filters matchup">
            <input type="hidden" name="sport" value={sport} />
            <label className="wide">
              Away
              <select name="away" defaultValue={away}>
                <option value="">Choose…</option>
                {teamCodes.map((c) => <option key={c} value={c}>{teamFullName(sport, c)}</option>)}
              </select>
            </label>
            <label className="wide">
              Home
              <select name="home" defaultValue={home}>
                <option value="">Choose…</option>
                {teamCodes.map((c) => <option key={c} value={c}>{teamFullName(sport, c)}</option>)}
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
            {teamFullName(sport, away)} <span className="muted">at</span> {teamFullName(sport, home)}
          </h3>
          {before && (
            <p className="flag small">
              Showing stats as they were before {before}. <Link href={gameHref(away, home)}>Use today&apos;s stats</Link>
            </p>
          )}

          <AutoForm className="filters">
            <input type="hidden" name="sport" value={sport} />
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
                {SPORT_STATS[sport].map((s) => <option key={s} value={s}>{STAT_LABEL[s]}</option>)}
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
            <label>
              Matchup
              <select name="matchup" defaultValue={mfilter}>
                <option value="">Any</option>
                <option value="notbad">Hide tough ones</option>
                <option value="good">Helps only</option>
              </select>
            </label>
            <label>
              Lines
              <select name="range" defaultValue={wide ? "all" : ""}>
                <option value="">Typical range</option>
                <option value="all">All lines</option>
              </select>
            </label>
            <noscript><button className="btn" type="submit">Show</button></noscript>
          </AutoForm>

          <p className="small muted">
            {players.length} players, {rows.reduce((n, r) => n + r.options.length, 0)} lines
            {players.length > shown.length && `, showing the best ${shown.length} players`}.
          </p>

          <ul className="picks">
            {shown.map((g) => (
              <li key={g.playerId} className="pick">
                <div className="pick-head">
                  <Link className="pname" href={playerHref(sport, g.playerId)}>{g.player}</Link>
                  <span className="muted small">
                    {g.team}{g.position ? ` ${g.position}` : ""}{g.role ? ` · ${g.role}` : ""}
                  </span>
                </div>
                {g.rows.map((r, i) => (
                  <div key={r.key} className="pick-line">
                    <div className="pick-stat">
                      <span className={`side-badge ${r.side === "Yes" ? "yes" : "no"}`}>{r.side}</span>
                      <span className="stat-name">{STAT_WORD[r.stat]}</span>
                      <span className="muted small">avg {r.avg}</span>
                    </div>
                    <div className="opts">
                      {r.options.map((o) => {
                        const perfect = o.l10[0] === o.l10[1] && o.season[0] === o.season[1];
                        const real = rater(r, r.team === away ? home : away, o);
                        return (
                          <div key={o.line} className="opt-wrap">
                          <Link
                            href={playerHref(sport, r.playerId, { stat: r.stat, line: o.line })}
                            className={`opt ${perfect ? "perfect" : ""}`}
                            title={
                              `${r.side === "Yes" ? "Hit" : "Missed"} ${o.l10[0]} of last ${o.l10[1]}, ${o.season[0]} of ${o.season[1]} this season.` +
                              (real ? ` ≈${Math.round(real.rate * 100)}% from ${real.source}.` : "")
                            }
                          >
                            <b>{o.line}+</b>
                            {real ? <span className="real">≈{Math.round(real.rate * 100)}%</span> : <span>{o.l10[0]}/{o.l10[1]}</span>}
                            <small>
                              {real ? `${o.l10[0]}/${o.l10[1]} · ` : ""}szn {pct(o.season)}%{o.streak >= 5 ? ` · ${o.streak} straight` : ""}
                            </small>
                          </Link>
                          <AddLegButton
                            leg={{ sport, playerId: r.playerId, player: r.player, team: r.team, opponent: r.team === away ? home : away, stat: r.stat, side: r.side, line: o.line, real: real?.rate ?? null, after: legAfter }}
                          />
                          </div>
                        );
                      })}
                    </div>
                    {/* one matchup tag per stat, after its last line (Yes and No share it) */}
                    {g.rows[i + 1]?.stat !== r.stat && <MatchupTag m={matchups.get(r.key) ?? null} />}
                  </div>
                ))}
              </li>
            ))}
            {!rows.length && (
              <li className="muted pad">No lines qualify with these filters. Try “Last 10 at least 80%” or both sides.</li>
            )}
          </ul>
          {players.length > shown.length && (
            <p><Link className="btn ghost" href={href({ ...(side ? { side } : {}), ...(stat ? { stat } : {}), ...(mfilter ? { matchup: mfilter } : {}), ...(wide ? { range: "all" } : {}), min: String(min), all: "1" })}>Show all {players.length} players</Link></p>
          )}

          <details className="rules small muted">
            <summary>How picks are chosen</summary>
            <ul>
              {sport === "NBA" ? (
                <li>Players averaging {ROLE_RULES.NBA.minMinutesL5}+ minutes over their last 5 games, with {ROLE_RULES.NBA.minGames}+ games played and a recent game (injured players drop off).</li>
              ) : (
                <li>
                  Players with {ROLE_RULES.NFL.minGames}+ games who played in their team&apos;s last game (injured players drop off). Passing lines only for starting QBs
                  ({ROLE_RULES.NFL.qbMinAttemptsL3}+ attempts a game lately); catches and receiving yards only for players getting {ROLE_RULES.NFL.minTargetsL5}+ targets a game;
                  rushing only for {ROLE_RULES.NFL.minCarriesL5}+ carries a game. Games with a stat that failed a cross-check are left out, not counted as zero.
                </li>
              )}
              <li>The side came through in {PICK_RULES.minL10 * 10}+ of the last 10 games, {PICK_RULES.minSeason * 100}%+ of the season, and {PICK_RULES.minL5 * 5}+ of the last 5.</li>
              <li>Yes lines skip anything trivially low (under {PICK_RULES.yesMinShareOfAvg * 100}% of his average).</li>
              <li>No lines only on stats he actually does (e.g. 2+ three-point attempts a game), and only up to the first line he hasn&apos;t reached this season.</li>
              <li>Each row shows up to {PICK_RULES.maxOptions} lines: the boldest ones that qualify.</li>
              <li>
                Lines stay in the typical range around his average (points within {PICK_RULES.lineRange.PTS[0]}, rebounds and assists
                about {PICK_RULES.lineRange.AST[0]} below to {PICK_RULES.lineRange.AST[1]} above, e.g. 15+ to 30+ for a 22-point scorer). Choose <b>All lines</b> to include far-off, near-certain ones.
              </li>
              <li>
                <b>≈%</b> is his own chance tonight: from his games this season (recent games count more) and how much tonight&apos;s opponent gives up
                in that stat, then corrected by how lines at that estimate actually did this season (replaying every game day with only that morning&apos;s
                stats{cal ? `, ${cal.lines.toLocaleString()} lines since ${cal.firstDay}` : ""}). Players with fewer than 5 games use lines with the same record instead.
                For a combo, multiply the legs: 17 legs at ≈94% each all hit about 35% of the time.
              </li>
              <li>
                Matchup tags compare what tonight&apos;s opponent gives up in that stat per game with the league average (from this season&apos;s box
                scores{sport === "NFL" ? "; catches and receiving yards are by position" : ""}). A generous defense <b>favors Yes</b>, a stingy one <b>favors No</b>; no
                label means within {MATCHUP_THRESHOLD}% of average. The Matchup filter keeps lines where the matchup helps your side. The ≈% already includes the opponent.{" "}
                <Link href={`/props/defense?sport=${sport}`}>All teams&apos; defense →</Link>
              </li>
              <li>Players are listed by their strongest line (its weaker of last-10 and season rate, then its streak); each card shows all of his lines.</li>
              <li>Percentages describe how often lines like this came through; they&apos;re a stats reference, not a promise. Results are unofficial.</li>
            </ul>
          </details>
        </section>
      )}
    </>
  );
}

function fmtTip(iso: string, withDay = false) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", ...(withDay ? { weekday: "short" as const } : {}), hour: "numeric", minute: "2-digit" }).format(d) + " PT";
}

function MatchupTag({ m }: { m: Matchup | null }) {
  if (!m) return null;
  const per = m.stat.perGame >= 100 ? Math.round(m.stat.perGame) : m.stat.perGame.toFixed(1);
  // Which side the defense helps: a generous one helps Yes (overs), a stingy one helps No (unders).
  const favors = m.stat.vsLeague >= MATCHUP_THRESHOLD ? "Yes" : m.stat.vsLeague <= -MATCHUP_THRESHOLD ? "No" : null;
  return (
    <p
      className="mtag"
      title={`${m.opponent} allows ${per} a game (league avg ${m.stat.leagueAvg.toFixed(1)}); last ${Math.min(10, m.stat.games)}: ${m.stat.perGameL10.toFixed(1)}`}
    >
      vs {m.opponent} · {m.text} · {per}/g ({vsLeagueText(m.stat.vsLeague)})
      {favors && <span className={`side-badge ${favors === "Yes" ? "yes" : "no"}`}>favors {favors}</span>}
    </p>
  );
}
