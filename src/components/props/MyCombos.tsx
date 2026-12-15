"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { comboOdds, comboStatus, type LegGrade, type TrackedCombo } from "@/lib/props/combo";
import { pctText } from "./ComboBits";
import { useCombo } from "./ComboProvider";

const STAT_WORD: Record<string, string> = {
  PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes",
  PASS_YDS: "passing yds", PASS_TD: "passing TDs", REC: "catches", REC_YDS: "receiving yds", RUSH_YDS: "rushing yds",
};
const ICON: Record<LegGrade["status"], string> = { hit: "✓", miss: "✗", void: "–", pending: "…" };
const fmtDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** Tracked combos, graded from the box scores (refreshed after each nightly update). */
export function MyCombos() {
  const c = useCombo();
  const [grades, setGrades] = useState<Record<string, LegGrade[]>>({});
  const [error, setError] = useState("");
  const tracked = c.doc.tracked;

  useEffect(() => {
    if (!tracked.length) return;
    const legs = tracked.flatMap((t) => t.legs);
    fetch("/api/combo/grade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ legs }) })
      .then((r) => r.json())
      .then((d) => {
        if (!d?.ok) throw new Error();
        const out: Record<string, LegGrade[]> = {};
        let i = 0;
        for (const t of tracked) out[t.id] = t.legs.map(() => d.grades[i++]);
        setGrades(out);
        setError("");
      })
      .catch(() => setError("Couldn't load results right now. Try again in a moment."));
  }, [tracked]);

  if (!c.ready) return null;
  return (
    <section className="block">
      <h2>My combos</h2>
      <p className="muted small">
        Combos you tracked from the combo builder. Each leg grades itself from the box scores after the game (updated every morning):
        ✓ hit, ✗ missed, – void (the player didn&apos;t play), … not played yet.{c.synced ? " Synced across your devices." : ""}
      </p>
      {error && <p className="flag small">{error}</p>}
      {!tracked.length && (
        <p className="muted">
          Nothing tracked yet. Add lines with <b>+</b> on <Link href="/props/hot">Hot picks</Link> or <Link href="/props/picks">Tonight&apos;s picks</Link>, then
          open the combo bar at the bottom and tap <b>Track this combo</b>.
        </p>
      )}
      <ul className="combos">
        {tracked.map((t) => (
          <ComboCard key={t.id} t={t} g={grades[t.id]} onDelete={() => window.confirm("Delete this tracked combo?") && c.deleteTracked(t.id)} />
        ))}
      </ul>
    </section>
  );
}

function ComboCard({ t, g, onDelete }: { t: TrackedCombo; g?: LegGrade[]; onDelete: () => void }) {
  const status = g ? comboStatus(g) : "pending";
  const hits = g?.filter((x) => x.status === "hit").length ?? 0;
  const done = g?.filter((x) => x.status !== "pending").length ?? 0;
  const { odds } = comboOdds(t.legs);
  return (
    <li className={`combo-card ${status}`}>
      <div className="combo-card-head">
        <b>{t.legs.length}-leg combo</b>
        <span className="muted small">{new Date(t.createdUtc).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · real odds then ≈{pctText(odds)}</span>
        <span className={`pill ${status === "won" ? "won" : status === "lost" ? "lost" : ""}`}>
          {status === "won" ? "Won" : status === "lost" ? "Lost" : g ? `${hits} of ${t.legs.length} hit${done < t.legs.length ? ", rest pending" : ""}` : "Loading…"}
        </span>
        <button type="button" className="x" aria-label="Delete combo" onClick={onDelete}>×</button>
      </div>
      <ul>
        {t.legs.map((l, i) => {
          const r = g?.[i];
          return (
            <li key={l.id} className={`combo-leg-row ${r?.status ?? "pending"}`}>
              <span className="grade-icon" aria-label={r?.status ?? "pending"}>{ICON[r?.status ?? "pending"]}</span>
              <span className={`side-badge ${l.side === "Yes" ? "yes" : "no"}`}>{l.side}</span>
              <span className="combo-leg">
                <b>{l.player}</b> {l.line}+ {STAT_WORD[l.stat]}
                <span className="muted small"> {l.team} vs {l.opponent} · {fmtDay(r?.date ?? l.after)}</span>
              </span>
              <span className="muted small">
                {r?.value !== undefined ? `had ${r.value}` : r?.note ?? ""} {l.real !== null ? `· ≈${pctText(l.real)}` : ""}
              </span>
            </li>
          );
        })}
      </ul>
    </li>
  );
}
