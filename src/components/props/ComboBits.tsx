"use client";

import Link from "next/link";
import { useState } from "react";
import { comboOdds, type ComboLeg } from "@/lib/props/combo";
import { useCombo, type LegInput } from "./ComboProvider";

const STAT_WORD: Record<string, string> = {
  PTS: "points", REB: "rebounds", AST: "assists", "3PM": "threes",
  PASS_YDS: "passing yds", PASS_TD: "passing TDs", REC: "catches", REC_YDS: "receiving yds", RUSH_YDS: "rushing yds",
};
export const legText = (l: Pick<ComboLeg, "player" | "side" | "line" | "stat">) => `${l.side} · ${l.player} ${l.line}+ ${STAT_WORD[l.stat] ?? l.stat}`;
export const pctText = (x: number | null) => (x === null ? "—" : x >= 0.995 ? ">99%" : x < 0.005 ? "<1%" : `${Math.round(x * 100)}%`);

/** "+" on a line: adds it to the combo (✓ when it's in; tap again to remove). */
export function AddLegButton({ leg }: { leg: LegInput }) {
  const c = useCombo();
  const on = c.ready && c.has(leg);
  return (
    <button
      type="button"
      className={`addleg ${on ? "on" : ""}`}
      aria-pressed={on}
      aria-label={`${on ? "Remove" : "Add"} ${legText(leg)} ${on ? "from" : "to"} combo`}
      onClick={() => c.toggle(leg)}
    >
      {on ? "✓" : "+"}
    </button>
  );
}

/** The bar at the bottom of every hit-rate page: your combo in progress and its real odds. */
export function ComboBar() {
  const c = useCombo();
  const [open, setOpen] = useState(false);
  const [tracked, setTracked] = useState(false);
  const legs = c.doc.current;
  if (!c.ready || (!legs.length && !tracked)) return null;
  const { odds, unknown } = comboOdds(legs);

  return (
    <div className={`combobar ${open ? "open" : ""}`} role="region" aria-label="Combo builder">
      {open && legs.length > 0 && (
        <div className="combo-panel">
          <ul>
            {legs.map((l) => (
              <li key={l.id}>
                <span className={`side-badge ${l.side === "Yes" ? "yes" : "no"}`}>{l.side}</span>
                <span className="combo-leg">
                  <b>{l.player}</b> {l.line}+ {STAT_WORD[l.stat]} <span className="muted small">{l.team} vs {l.opponent}</span>
                </span>
                <span className="combo-rate">{pctText(l.real)}</span>
                <button type="button" className="x" aria-label={`Remove ${legText(l)}`} onClick={() => c.remove(l.id)}>×</button>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Odds multiply the legs&apos; real next-game rates (legs are treated as independent; two legs on the same player or game can move together).
            {unknown > 0 && ` ${unknown} leg${unknown > 1 ? "s have" : " has"} no real rate and ${unknown > 1 ? "aren't" : "isn't"} counted.`}
          </p>
          <div className="combo-actions">
            <button type="button" className="btn ghost small-btn" onClick={() => window.confirm("Clear every leg from this combo?") && c.clear()}>Clear</button>
            <button
              type="button"
              className="btn small-btn"
              onClick={() => {
                if (c.track()) {
                  setTracked(true);
                  setOpen(false);
                }
              }}
            >
              Track this combo
            </button>
          </div>
        </div>
      )}
      <div className="combo-summary">
        {legs.length ? (
          <>
            <button type="button" className="combo-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
              <b>Combo · {legs.length} leg{legs.length > 1 ? "s" : ""}</b>
              <span>
                all hit <b className="combo-odds">≈{pctText(odds)}</b>
              </span>
              <span className="muted small">{open ? "Hide ▾" : "View ▴"}</span>
            </button>
          </>
        ) : (
          <p className="combo-done">
            Tracked. <Link href="/props/combos" onClick={() => setTracked(false)}>See My combos →</Link>
            <button type="button" className="x" aria-label="Dismiss" onClick={() => setTracked(false)}>×</button>
          </p>
        )}
        {c.problem && <p className="flag small">{c.problem}</p>}
      </div>
    </div>
  );
}
