import Link from "next/link";
import { AutoForm } from "@/components/props/AutoForm";
import { allowedPhrase, computeDefense, DEF_LABEL, defenseKeys, vsLeagueText, type DefKey } from "@/lib/props/defense";
import type { Sport } from "@/lib/props/schema";
import { loadProps } from "@/lib/props/server";
import { teamFullName } from "@/lib/props/teams";

// Every team's defense for one stat: what they give up per game, season and last 10, vs league average.
export default async function DefensePage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const q = await searchParams;
  const one = (k: string) => (Array.isArray(q[k]) ? q[k]![0] : q[k]) || "";
  const { ds } = await loadProps();
  const sport: Sport = one("sport") === "NFL" ? "NFL" : "NBA";
  const keys = defenseKeys(sport);
  const stat = (keys.includes(one("stat") as DefKey) ? one("stat") : keys[sport === "NBA" ? 1 : 0]) as DefKey;
  const order = one("order") === "fewest" ? "fewest" : "most";

  const table = computeDefense(sport, sport === "NFL" ? ds.nfl.logRows : ds.nba.logRows);
  const rows = [...table.entries()]
    .map(([team, m]) => ({ team, d: m.get(stat)! }))
    .filter((r) => r.d)
    .sort((a, b) => (order === "most" ? b.d.perGame - a.d.perGame : a.d.perGame - b.d.perGame) || a.team.localeCompare(b.team));
  const league = rows[0]?.d.leagueAvg ?? 0;
  const fmt = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1));
  const third = Math.ceil(rows.length / 3);

  return (
    <section className="block">
      <div className="chips sport-switch" role="group" aria-label="Sport">
        {(["NBA", "NFL"] as const).map((s) => (
          <Link key={s} className="fchip" aria-current={s === sport ? "true" : undefined} href={`/props/defense?sport=${s}`}>{s}</Link>
        ))}
      </div>
      <h2>Team defense</h2>
      <p className="muted small">
        What each team gives up per game, from this season&apos;s box scores. Green = gives up a lot (good matchup for Yes / overs),
        red = stingy (good for No / unders). League average: <b>{fmt(league)}</b> {allowedPhrase(stat)} a game.
      </p>
      <AutoForm className="filters">
        <input type="hidden" name="sport" value={sport} />
        <label className="wide">
          Stat allowed
          <select name="stat" defaultValue={stat}>
            {keys.map((k) => <option key={k} value={k}>{DEF_LABEL[k] ?? k}</option>)}
          </select>
        </label>
        <label>
          Sort
          <select name="order" defaultValue={order}>
            <option value="most">Gives up most</option>
            <option value="fewest">Gives up fewest</option>
          </select>
        </label>
        <noscript><button className="btn" type="submit">Show</button></noscript>
      </AutoForm>
      <div className="tablewrap">
        <table className="browse deftable">
          <thead>
            <tr><th scope="col">#</th><th scope="col">Team</th><th scope="col" className="hl">Per game</th><th scope="col">vs avg</th><th scope="col">Last 10</th><th scope="col">G</th></tr>
          </thead>
          <tbody>
            {rows.map(({ team, d }, i) => {
              const tone = d.rank > d.teams - third ? "h5" : d.rank <= third ? "h1" : "h-none";
              return (
                <tr key={team}>
                  <td className="num-c">{i + 1}</td>
                  <th scope="row">
                    <Link href={`/props/browse?sport=${sport}&team=${encodeURIComponent(team)}`}>{teamFullName(sport, team)}</Link>
                  </th>
                  <td className={"cell " + tone}><b>{fmt(d.perGame)}</b></td>
                  <td className="num-c">{vsLeagueText(d.vsLeague)}</td>
                  <td className="num-c">{fmt(d.perGameL10)}</td>
                  <td className="num-c muted">{d.games}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">Early in the season each team has played only a dozen or so games, so ranks can move a lot week to week. Last 10 shows recent form.</p>
    </section>
  );
}
