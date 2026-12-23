import { tr } from "../i18n/core";
// [#18] Work permits: who may work where without one (EU/EEA free movement by real dates, Switzerland, the Nordic union,
// the Common Travel Area, Brexit, future accessions), and the best permit route for a hire or a move when one is needed.
// Rules only: the waiting list itself (s.permits) is resolved by permitTick in permitTick.ts.
import type { GameState, Permit, Person } from "./types";
import { spend } from "./ledger";
import { dateOf, fmt$, rng, uid } from "./core";
import { fnv } from "./rng";
import { roleOf } from "./data/people";
import { cityById } from "./data/offices";
import { payLevel } from "./wages";
import {
  BLUE_DE,
  CANDIDATES,
  CH_EU15,
  CH_FROM,
  EEA_FROM,
  EEA_TO,
  KM_NL,
  NEW_MEMBER_OPEN,
  NEW_MEMBER_STRICT,
  NORDIC,
  TRANSITIONS,
  h1bOdds,
  routesOf,
  type Route,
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

/** Interpolate a [year, value] table (flat outside it). */
const interp = (t: [number, number][], y: number) => {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y <= t[i][0]) {
      const [a, va] = t[i - 1],
        [b, vb] = t[i];
      return va + ((vb - va) * (y - a)) / (b - a);
    }
  return t[t.length - 1][1];
};
/** EU Blue Card salary threshold in a country, € a year: Germany's published figure, scaled by developer pay there. */
export function blueMin(s: GameState, dest: string, y = dateOf(s).getFullYear()) {
  const de = BLUE_DE.find(([yy]) => yy === Math.max(2012, Math.min(2025, y)))![1];
  return Math.round((de * payLevel(s, { cc: dest })) / Math.max(0.05, payLevel(s, { cc: "DE" })) / 100) * 100;
}
const ENG = new Set(["eng", "ops", "qa"]);

export interface Who {
  cc: string;
  role: string;
  salary: number /** days with you, for intra-company transfers */;
  tenure?: number;
}
export interface RouteOffer {
  route: Route;
  days: number;
  refuse: number;
  fee: number;
  why?: string;
}

/** Every route open on day d for this person in `dest`, with its days and odds; `move` = an existing employee relocating. */
export function routesFor(s: GameState, w: Who, dest: string, move: boolean, d: Ymd = ymd(s)): RouteOffer[] {
  const y = Math.floor(d / 10000),
    year = w.salary * 12;
  const out: RouteOffer[] = [];
  for (const r of routesOf(dest, inEea(s, dest, d))) {
    if ((r.from && d < r.from) || (r.to && d >= r.to)) continue;
    const n = r.need,
      mid = Math.round((r.days[0] + r.days[1]) / 2);
    if (n === "ict") {
      if (!move || (w.tenure ?? 0) < (r.months ?? 12) * 30.4) continue;
    } else if (n === "blue") {
      if (year < blueMin(s, dest, y)) continue;
    } else if (n === "km") {
      if (year < interp(KM_NL, y)) continue;
    } else if (n === "eng") {
      if (!ENG.has(roleOf(w.role as never).d)) continue;
    } else if (n && typeof n === "object") {
      if (year < interp(n.min, y)) continue;
    }
    if (n === "h1b") {
      // register in March, start on 1 October; after March you wait for next year's lottery
      const reg = d % 10000 < 401 ? y : y + 1;
      const days = Math.round((Date.UTC(reg, 9, 1) - Date.UTC(y, Math.floor((d % 10000) / 100) - 1, d % 100)) / 864e5);
      out.push({ route: r, days: Math.max(30, days), refuse: 1 - h1bOdds(reg), fee: r.fee });
      continue;
    }
    out.push({ route: r, days: mid, refuse: r.refuse, fee: r.fee });
  }
  return out;
}
/** The route your adviser would use: the least likely to be refused, then the fastest. null = no permit needed. */
export function permitNeed(s: GameState, w: Who, dest: string, move = false, d: Ymd = ymd(s)): RouteOffer | null {
  if (freeToWork(s, w.cc, dest, d)) return null;
  const all = routesFor(s, w, dest, move, d);
  return all.sort((a, b) => a.refuse * 365 + a.days - (b.refuse * 365 + b.days))[0] ?? null;
}
/** The person's citizenship and job, for a permit check. */
export const whoOf = (s: GameState, p: Person, salary = p.salary): Who => ({ cc: p.cc, role: p.role, salary, tenure: s.day - p.hired });
/** A pending permit for this person (a move), if any. */
export const permitFor = (s: GameState, pid: string) => (s.permits ?? []).find((x) => x.pid === pid);

/** One line for the UI. */
export function permitLine(o: RouteOffer, country: string): string {
  return tr("Needs a work permit in {{country}}: {{route}}, about {{days}} days, {{fee}} in fees, {{refused}}% refused.", {
    country,
    route: tr(o.route.name),
    days: o.days,
    fee: fmt$(o.fee),
    refused: Math.round(o.refuse * 100),
  });
}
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

/** Start a permit: the employer pays the fees now; the decision comes after the route's processing time. */
export function startPermit(
  s: GameState,
  x: Omit<Permit, "id" | "start" | "ready" | "refuse" | "fee" | "route" | "routeName">,
  o: RouteOffer,
): Permit {
  const r = rng(s),
    days = o.route.need === "h1b" ? o.days : Math.round(r.range(o.route.days[0], o.route.days[1]));
  const pm: Permit = {
    ...x,
    id: uid(s, "wp"),
    start: s.day,
    ready: s.day + days,
    refuse: o.refuse,
    fee: o.fee,
    route: o.route.id,
    routeName: o.route.name,
  };
  if (o.fee) spend(s, "Recruiting|Work permits", o.fee, `${o.route.name} for ${x.name}`);
  (s.permits ??= []).push(pm);
  return pm;
}

/** [#18] What a candidate would need to come and work in `dest` (null: nothing; remote hires never need one). Interns
 * come on study or exchange schemes, so they don't count here. */
export const hireNeed = (s: GameState, a: { cc: string; intern?: boolean }, role: string, salary: number, mode: string, dest: string) =>
  mode === "remote" || a.intern ? null : permitNeed(s, { cc: a.cc, role, salary }, dest);
/** [#18] What an employee would need to move to `dest`: nothing inside the country they already work in (their
 * current permit covers it), else the permit check for a transfer. */
export function moveNeed(s: GameState, p: Person, dest: string, salary = p.salary): RouteOffer | null {
  if (p.founder) return null;
  const here = s.offices.find((o) => o.id === p.office) ?? s.offices.find((o) => o.id === s.hq);
  // where they work now: the city they moved to, their office's; remote people live in their own country
  const city = p.city ?? (p.mode === "remote" ? undefined : here?.city),
    now = city ? cityById(city).cc : p.cc;
  if (now === dest) return null;
  return permitNeed(s, whoOf(s, p, salary), dest, true);
}
