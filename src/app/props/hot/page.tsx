import { join } from "node:path";
import Link from "next/link";
import { AutoForm } from "@/components/props/AutoForm";
import { AddLegButton } from "@/components/props/ComboBits";
import { SPORT_STATS, type StatCode } from "@/lib/props/config";
import { computeDefense, matchupFor, vsLeagueText } from "@/lib/props/defense";
import { bestOption, boldestPerPlayer, buildHotList, compareHot, type HotEntry, type HotOption } from "@/lib/props/hot";
import { LiveStore } from "@/lib/props/ingest/files";
import type { Sport } from "@/lib/props/schema";
import { loadProps } from "@/lib/props/server";
import { teamFullName } from "@/lib/props/teams";
import { gameDateEt, upcomingGames } from "@/lib/props/upcoming";
import { playerHref, STAT_LABEL } from "@/lib/props/view";

const SHOW = 50;
const STAT_WORD: Record<string, string> = {
  PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes",
  PASS_YDS: "passing yds", PASS_TD: "passing TDs", REC: "catches", REC_YDS: "receiving yds", RUSH_YDS: "rushing yds",
};
const realOf = (o: HotOption) => o.real?.rate ?? -1;
const projText = (o: HotOption) =>
  o.real?.expected === null || o.real?.expected === undefined ? "" : `proj ${o.real.expected >= 20 ? Math.round(o.real.expected) : o.real.expected.toFixed(1)} · `;

export default async function HotPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const q = await searchParams;
  const one = (k: string) => (Array.isArray(q[k]) ? q[k]![0] : q[k]) || "";
  const { ds } = await loadProps();
  const sport: Sport = one("sport") === "NFL" ? "NFL" : "NBA";
  const logRows = sport === "NFL" ? ds.nfl.logRows : ds.nba.logRows;
  const cal = new LiveStore(join(process.cwd(), "data", "live")).readCalibration(sport);
  const { games, weekLabel } = upcomingGames(sport);

  const side = one("side") === "Yes" || one("side") === "No" ? one("side") : "";
  const stat = SPORT_STATS[sport].includes(one("stat") as StatCode) ? one("stat") : "";
  // Real-rate band: minimums (85+, 90+) or payout-friendlier bands (80–90, under 90).
  const BANDS: Record<string, [number, number]> = { "": [0, 101], "85": [85, 101], "90": [90, 101], "80-90": [80, 90], u90: [0, 90] };
  const realKey = one("real") in BANDS ? one("real") : "";
  const [minReal, maxReal] = BANDS[realKey];
  const streak10 = one("streak") === "10";
  const showAll = one("all") === "1";
  const wide = one("range") === "all";
  // Team filter: only teams playing in the games shown.
  const teamCodes = [...new Set(games.flatMap((g) => [g.away, g.home]))].sort((a, b) => teamFullName(sport, a).localeCompare(teamFullName(sport, b)));
  const team = teamCodes.includes(one("team")) ? one("team") : "";

  const defense = computeDefense(sport, logRows);
  const view = one("view") === "all" ? "all" : "best";
  // "Best line per player" = his boldest line still at this % or higher.
  // NFL's honest rates top out around 83%, so its bar starts lower.
  const BARS = sport === "NFL" ? [70, 75, 80] : [80, 85, 90];
  const defaultBar = sport === "NFL" ? 80 : 85;
  const bar = BARS.includes(Number(one("bar"))) ? Number(one("bar")) : defaultBar;
  let list: HotEntry[] = buildHotList(sport, logRows, ds.settings.ladders[sport], games, cal, undefined, { wide }, defense)
    .filter((e) => (!side || e.side === side) && (!stat || e.stat === stat) && (!team || e.team === team))
    .map((e) => {
      const options = e.options.filter((o) => {
        const pct = Math.round(realOf(o) * 100);
        return (realKey === "" || (pct >= minReal && pct < maxReal)) && (!streak10 || o.streak >= 10);
      });
      return { ...e, options, best: options.length ? bestOption(e.side, e.avg, options) : e.best };
    })
    .filter((e) => e.options.length);
  list = list.sort(compareHot);
  // Default: one line per player, his boldest at the bar. "All lines" keeps every line, safest first.
  if (view === "best") list = boldestPerPlayer(list, bar / 100);
  const shown = showAll ? list : list.slice(0, SHOW);
  const qs = (extra: Record<string, string>) =>
    "/props/hot?" + new URLSearchParams({ sport, ...(side ? { side } : {}), ...(stat ? { stat } : {}), ...(realKey ? { real: realKey } : {}), ...(streak10 ? { streak: "10" } : {}), ...(team ? { team } : {}), ...(wide ? { range: "all" } : {}), ...(view === "all" ? { view: "all" } : {}), ...(bar !== defaultBar ? { bar: String(bar) } : {}), ...extra }).toString();

  return (
    <section className="block">
      <div className="chips sport-switch" role="group" aria-label="Sport">
        {(["NBA", "NFL"] as const).map((s) => (
          <Link key={s} className="fchip" aria-current={s === sport ? "true" : undefined} href={`/props/hot?sport=${s}`}>{s}</Link>
        ))}
      </div>
      <h2>Hot picks{weekLabel && <span className="muted"> · {weekLabel}</span>}</h2>
      <p className="muted small">
        Every qualifying line from {sport === "NFL" ? "this week's" : "tonight's"} {games.length} game{games.length === 1 ? "" : "s"}, best first by his
        own hit rate tonight: from his games (recent ones count more) and tonight&apos;s opponent, checked against how lines like it did this season. Tap <b>+</b> to add a line to your combo.
      </p>

      {!games.length ? (
        <p className="muted">
          {sport === "NFL" ? "This week's NFL schedule isn't loaded yet." : "Tonight's NBA schedule isn't loaded yet."} It arrives with the morning update.
          Meanwhile, use <Link href={`/props/picks?sport=${sport}`}>Tonight&apos;s picks</Link> to look at any matchup.
        </p>
      ) : (
        <>
          <AutoForm className="filters">
            <input type="hidden" name="sport" value={sport} />
            <label>
              Show
              <select name="view" defaultValue={view === "all" ? "all" : ""}>
                <option value="">Best line per player</option>
                <option value="all">All lines (safest first)</option>
              </select>
            </label>
            {view === "best" && (
              <label>
                Best = boldest at
                <select name="bar" defaultValue={String(bar)}>
                  {BARS.map((b) => <option key={b} value={b}>{b}%+</option>)}
                </select>
              </label>
            )}
            <label className="wide">
              Team
              <select name="team" defaultValue={team}>
                <option value="">All teams tonight</option>
                {teamCodes.map((c) => <option key={c} value={c}>{teamFullName(sport, c)}</option>)}
              </select>
            </label>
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
              Real rate
              <select name="real" defaultValue={realKey}>
                <option value="">Any</option>
                <option value="85">85%+</option>
                <option value="90">90%+</option>
                <option value="80-90">80–90% (pays more)</option>
                <option value="u90">Under 90%</option>
              </select>
            </label>
            <label>
              Streak
              <select name="streak" defaultValue={streak10 ? "10" : ""}>
                <option value="">Any</option>
                <option value="10">10+ straight</option>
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
            {view === "best"
              ? `${list.length} players, each with his boldest line that's still ${bar}%+ (closest to what he averages), boldest first. Players without a ${bar}%+ line are left out; "All lines" shows everything.`
              : `${list.length} lines, safest first.`}
            {list.length > shown.length && ` Showing the first ${shown.length}.`}
          </p>
          <ul className="hotlist">
            {shown.map((e) => {
              const m = matchupFor(defense, e.opponent, e.stat, e.side, e.position);
              const after = gameDateEt(e.game.time);
              return (
                <li key={e.key} className="hot">
                  <div className="pick-head">
                    <span className={`side-badge ${e.side === "Yes" ? "yes" : "no"}`}>{e.side}</span>
                    <Link className="pname" href={playerHref(sport, e.playerId, { stat: e.stat, line: e.best.line })}>{e.player}</Link>
                    <span className="muted small">
                      {e.team}{e.position ? ` ${e.position}` : ""} vs {e.opponent} · {STAT_WORD[e.stat]} · avg {e.avg}
                      {e.game.time ? ` · ${fmtTip(e.game.time, sport === "NFL")}` : ""}
                    </span>
                  </div>
                  <div className="opts">
                    {e.options.map((o) => {
                      const perfect = o.l10[0] === o.l10[1] && o.season[0] === o.season[1];
                      return (
                        <div key={o.line} className={`opt-wrap ${o === e.best ? "best" : ""}`}>
                          <Link
                            href={playerHref(sport, e.playerId, { stat: e.stat, line: o.line })}
                            className={`opt ${perfect ? "perfect" : ""}`}
                            title={
                              `${e.side === "Yes" ? "Hit" : "Missed"} ${o.l10[0]} of last ${o.l10[1]}, ${o.season[0]} of ${o.season[1]} this season.` +
                              (o.real ? ` ≈${Math.round(o.real.rate * 100)}% from ${o.real.source}.` : "")
                            }
                          >
                            <b>{o.line}+</b>
                            {o.real ? <span className="real">≈{Math.round(o.real.rate * 100)}%</span> : <span>{o.l10[0]}/{o.l10[1]}</span>}
                            <small>
                              {projText(o)}
                              {o.streak >= 3 ? <span className={o.streak >= 10 ? "streak-hot" : ""}>{o.streak} straight · </span> : null}
                              {o.l10[0]}/{o.l10[1]}
                            </small>
                          </Link>
                          <AddLegButton
                            leg={{ sport, playerId: e.playerId, player: e.player, team: e.team, opponent: e.opponent, stat: e.stat, side: e.side, line: o.line, real: o.real?.rate ?? null, after }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  {m && (
                    <p className="mtag">
                      vs {m.opponent} · {m.text} ({vsLeagueText(m.stat.vsLeague)})
                      {m.tone !== "neutral" && <span className={`side-badge ${(m.stat.vsLeague > 0) ? "yes" : "no"}`}>favors {m.stat.vsLeague > 0 ? "Yes" : "No"}</span>}
                    </p>
                  )}
                </li>
              );
            })}
            {!list.length && <li className="muted pad">No lines match these filters.</li>}
          </ul>
          {list.length > shown.length && (
            <p><Link className="btn ghost" href={qs({ all: "1" })}>Show all {list.length}</Link></p>
          )}
          <p className="muted small">
            Lines are kept to the typical range around each player&apos;s average (e.g. 15+ to 30+ points for a 22-point scorer);
            choose <b>All lines</b> to see far-off ones too. ≈% = his estimated chance tonight; "proj" = his projected stat. Streaks count games in a row this line came through.
            Matchups are shown for information and don&apos;t change the order.
          </p>
        </>
      )}
    </section>
  );
}

function fmtTip(iso: string, withDay = false) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", ...(withDay ? { weekday: "short" as const } : {}), hour: "numeric", minute: "2-digit" }).format(d) + " PT";
}
