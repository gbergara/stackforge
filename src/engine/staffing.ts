// [#266] An outsourcing company's own business: staffing agreements. Clients rent named people by the day for months; the
// company bills the days they work, keeps its own reputation and account, and is run by a managing director.
//
// Price: cost-plus. Direct cost (market salary + employer social security) ÷ (1 − gross margin), with the 25.5% gross
//   margin Kforce reports on its staffing (Flex) business for 2024. Half of the cost is priced where the company is, half
//   where the group's clients are, as client work already does: a company in a cheaper country keeps the difference.
// Demand: requests arrive as a Poisson process; the rate follows the economy, reputation, sales effort (ADBUDG, Little
//   1970) and happy clients, with a constant price elasticity (Marshall 1890).
// Satisfaction: expectancy disconfirmation (Oliver 1980): performance against what the client expected, exponentially
//   smoothed (Brown 1959). Renewal: a logistic choice on satisfaction (McFadden 1974).
// Utilization: billable days ÷ available days, the measure professional-services firms run on; SPI Research calls 75%
//   healthy (2025: 66% on average).
import type { GameState, Person, RoleId, TaskKind } from "./types";
import type { Sub } from "./acquisitions";
import type { Agreement, StaffRequest, Stance } from "./placements";
import { agreementsOf, placedMap } from "./placements";
import { hqCountry } from "./ledger";
import { ssRate } from "./data/countries";
import { JOB_NEED, roleOf } from "./data/people";
import { marketRole } from "./wages";
import { levelIn } from "./career";
import { demand } from "./macro";
import { adbudg, clamp, ewma, logistic } from "./models";
import { taskFit } from "./work";
import { contractShare, ensureClient, pickClient, reliability } from "./contracts";
import { dateOf, dow, feed, fmt$, peopleById, rng, uid, year } from "./core";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";

export const STAFF_MARGIN = 0.255;
/** Working days a month (≈252 a year). */
export const BILL_DAYS = 21;
export const PRICE_ELASTICITY = 2;
export const UTIL_TARGET = 0.75;
export const STANCES: Record<Stance, { l: string; f: number; tip: string }> = {
  value: { l: "Low price", f: 0.9, tip: "10% under the market: about a quarter more requests, thin margins." },
  market: { l: "Market price", f: 1, tip: "What staffing firms charge: cost plus their usual margin." },
  premium: { l: "Premium", f: 1.15, tip: "15% over the market: about a quarter fewer requests, better margins." },
};
export const stanceLabels = () => [
  tr("Low price"),
  tr("Market price"),
  tr("Premium"),
  tr("10% under the market: about a quarter more requests, thin margins."),
  tr("What staffing firms charge: cost plus their usual margin."),
  tr("15% over the market: about a quarter fewer requests, better margins."),
];
/** What each role does at a client, and the year clients start asking for it. */
export const STAFF_ROLES: Partial<Record<RoleId, { task: TaskKind; from: number }>> = {
  backend: { task: "Backend", from: 1996 },
  frontend: { task: "Frontend", from: 1996 },
  fullstack: { task: "Backend", from: 1996 },
  designer: { task: "Design", from: 1996 },
  ops: { task: "Ops", from: 1996 },
  qa: { task: "QA", from: 1998 },
  mobile: { task: "Mobile", from: 2008 },
};
const DEVS: RoleId[] = ["backend", "frontend", "fullstack"];
const stanceOf = (x: Sub) => STANCES[x.stance ?? "market"].f;
/** Its own standing with clients, 0–100; a new company starts on half of the group's name. */
export const armRep = (s: GameState, x: Sub) => x.rep ?? Math.round(s.rep * 0.5);

export function rosterOf(s: GameState, x: Sub): Person[] {
  const by = peopleById(s),
    ids = new Set(s.teams.filter((t) => t.sub === x.id).flatMap((t) => t.members));
  return [...ids].map((id) => by.get(id)).filter((p): p is Person => !!p);
}
/** Who runs it: the person you named, while they still work there. */
export const directorOf = (s: GameState, x: Sub): Person | null => (x.md ? (rosterOf(s, x).find((p) => p.id === x.md) ?? null) : null);
export const directorSkill = (p: Person) => 0.5 * (p.lead ?? 0) + 0.5 * p.sk[3];

/** Price of one person-day for a role at a skill level. */
export function billRate(s: GameState, x: Sub, role: RoleId, need: number): number {
  const lvl = Math.max(0, levelIn(need)),
    lo = JOB_NEED[lvl],
    hi = JOB_NEED[lvl + 1] ?? 100,
    up = clamp((need - lo) / Math.max(1, hi - lo), 0, 1), // between two levels the pay is interpolated
    y = year(s),
    pay = (cc: string, l: number) => marketRole(s, { cc }, role, Math.min(l, JOB_NEED.length - 1), s.day, true),
    cost = (cc: string) => (pay(cc, lvl) * (1 - up) + pay(cc, lvl + 1) * up) * (1 + ssRate(cc, y)),
    home = hqCountry(s);
  return Math.round(((0.5 * cost(x.cc ?? home) + 0.5 * cost(home)) / (1 - STAFF_MARGIN) / BILL_DAYS) * stanceOf(x));
}
/** How well someone fits a role a client asks for (0–100); null when it isn't work their role does. */
export function fitFor(p: Person, role: RoleId): number | null {
  const r = STAFF_ROLES[role];
  if (!r || !(p.role === role || (DEVS.includes(p.role) && DEVS.includes(role)))) return null;
  return taskFit(p, r.task, null);
}
/** People the company could send, best match first: good enough, and no better than needed. Each team keeps the people its
 * running projects can use, its strongest first (`onProject`): you can still send them, the company won't
 * do it by itself. */
export function candidatesFor(s: GameState, x: Sub, r: { role: RoleId; need: number }) {
  const placed = placedMap(s),
    by = peopleById(s),
    kept = new Set<string>(),
    core = (p: Person) => fitFor(p, p.role) ?? 0;
  for (const t of s.teams) {
    if (t.sub !== x.id) continue;
    const jobs = s.contracts.map((c) => ({ c, at: contractShare(s, c) })).filter((j) => j.at?.team === t.id);
    if (!jobs.length) continue;
    const here = t.members
      .map((id) => by.get(id))
      .filter((p): p is Person => !!p && !placed.has(p.id) && p.id !== x.md && !!STAFF_ROLES[p.role])
      .sort((a, b) => core(b) - core(a) || a.id.localeCompare(b.id));
    // a job uses at most one person per kind of work left (the same parallel limit its estimate uses)
    const keep = jobs.reduce((a, { c }) => a + Math.max(1, new Set(c.tasks.filter((v) => v.done < v.total).map((v) => v.kind)).size), 0);
    for (const p of here.slice(0, keep)) kept.add(p.id);
  }
  return rosterOf(s, x)
    .filter((p) => p.id !== x.md && !p.founder && !p.notice && p.service == null && !placed.has(p.id))
    .map((p) => ({ p, fit: fitFor(p, r.role), onProject: kept.has(p.id) }))
    .filter((c): c is { p: Person; fit: number; onProject: boolean } => c.fit != null && c.fit >= r.need * 0.9)
    .sort((a, b) => Number(a.onProject) - Number(b.onProject) || a.fit - b.fit || a.p.id.localeCompare(b.p.id));
}

/** Sales effort for the company: its own people looking for clients, and half of its director's time. */
export function salesEffort(s: GameState, x: Sub): number {
  const md = directorOf(s, x);
  return (
    rosterOf(s, x).reduce((a, p) => a + p.activities.reduce((b, q) => b + (q.detail?.kind === "bizdev" ? (q.output ?? 0) : 0), 0), 0) +
    (md ? (0.5 * directorSkill(md)) / 100 : 0)
  );
}
/** Requests expected per working day. */
export function requestRate(s: GameState, x: Sub): number {
  const happy = agreementsOf(x).filter((a) => a.sat >= 70).length;
  return (
    demand(s) *
    (0.01 + armRep(s, x) / 1500 + adbudg(x.sales ?? salesEffort(s, x), 0, 0.2, 1.2, 1) + 0.003 * happy) *
    Math.pow(stanceOf(x), -PRICE_ELASTICITY)
  );
}
const TERMS = [3, 6, 9, 12];
export function makeRequest(s: GameState, x: Sub): StaffRequest {
  const r = rng(s),
    y = year(s),
    crew = rosterOf(s, x),
    have = crew.map((p) => p.role),
    roles = (Object.keys(STAFF_ROLES) as RoleId[]).filter((k) => STAFF_ROLES[k]!.from <= y),
    role = r.weighted(roles, (k) => 1 + 3 * have.filter((h) => h === k).length),
    big = r.chance(armRep(s, x) / 150),
    [ctype, client] = pickClient(s, big),
    // clients ask for the kind of people the company is known for: around what its people in that role can do
    fits = crew.map((p) => fitFor(p, role)).filter((v): v is number => v != null),
    known = fits.length ? fits.reduce((a, v) => a + v, 0) / fits.length : 50,
    need = Math.round(clamp(r.gauss(known, 8), 20, 90));
  return {
    id: uid(s, "rq"),
    client,
    ctype,
    big,
    role,
    seats: Math.min(6, 1 + r.poisson(armRep(s, x) / 60)),
    need,
    rate: billRate(s, x, role, need),
    term: r.weighted(TERMS, (t) => ({ 3: 3, 6: 4, 9: 1, 12: 2 })[t as 3]),
    arr: s.day,
    exp: s.day + 21,
  };
}
/** Sign a request with these people (or the best match). It can start with fewer people than asked: a month to fill the rest. */
export function signRequest(s: GameState, subId: string, reqId: string, people?: string[], auto = false): string {
  const x = (s.subs ?? []).find((v) => v.id === subId),
    q = x?.requests?.find((v) => v.id === reqId);
  if (!x || !q) return tr("That request is gone.");
  const can = candidatesFor(s, x, q).filter((c) => !auto || !c.onProject),
    pick = (people ? can.filter((c) => people.includes(c.p.id)) : can).slice(0, q.seats);
  if (!pick.length) return tr("Nobody free in {{name}} fits this request.", { name: x.name });
  const a: Agreement = {
    id: uid(s, "ag"),
    client: q.client,
    ctype: q.ctype,
    big: q.big,
    role: q.role,
    seats: q.seats,
    need: q.need,
    rate: q.rate,
    start: s.day,
    end: s.day + Math.round(q.term * 30.4),
    term: q.term,
    people: pick.map((c) => c.p.id),
    sat: 65,
    days: 0,
    billed: 0,
    ...(pick.length < q.seats ? { empty: s.day } : {}),
  };
  ensureClient(s, q);
  (x.deals ??= []).push(a);
  x.requests = x.requests!.filter((v) => v !== q);
  feed(
    s,
    "good",
    feedMsg("{{name}} signed {{client}}", { name: x.name, client: q.client }),
    feedMsg("{{n}} of {{seats}} people for {{term}} months at {{rate}} a day each, invoiced monthly.", {
      n: pick.length,
      seats: q.seats,
      term: q.term,
      rate: fmt$(q.rate),
    }),
  );
  return tr("Signed {{client}}: {{n}} of {{seats}} people start today.", { client: q.client, n: pick.length, seats: q.seats });
}
export function declineRequest(s: GameState, subId: string, reqId: string): string {
  const x = (s.subs ?? []).find((v) => v.id === subId);
  if (x?.requests) x.requests = x.requests.filter((q) => q.id !== reqId);
  return "";
}
/** Send someone to an open seat, or bring them back. */
export function setSeat(s: GameState, subId: string, dealId: string, pid: string, on: boolean): string {
  const x = (s.subs ?? []).find((v) => v.id === subId),
    a = x?.deals?.find((v) => v.id === dealId);
  if (!x || !a) return tr("That agreement is over.");
  if (!on) {
    if (!a.people.includes(pid)) return "";
    a.people = a.people.filter((id) => id !== pid);
    a.empty ??= s.day;
    return tr("Their seat at {{client}} is empty: the client waits 30 days for a replacement.", { client: a.client });
  }
  if (a.people.length >= a.seats) return tr("Every seat at {{client}} is taken.", { client: a.client });
  if (!candidatesFor(s, x, a).some((c) => c.p.id === pid)) return tr("They don't fit this client's request, or they're busy at another.");
  a.people.push(pid);
  if (a.people.length >= a.seats) a.empty = undefined;
  return "";
}
function billAgreement(s: GameState, x: Sub, a: Agreement) {
  const amt = Math.round(a.days * a.rate);
  if (amt <= 0) return;
  const r = rng(s),
    rel = reliability(s, a.client),
    due = s.day + 30;
  s.receivables.push({
    id: uid(s, "inv"),
    client: a.client,
    title: tr("{{role}}: {{days}} days", { role: roleOf(a.role).l, days: a.days }),
    amt,
    issued: s.day,
    due,
    pays: due + (r.chance(rel) ? 0 : Math.round(r.exponential(20)) + 3),
    bad: r.chance((1 - rel) * 0.15),
    note: tr("Staffing, {{days}} days at {{rate}}", { days: a.days, rate: fmt$(a.rate) }),
    sub: x.id,
  });
  a.billed += amt;
  x.staffLog = [...(x.staffLog ?? []).filter((e) => e.d > s.day - 730), { d: s.day, amt }];
  a.days = 0;
}
/** Close one agreement: bill what's left, and the people are free again. */
function finish(s: GameState, x: Sub, a: Agreement) {
  billAgreement(s, x, a);
  x.deals = agreementsOf(x).filter((v) => v !== a);
  const rep = armRep(s, x),
    next = clamp(ewma(rep, a.sat, 0.15), 0, 100);
  x.rep = a.sat < 50 ? Math.min(rep, next) : next; // an unhappy client never improves a small company's name
  const c = s.clients[a.client];
  if (c) c.sat = clamp(ewma(c.sat, a.sat, 0.4), 0, 100);
}
/** Walking out early breaks a promise: the client is unhappy and people hear about it. */
export function endAgreement(s: GameState, subId: string, dealId: string): string {
  const x = (s.subs ?? []).find((v) => v.id === subId),
    a = x?.deals?.find((v) => v.id === dealId);
  if (!x || !a) return tr("That agreement is over.");
  a.sat = Math.min(a.sat, 20);
  finish(s, x, a);
  return tr("You ended the agreement with {{client}}. They won't forget it soon.", { client: a.client });
}
/** The company is closing: every agreement stops. */
export function endAllAgreements(s: GameState, x: Sub) {
  for (const a of agreementsOf(x).slice()) endAgreement(s, x.id, a.id);
  x.requests = [];
}
/** Chance the client renews at the end of the term. */
export const renewChance = (a: Pick<Agreement, "sat">) => logistic(a.sat, 0.08, 52);

const perform = (p: Person, role: RoleId) => (fitFor(p, role) ?? 0) * Math.min(1.15, p.morale / 75);
function satisfy(s: GameState, a: Agreement) {
  const by = peopleById(s),
    got = Array.from({ length: a.seats }, (_, i) => {
      const p = a.people[i] ? by.get(a.people[i]) : undefined;
      return p ? clamp(62 + (perform(p, a.role) - a.need), 0, 100) : 20;
    });
  a.sat = clamp(ewma(a.sat, got.reduce((q, v) => q + v, 0) / Math.max(1, got.length), 0.35), 0, 100);
}

/** Daily, after the day's work: days billed, utilization, requests, seats, invoices and renewals. */
export function staffingTick(s: GameState) {
  for (const x of s.subs ?? []) {
    if (x.kind !== "outsourcing") continue;
    const roster = rosterOf(s, x),
      by = new Map(roster.map((p) => [p.id, p])),
      weekday = dow(s) >= 1 && dow(s) <= 5,
      first = dateOf(s).getDate() === 1;
    if (x.md && !by.has(x.md)) x.md = undefined;
    // people who left the company, or went back to the parent, leave their seat
    for (const a of agreementsOf(x)) {
      const n = a.people.length;
      a.people = a.people.filter((id) => by.has(id) && by.get(id)!.service == null && id !== x.md);
      if (a.people.length < n) {
        a.empty ??= s.day;
        feed(
          s,
          "bad",
          feedMsg("Empty seat at {{client}}", { client: a.client }),
          feedMsg("{{name}} has 30 days to send someone else before the client cancels it.", { name: x.name }),
        );
      }
    }
    if (weekday) {
      const at = new Map(agreementsOf(x).flatMap((a) => a.people.map((id) => [id, a] as const)));
      const u = (x.util ??= { b: 0, c: 0, log: [] });
      for (const p of roster) {
        if (!p.hours || p.id === x.md || !STAFF_ROLES[p.role]) continue;
        const a = at.get(p.id);
        if (a) a.days++;
        u.c++;
        u.b += a
          ? 1
          : Math.min(
              1,
              p.activities.reduce((q, v) => q + (v.target?.kind === "contract" && v.detail?.kind === "task" ? v.share : 0), 0),
            );
      }
      // smoothed over about a month, so one holiday or one idle day doesn't swing demand
      x.sales = ewma(x.sales ?? salesEffort(s, x), salesEffort(s, x), 0.1);
    }
    x.requests = (x.requests ?? []).filter((q) => q.exp > s.day);
    if (weekday && s.company && roster.length) {
      const r = rng(s);
      for (let k = r.poisson(requestRate(s, x)); k > 0 && x.requests.length < 5; k--) {
        const q = makeRequest(s, x);
        x.requests.push(q);
        if (x.auto === false)
          feed(
            s,
            "",
            feedMsg("{{client}} asks {{name}} for people", { client: q.client, name: x.name }),
            feedMsg("{{seats}} × {{role}} for {{term}} months at {{rate}} a day each.", {
              seats: q.seats,
              role: roleOf(q.role).l,
              term: q.term,
              rate: fmt$(q.rate),
            }),
          );
      }
    }
    if (x.auto !== false && weekday) {
      for (const a of agreementsOf(x))
        for (const c of a.people.length < a.seats ? candidatesFor(s, x, a) : [])
          if (!c.onProject && a.people.length < a.seats) setSeat(s, x.id, a.id, c.p.id, true);
      const best = x.requests.slice().sort((a, b) => b.rate - a.rate);
      for (const q of best) signRequest(s, x.id, q.id, undefined, true);
    }
    for (const a of agreementsOf(x).slice()) {
      if (first) {
        satisfy(s, a);
        billAgreement(s, x, a);
      }
      if (a.empty != null && s.day - a.empty >= 30) {
        a.sat = Math.max(0, a.sat - 10);
        a.seats = a.people.length;
        a.empty = undefined;
        if (!a.seats) {
          finish(s, x, a);
          feed(
            s,
            "bad",
            feedMsg("{{client}} left {{name}}", { client: a.client, name: x.name }),
            feedMsg("Their seat stayed empty for a month."),
          );
          continue;
        }
      }
      if (s.day < a.end) continue;
      if (rng(s).chance(renewChance(a))) {
        a.end = s.day + Math.round(a.term * 30.4);
        a.rate = billRate(s, x, a.role, a.need);
        a.renewals = (a.renewals ?? 0) + 1;
        feed(
          s,
          "good",
          feedMsg("{{client}} renewed with {{name}}", { client: a.client, name: x.name }),
          feedMsg("{{term}} more months at {{rate}} a day each.", { term: a.term, rate: fmt$(a.rate) }),
        );
      } else {
        const n = a.people.length;
        finish(s, x, a);
        feed(
          s,
          "",
          feedMsg("{{client}} didn't renew with {{name}}", { client: a.client, name: x.name }),
          feedMsg("People back on the bench: {{n}}.", { n }),
        );
      }
    }
    if (first && x.util && x.util.c > 0) {
      x.util.log = [...x.util.log, { d: s.day, b: x.util.b, c: x.util.c }].slice(-24);
      x.util.b = 0;
      x.util.c = 0;
    }
  }
}
/** Billable ÷ available days over the last three closed months and this one; null before there is anything to measure. */
export function utilizationOf(x: Sub): number | null {
  const u = x.util;
  if (!u) return null;
  const rows = [...u.log.slice(-3), { b: u.b, c: u.c }],
    c = rows.reduce((a, r) => a + r.c, 0);
  return c > 0 ? rows.reduce((a, r) => a + r.b, 0) / c : null;
}
