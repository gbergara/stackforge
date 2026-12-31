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
import type { Agreement, Stance } from "./placements";
import { placedMap } from "./placements";
import { logistic } from "./models";
import { taskFit } from "./work";
import { contractShare } from "./contracts";
import { peopleById } from "./core";
import { tr } from "../i18n/core";
/** Working days a month (≈252 a year). */
export const BILL_DAYS = 21;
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
/** Chance the client renews at the end of the term. */
export const renewChance = (a: Pick<Agreement, "sat">) => logistic(a.sat, 0.08, 52);
/** Billable ÷ available days over the last three closed months and this one; null before there is anything to measure. */
export function utilizationOf(x: Sub): number | null {
  const u = x.util;
  if (!u) return null;
  const rows = [...u.log.slice(-3), { b: u.b, c: u.c }],
    c = rows.reduce((a, r) => a + r.c, 0);
  return c > 0 ? rows.reduce((a, r) => a + r.b, 0) / c : null;
}
