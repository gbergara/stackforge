// [M107] Boomerang employees: former staff who come back. About 15% of leavers return to a former employer
// (Workplace Trends & Kronos 2015 boomerang survey); they're known quantities, productive sooner, and ask for more than
// they used to earn (Swider, Liu, Harris & Gardner 2017, "Employees on the rebound", J. Applied Psychology).
// Monthly hazard of them reaching out ≈ 0.6% (≈ 13% within two years), higher if they left on good terms.
import type { GameState, Inbound } from "./types";
import type { ExitRec } from "./exits";
import { clamp } from "./models";

const key = (e: ExitRec) => `${e.id}@${e.d}`;
/** Could they come back at all? Those let go on probation, or already back, no. */
export const canReturn = (s: GameState, e: ExitRec) =>
  !!e.snap && e.kind !== "probation" && !e.back && !s.people.some((p) => p.id === e.id) && !s.inbound.some((a) => a.back === key(e));
/** Chance they say yes when you ask: good terms, recent, not fired. */
export function askBackP(s: GameState, e: ExitRec) {
  const months = (s.day - e.d) / 30,
    terms = clamp(e.morale / 70, 0.3, 1.3),
    fired = e.kind === "let go" ? 0.3 : 1;
  const settling = months < 3 ? 0.4 : 1; // just started somewhere new
  return clamp(0.45 * terms * fired * settling * Math.exp(-months / 48), 0.02, 0.8);
}
const away = (s: GameState, e: ExitRec) => {
  const m = Math.round((s.day - e.d) / 30);
  return m >= 18 ? `${(m / 12).toFixed(1)} years` : `${m} months`;
};
/** When a returner is hired: link the records and continue their career log. */
export function welcomeBack(s: GameState, a: Inbound, p: import("./types").Person) {
  const e = (s.exits ?? []).find((x) => key(x) === a.back);
  if (!e?.snap) return;
  e.back = s.day;
  p.id = e.id; // same person: their face, history and record
  p.log = [
    ...(e.snap.log ?? []),
    { d: s.day, k: "stay", t: `Came back after ${away(s, e)}${e.to ? ` at ${e.to}` : ""}`, sal: p.salary, was: e.snap.salary },
  ];
  p.paid = e.snap.paid;
  p.potential = e.snap.potential;
  if (a.lvl != null) p.level = a.lvl;
  p.morale = 88;
}
