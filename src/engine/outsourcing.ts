// [#266] Outsourcing subsidiaries: real teams and people delivering Client work through a separate company.
// The parent keeps the group cash and payroll systems; this module computes the arm's standalone management P&L
// (client revenue actually received in the last 12 months, direct payroll, and an activity-based share of office cost)
// and handles spinning teams in and out.
import type { GameState, Person, Team } from "./types";
import type { Sub } from "./acquisitions";
import { employerSS } from "./ledger";
import { deskNeed, desksUsed, officeMonthly } from "./offices";
import { entityMonthly, entitySetupCost } from "./employment";
import { citiesIn, cityById, homeCityOf } from "./data/offices";
import { TOP_MGR, topRole } from "./data/people";
import { contractShare } from "./contracts";
import { agreementsOf, placedMap } from "./placements";
import { BILL_DAYS, STAFF_ROLES, utilizationOf } from "./staffing";
import { clamp } from "./models";
import { dateOf, person } from "./core";
import { tr } from "../i18n/core";

export type OutsourceSub = Sub & { kind: "outsourcing" };
export const isOutsourcingSub = (x: Sub): x is OutsourceSub => x.kind === "outsourcing";
export const outsourcingSubs = (s: GameState) => (s.subs ?? []).filter(isOutsourcingSub);

export interface SpinPlan {
  ok: true;
  team: Team;
  members: Person[];
  city: string;
  cc: string;
  cost: number;
}
export interface SpinLocation {
  /** stable key: `${country}:${city}` */
  key: string;
  cc: string;
  city: string;
  members: number;
  officeMembers: number;
  remoteMembers: number;
}
export type SpinCheck = SpinPlan | { ok: false; error: string };

const isLeader = (p: Person) => p.founder || topRole(p.role) || (p.track === "mgr" && p.level >= TOP_MGR);
/** Only client-delivery teams can become an outsourcing subsidiary: back-office and product teams stay in the parent. */
export const isClientDeliveryTeam = (t: Team) =>
  t.focus === "clients" ||
  !!t.duties?.includes("clients") ||
  t.alloc.some((a) => (a.target.kind === "contract" || a.target.kind === "bizdev") && (a.share ?? 0) > 0.001);

/** Places where this team can base its outsourcing subsidiary: where its people already work from an office, or
 * where remote members live (their country). To open in another office, move the team there first; to open in
 * another country, put someone remote there first. */
export function spinLocations(s: GameState, teamId: string): SpinLocation[] {
  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return [];
  const map = new Map<string, SpinLocation>();
  const add = (city: string, cc: string, remote: boolean) => {
    const key = `${cc}:${city}`;
    const l = map.get(key) ?? { key, cc, city, members: 0, officeMembers: 0, remoteMembers: 0 };
    l.members++;
    if (remote) l.remoteMembers++;
    else l.officeMembers++;
    map.set(key, l);
  };
  for (const id of team.members) {
    const p = s.people.find((x) => x.id === id);
    if (!p) continue;
    if (p.mode === "remote" && p.cc) {
      const pc = p.city ? cityById(p.city) : undefined;
      const homeOffice = s.offices.find((o) => cityById(o.city).cc === p.cc)?.city;
      const city =
        (pc && pc.cc === p.cc && pc.id) ||
        homeOffice ||
        citiesIn(p.cc)[0]?.id ||
        (cityById(homeCityOf(s)).cc === p.cc ? homeCityOf(s) : "");
      if (city) add(city, p.cc, true);
      continue;
    }
    const o = s.offices.find((x) => x.id === (p.office ?? s.hq)) ?? s.offices.find((x) => x.id === s.hq);
    if (o) {
      add(o.city, cityById(o.city).cc, false);
      continue;
    }
    const fallback = s.company?.city ?? homeCityOf(s);
    if (fallback) add(fallback, cityById(fallback).cc, false);
  }
  return [...map.values()].sort(
    (a, b) => b.members - a.members || b.officeMembers - a.officeMembers || a.cc.localeCompare(b.cc) || a.city.localeCompare(b.city),
  );
}

/** Check whether a team can become (or move into) an outsourcing subsidiary, and what it costs to set up. */
export function spinOutPlan(s: GameState, teamId: string, place?: string): SpinCheck {
  if (!s.company) return { ok: false, error: tr("Register a business first.") };
  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return { ok: false, error: tr("That team is gone.") };
  if (team.sub) return { ok: false, error: tr("This team already belongs to a subsidiary.") };
  if (!isClientDeliveryTeam(team))
    return {
      ok: false,
      error: tr("Only client-delivery teams can be spun out; product, Finance, PeopleOps and Legal teams stay in the parent company."),
    };
  const members = team.members.map((id) => s.people.find((p) => p.id === id)).filter((p): p is Person => !!p);
  if (!members.length) return { ok: false, error: tr("This team has nobody in it.") };
  const leaders = members.filter(isLeader);
  if (leaders.length)
    return {
      ok: false,
      error: tr("{{names}} must stay in the parent company: move them to another team first.", {
        names: leaders.map((p) => p.name).join(", "),
      }),
    };
  if (team.alloc.some((a) => a.target.kind === "product" && (a.share ?? 0) > 0.001))
    return {
      ok: false,
      error: tr("Move its product work to another team first: an outsourcing subsidiary delivers client work and services."),
    };
  const locations = spinLocations(s, teamId),
    chosen = place ? locations.find((l) => l.key === place) : locations[0];
  if (place && !chosen)
    return {
      ok: false,
      error: tr("The subsidiary can't start there yet: move someone to an office there first, or make them remote in that country."),
    };
  const fallback = s.company.city ?? homeCityOf(s),
    city = chosen?.city ?? fallback,
    cc = chosen?.cc ?? cityById(city)?.cc ?? s.company.cc ?? "ES";
  return { ok: true, team, members, city, cc, cost: entitySetupCost(cc, s) };
}

/** Suggested legal name for the spun-out arm: the parent company + the team name, trimmed to the name limit. */
export const defaultOutsourcingName = (s: GameState, teamName: string) => `${s.company?.name ?? teamName} ${teamName}`.trim().slice(0, 40);

export interface OutsourcingStats {
  teams: Team[];
  members: Person[];
  heads: number;
  monthlyPayroll: number;
  monthlyOffice: number;
  monthlyCost: number;
  revenue: number;
  monthlyRevenue: number;
  monthlyProfit: number;
  margin: number;
  growth: number;
  contracts: number;
  pipeline: number;
  owed: number;
  clients: number;
  received: number;
  /** yearly upkeep of the legal entity, a month */
  monthlyEntity: number;
  /** months the 12-month figures cover: fewer than 12 for a young company */
  months: number;
  /** average monthly cost over those months */
  avgCost: number;
}

/** Standalone management P&L for an outsourcing arm, from real people and real client receipts. */
export function outsourcingStats(s: GameState, x: Sub): OutsourcingStats {
  const teams = s.teams.filter((t) => t.sub === x.id),
    ids = new Set<string>();
  for (const t of teams) for (const id of t.members) ids.add(id);
  const members = [...ids].map((id) => person(s, id)).filter((p): p is Person => !!p);
  const monthlyPayroll = members.reduce((a, p) => a + (p.service != null ? 0 : p.salary * (1 + employerSS(s, p))), 0);
  // Activity-based costing: office rent is allocated by the desks each subsidiary member uses out of the desks
  // occupied in that office (Cooper & Kaplan, 1988, "Measure Costs Right", HBR).
  const desksByOffice = new Map<string, number>();
  for (const p of members) {
    if (p.mode === "remote") continue;
    const o = s.offices.find((v) => v.id === (p.office ?? s.hq));
    if (o) desksByOffice.set(o.id, (desksByOffice.get(o.id) ?? 0) + deskNeed(p.mode));
  }
  let monthlyOffice = 0;
  for (const [oid, need] of desksByOffice) {
    const o = s.offices.find((v) => v.id === oid);
    if (!o) continue;
    const used = Math.max(need, desksUsed(s, o));
    monthlyOffice += (officeMonthly(s, o) * need) / used;
  }
  const monthlyEntity = x.cc ? entityMonthly(x.cc) : 0,
    monthlyCost = monthlyPayroll + monthlyOffice + monthlyEntity;
  const log = x.revLog ?? [],
    recent = log.filter((e) => e.d > s.day - 365).reduce((a, e) => a + e.amt, 0),
    prior = log.filter((e) => e.d <= s.day - 365 && e.d > s.day - 730).reduce((a, e) => a + e.amt, 0);
  // [#350] a company younger than a year is measured over the months it has existed, against what those months cost
  const revenue = recent,
    months = clamp((s.day - x.since) / 30.4, 1, 12),
    costs = (x.costLog ?? []).filter((e) => e.d > s.day - 365),
    avgCost = costs.length ? (costs.reduce((a, e) => a + e.amt, 0) + monthlyCost) / (costs.length + 1) : monthlyCost,
    growth = prior > 0 ? clamp(recent / prior - 1, -0.5, 1) : 0,
    margin = revenue > 0 ? (revenue - avgCost * months) / revenue : 0;
  const contracts = s.contracts.filter((c) => c.sub === x.id),
    pipeline =
      contracts.reduce((a, c) => a + Math.max(0, c.pay - (c.paidDep ?? 0)), 0) +
      agreementsOf(x).reduce((a, g) => a + (g.days + (Math.max(0, g.end - s.day) / 30.4) * BILL_DAYS * g.people.length) * g.rate, 0),
    owed = s.receivables.filter((inv) => inv.sub === x.id && !inv.bad).reduce((a, inv) => a + inv.amt, 0),
    clients = new Set([...contracts.map((c) => c.client), ...agreementsOf(x).map((a) => a.client)]).size;
  return {
    teams,
    members,
    heads: members.length,
    monthlyPayroll,
    monthlyOffice,
    monthlyCost,
    revenue,
    monthlyEntity,
    months,
    avgCost,
    monthlyRevenue: revenue / months,
    monthlyProfit: revenue / months - avgCost,
    margin,
    growth,
    contracts: contracts.length,
    pipeline,
    owed,
    clients,
    received: x.earnedRev ?? 0,
  };
}

/** What each person of the company is doing right now. */
export type ArmState = "client" | "project" | "bench" | "lead" | "other";
export interface ArmPerson {
  p: Person;
  team: Team | null;
  state: ArmState;
  /** the client or project they are on */
  on: string;
  cost: number;
}
export interface OutsourcingCapacity {
  people: ArmPerson[];
  /** people who can be billed: engineers, designers, testers, ops (not the director, sales or back office) */
  billable: number;
  client: number;
  project: number;
  bench: number;
  benchCost: number;
  /** billable ÷ available days, last three months; null before the first working day */
  utilization: number | null;
  /** agreements and projects ending within 30 days */
  endingSoon: number;
}
/** Who is at a client, on a project or waiting for work, and what the waiting costs. */
export function outsourcingCapacity(s: GameState, x: Sub): OutsourcingCapacity {
  const at = placedMap(s),
    people: ArmPerson[] = [];
  for (const t of s.teams) {
    if (t.sub !== x.id) continue;
    const jobs = s.contracts.filter((c) => contractShare(s, c)?.team === t.id);
    for (const id of t.members) {
      const p = person(s, id);
      if (!p) continue;
      const seat = at.get(id),
        state: ArmState = seat
          ? "client"
          : id === x.md
            ? "lead"
            : !STAFF_ROLES[p.role]
              ? "other"
              : jobs.length && !p.activities.some((a) => a.detail?.kind === "waiting" && a.share > 0.9)
                ? "project"
                : "bench";
      people.push({
        p,
        team: t,
        state,
        on: seat ? seat.a.client : state === "project" ? jobs.map((c) => c.client).join(", ") : "",
        cost: p.service != null ? 0 : p.salary * (1 + employerSS(s, p)),
      });
    }
  }
  const n = (k: ArmState) => people.filter((v) => v.state === k).length,
    client = n("client"),
    project = n("project"),
    bench = n("bench");
  return {
    people,
    billable: client + project + bench,
    client,
    project,
    bench,
    benchCost: people.reduce((a, v) => a + (v.state === "bench" ? v.cost : 0), 0),
    utilization: utilizationOf(x),
    endingSoon:
      agreementsOf(x).filter((a) => a.end - s.day <= 30).length +
      s.contracts.filter((c) => c.sub === x.id && c.dl - (s.day - c.start) <= 30).length,
  };
}

const monthKey = (s: GameState, day: number) => {
  const d = dateOf(s, day);
  return `${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`;
};

export interface OutsourceMonth {
  key: string;
  y: number;
  m: number;
  revenue: number;
  cost: number;
  profit: number;
  payments: number;
  clients: number;
  heads: number;
}

/** Last N calendar months for the growth charts: client receipts by month, monthly team cost snapshot, profit. */
export function outsourcingMonths(s: GameState, x: Sub, months = 12): OutsourceMonth[] {
  const now = dateOf(s),
    stats = outsourcingStats(s, x),
    map = new Map<string, OutsourceMonth>();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1),
      key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`;
    map.set(key, {
      key,
      y: d.getFullYear(),
      m: d.getMonth(),
      revenue: 0,
      cost: 0,
      profit: 0,
      payments: 0,
      clients: 0,
      heads: x.heads ?? stats.heads,
    });
  }
  const costByMonth = new Map<string, { amt: number; heads: number }>();
  for (const e of x.costLog ?? []) costByMonth.set(monthKey(s, e.d), { amt: e.amt, heads: e.heads });
  const startKey = monthKey(s, x.since);
  for (const row of map.values()) {
    if (row.key < startKey) {
      row.cost = 0;
      row.heads = 0;
      continue;
    }
    const c = costByMonth.get(row.key);
    row.cost = c ? c.amt : stats.monthlyCost;
    row.heads = c ? c.heads : stats.heads;
  }
  const clientsByMonth = new Map<string, Set<string>>();
  for (const e of x.revLog ?? []) {
    const row = map.get(monthKey(s, e.d));
    if (!row) continue;
    row.revenue += e.amt;
    row.payments++;
    if (e.client) {
      const set = clientsByMonth.get(row.key) ?? new Set<string>();
      set.add(e.client);
      clientsByMonth.set(row.key, set);
    }
  }
  for (const row of map.values()) {
    row.clients = clientsByMonth.get(row.key)?.size ?? 0;
    row.profit = row.revenue - row.cost;
  }
  return [...map.values()];
}

export interface OutsourceCustomer {
  name: string;
  revenue: number;
  historical: number;
  share: number;
  payments: number;
  lastPaid: number | null;
  contracts: number;
  contractTitles: string[];
  /** people working there now under staffing agreements */
  seats: number;
  pipeline: number;
  owed: number;
  overdue: number;
  satisfaction: number | null;
  since: number | null;
  gigs: number;
  latePay: number;
  cc?: string;
  city?: string;
}

/** Customer-level revenue and relationship detail for an outsourcing subsidiary. */
export function outsourcingClients(
  s: GameState,
  x: Sub,
): { total: number; rows: OutsourceCustomer[]; unassigned: number; unassignedHistorical: number } {
  const log = x.revLog ?? [],
    recent = log.filter((e) => e.d > s.day - 365),
    total = recent.reduce((a, e) => a + e.amt, 0),
    unassigned = recent.filter((e) => !e.client).reduce((a, e) => a + e.amt, 0),
    unassignedHistorical = log.filter((e) => !e.client).reduce((a, e) => a + e.amt, 0),
    names = new Set<string>();
  for (const e of log) if (e.client) names.add(e.client);
  for (const c of s.contracts) if (c.sub === x.id) names.add(c.client);
  for (const a of agreementsOf(x)) names.add(a.client);
  for (const r of s.receivables) if (r.sub === x.id) names.add(r.client);
  const rows: OutsourceCustomer[] = [...names].map((name) => {
    const entries = log.filter((e) => e.client === name),
      revEntries = entries.filter((e) => e.d > s.day - 365),
      revenue = revEntries.reduce((a, e) => a + e.amt, 0),
      historical = entries.reduce((a, e) => a + e.amt, 0),
      contracts = s.contracts.filter((c) => c.sub === x.id && c.client === name),
      invoices = s.receivables.filter((r) => r.sub === x.id && r.client === name),
      rel = s.clients[name];
    return {
      name,
      revenue,
      historical,
      share: total > 0 ? revenue / total : 0,
      payments: entries.length,
      lastPaid: entries.length ? Math.max(...entries.map((e) => e.d)) : null,
      contracts: contracts.length,
      contractTitles: contracts.map((c) => c.title),
      pipeline: contracts.reduce((a, c) => a + Math.max(0, c.pay - (c.paidDep ?? 0)), 0),
      seats: agreementsOf(x).reduce((a, g) => a + (g.client === name ? g.people.length : 0), 0),
      owed: invoices.filter((r) => !r.bad).reduce((a, r) => a + r.amt, 0),
      overdue: invoices.filter((r) => !r.bad && r.due < s.day).length,
      satisfaction: rel ? Math.round(rel.sat) : null,
      since: rel ? rel.since : null,
      gigs: rel ? rel.gigs : 0,
      latePay: rel ? rel.latePay : 0,
      cc: rel?.cc,
      city: rel?.city,
    };
  });
  rows.sort(
    (a, b) =>
      b.revenue - a.revenue || b.historical - a.historical || b.pipeline - a.pipeline || b.owed - a.owed || a.name.localeCompare(b.name),
  );
  return { total, rows, unassigned, unassignedHistorical };
}

/** People in outsourcing subsidiaries are already in s.people; acquired subsidiaries add abstract heads on top. */
export function subHeads(s: GameState, x: Sub): number {
  if (!isOutsourcingSub(x)) return x.heads;
  const ids = new Set<string>();
  for (const t of s.teams) if (t.sub === x.id) for (const id of t.members) ids.add(id);
  return ids.size;
}
/** Extra group headcount from abstract acquired subsidiaries; outsourcing teams are already in s.people. */
export function groupSubHeads(s: GameState): number {
  return (s.subs ?? []).reduce((a, x) => a + (isOutsourcingSub(x) ? 0 : x.heads), 0);
}
