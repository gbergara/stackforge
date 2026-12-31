import { tr } from "../i18n/core";
// [#18] Work permits: who may work where without one (EU/EEA free movement by real dates, Switzerland, the Nordic union,
// the Common Travel Area, Brexit, future accessions), and the best permit route for a hire or a move when one is needed.
// Rules only: the waiting list itself (s.permits) is resolved by permitTick in permitTick.ts.
import { ask } from "./ask";
import type { GameState } from "./types";
import { dateOf } from "./core";
import { fnv } from "./rng";
import {
  CANDIDATES,
  CH_EU15,
  CH_FROM,
  EEA_FROM,
  EEA_TO,
  NEW_MEMBER_OPEN,
  NEW_MEMBER_STRICT,
  NORDIC,
  TRANSITIONS,
  type Ymd,
} from "./data/permits";

export const ymd = (s: GameState, day = s.day): Ymd => {
  const d = dateOf(s, day);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
};
const addYears = (d: Ymd, y: number) => d + y * 10000;

/** [#18] A candidate's accession day in this game, or null if it doesn't happen before 2100. Exponential waiting time
 * (a Poisson process) from 1 January 2027 at the country's yearly rate, drawn from the game's seed: the same game always
 * has the same future, different games differ. Accessions take effect on 1 January or 1 July. */
export function accession(s: GameState, cc: string): Ymd | null {
  const c = CANDIDATES.find(([x]) => x === cc);
  if (!c) return null;
  const u = (fnv(`${s.seed}:eu:${cc}`) + 0.5) / 2 ** 32,
    yrs = -Math.log(1 - u) / c[1];
  const t = 2027 + yrs;
  if (t >= 2100) return null;
  const y = Math.floor(t),
    half = t - y < 0.5;
  return half ? y * 10000 + 701 : (y + 1) * 10000 + 101;
}
/** Is the country inside EU/EEA free movement on this day? */
export function inEea(s: GameState, cc: string, d: Ymd = ymd(s)): boolean {
  const from = EEA_FROM[cc] ?? accession(s, cc);
  return from != null && d >= from && d < (EEA_TO[cc] ?? 99999999);
}

/** Can a citizen of `cc` work in `dest` on day d without a permit? */
export function freeToWork(s: GameState, cc: string, dest: string, d: Ymd = ymd(s)): boolean {
  if (cc === dest) return true;
  if (NORDIC.includes(cc) && NORDIC.includes(dest)) return true; // Nordic passport union, 1954
  if ((cc === "GB" && dest === "IE") || (cc === "IE" && dest === "GB")) return true; // Common Travel Area
  const t = TRANSITIONS.find((x) => x.group.includes(cc));
  if (dest === "CH") {
    if (d < CH_FROM || !inEea(s, cc, d) || EEA_FROM[cc] == null) return false; // new members after 2026: no Swiss deal yet
    return d >= (t ? (t.at.CH ?? t.dflt) : CH_EU15);
  }
  if (cc === "CH") return d >= CH_FROM && inEea(s, dest, d);
  if (!inEea(s, cc, d) || !inEea(s, dest, d)) return false;
  if (t) {
    if (t.gaps?.some((g) => g.cc === cc && g.dest === dest && d >= g.from && d < g.to)) return false;
    return d >= (t.at[dest] ?? t.dflt);
  }
  const acc = EEA_FROM[cc] == null ? accession(s, cc) : null; // a member that joined after 2026
  if (acc != null && EEA_FROM[dest] != null) return d >= addYears(acc, NEW_MEMBER_STRICT[dest] ?? NEW_MEMBER_OPEN);
  return true;
}

/** A way to a work permit in a country: how long, how likely a refusal, and the fee. */
export interface PermitRoute {
  name: string;
  days: number;
  refuse: number;
  fee: number;
}
/** Every route open in the middle of a year to someone from another country. */
export const permitRoutes = (s: GameState, who: { cc: string; role: string; salary: number }, dest: string, year: number) =>
  ask<PermitRoute[]>(s, { q: "permitRoutes", ...who, dest, year });
/** A pending permit for this person (a move), if any. */
export const permitFor = (s: GameState, pid: string) => (s.permits ?? []).find((x) => x.pid === pid);

/** names of every route and need, for the language files */
export const permitLabels = () => [
  tr("EU Blue Card"),
  tr("EU intra-corporate transfer permit"),
  tr("National work permit"),
  tr("Work permit"),
  tr("Intra-company transfer"),
  tr("Residence and work authorisation (LO 4/2000)"),
  tr("Highly qualified professional (Ley 14/2013)"),
  tr("Intra-company transfer (Ley 14/2013)"),
  tr("Work permit (Arbeitserlaubnis)"),
  tr("IT Green Card (IT-ArGV)"),
  tr("Residence permit for work (AufenthG)"),
  tr("Skilled-worker fast track (§81a AufenthG)"),
  tr("UK work permit"),
  tr("Tier 2 (General) visa"),
  tr("Skilled Worker visa"),
  tr("Intra-company transfer visa"),
  tr("H-1B visa (cap lottery)"),
  tr("L-1 intracompany transferee visa"),
  tr("Work permit (Wav)"),
  tr("Highly skilled migrant (kennismigrant)"),
  tr("Green Card employment permit"),
  tr("Critical Skills Employment Permit"),
  tr("General Employment Permit"),
  tr("Work authorisation (autorisation de travail)"),
  tr("Talent passport (passeport talent)"),
  tr("Work visa"),
  tr("Tech Visa"),
  tr("Work permit with a labour market impact assessment"),
  tr("Global Talent Stream"),
  tr("Intra-company transferee permit"),
];
