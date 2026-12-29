// [#266] Outsourcing subsidiaries: real teams and people delivering Client work through a separate company.
// The parent keeps the group cash and payroll systems; this module computes the arm's standalone management P&L
// (client revenue actually received in the last 12 months, direct payroll, and an activity-based share of office cost)
// and handles spinning teams in and out.
import type { GameState, Person, Team } from "./types";
import type { Sub } from "./acquisitions";
import { earn, employerSS, hasEntity, spend } from "./ledger";
import { recordExit } from "./exits";
import { recordMaEvent } from "./maHistory";
import { dropRefs, localMarket } from "./people";
import { deskNeed, desksUsed, officeMonthly } from "./offices";
import { entityMonthly, entitySetupCost, entitySetupDays } from "./employment";
import { citiesIn, cityById, homeCityOf, priceLevel } from "./data/offices";
import { TOP_MGR } from "./data/people";
import { dayRate } from "./data/gigs";
import { contractShare, gigPayFor, offerEta, slowdown, takeOffer, teamMeetsBar } from "./contracts";
import { agreementsOf, placedMap, placementOf, type Stance } from "./placements";
import { BILL_DAYS, STAFF_ROLES, STANCES, endAllAgreements, rosterOf, utilizationOf } from "./staffing";
import { clamp } from "./models";
import { dateOf, dow, expireDecisions, feed, fmt$, person, uid, year } from "./core";
import { feedMsg } from "../i18n/messages";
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

const isLeader = (p: Person) => p.founder || p.role === "ceo" || p.role === "coo" || (p.track === "mgr" && p.level >= TOP_MGR);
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

/** A spun-out team leaves its parent organization: parent directors must not reassign its work or contracts. */
function detachFromOrgs(s: GameState, teamId: string) {
  for (const o of s.orgs ?? []) o.teams = o.teams.filter((id) => id !== teamId);
}

/** Suggested legal name for the spun-out arm: the parent company + the team name, trimmed to the name limit. */
export const defaultOutsourcingName = (s: GameState, teamName: string) => `${s.company?.name ?? teamName} ${teamName}`.trim().slice(0, 40);

/** Create an outsourcing subsidiary around a real team (people stay in their team and keep their tenure). */
export function spinOutSub(s: GameState, teamId: string, rawName: string, place?: string): string {
  const plan = spinOutPlan(s, teamId, place);
  if (!plan.ok) return plan.error;
  const name = rawName.trim().slice(0, 40) || defaultOutsourcingName(s, plan.team.name);
  if ((s.subs ?? []).some((x) => x.name.toLowerCase() === name.toLowerCase()) || s.company?.name.toLowerCase() === name.toLowerCase())
    return tr("There's already a company with that name.");
  if (s.cash < plan.cost)
    return tr("Setting up the subsidiary costs {{v0}}. Your business has {{v1}}.", { v0: fmt$(plan.cost), v1: fmt$(s.cash) });
  // [#350] a country where you have no company yet: employing people there waits for the registration, as everywhere else
  const waits = !hasEntity(s, plan.cc, false);
  spend(s, "Admin|Entity set-up", plan.cost, `Setting up ${name}`);
  const x: OutsourceSub = {
    id: uid(s, "sub"),
    name,
    cc: plan.cc,
    city: plan.city,
    what: "an outsourcing delivery company",
    rev: 0,
    margin: 0,
    heads: plan.members.length,
    products: 0,
    since: s.day,
    paid: plan.cost,
    g: 0,
    earned: 0,
    earnedRev: 0,
    revLog: [],
    costLog: [],
    auto: true,
    kind: "outsourcing",
    color: plan.team.color,
    stance: "market",
    rep: Math.round(s.rep * 0.5),
    acct: -plan.cost,
    deals: [],
    requests: [],
    ...(waits ? { ready: s.day + entitySetupDays(s, plan.cc) } : {}),
  };
  (s.subs ??= []).push(x);
  plan.team.sub = x.id;
  detachFromOrgs(s, plan.team.id);
  // Existing contracts allocated to this team become contracts of the subsidiary from now on.
  const contractIds = new Set(
    plan.team.alloc.filter((a) => a.target.kind === "contract").map((a) => (a.target.kind === "contract" ? a.target.id : "")),
  );
  for (const c of s.contracts) if (contractIds.has(c.id)) c.sub = x.id;
  feed(
    s,
    "good",
    feedMsg("Spun out {{name}}", { name }),
    feedMsg("{{team}} now delivers client work through the subsidiary: {{heads}} people, with dedicated teams, hiring and its own P&L.", {
      team: plan.team.name,
      heads: plan.members.length,
    }),
  );
  return tr("{{name}} is now an outsourcing subsidiary with {{heads}} people.", { name, heads: plan.members.length });
}

/** Move an eligible parent team into an existing outsourcing subsidiary. */
export function moveTeamIntoSub(s: GameState, teamId: string, subId: string): string {
  const x = (s.subs ?? []).find((v) => v.id === subId && isOutsourcingSub(v));
  if (!x) return tr("That subsidiary is gone.");
  const plan = spinOutPlan(s, teamId);
  if (!plan.ok) return plan.error;
  plan.team.sub = x.id;
  detachFromOrgs(s, plan.team.id);
  const contractIds = new Set(
    plan.team.alloc.filter((a) => a.target.kind === "contract").map((a) => (a.target.kind === "contract" ? a.target.id : "")),
  );
  for (const c of s.contracts) if (contractIds.has(c.id)) c.sub = x.id;
  return tr("{{team}} now works for {{name}}.", { team: plan.team.name, name: x.name });
}

/** Move one subsidiary team back under the parent company. Its client contracts go with it. */
export function returnTeamToParent(s: GameState, teamId: string): string {
  const t = s.teams.find((v) => v.id === teamId);
  if (!t?.sub) return "";
  const x = (s.subs ?? []).find((v) => v.id === t.sub && isOutsourcingSub(v));
  if (!x) {
    t.sub = undefined;
    return "";
  }
  if (s.teams.filter((v) => v.sub === x.id).length <= 1)
    return tr("{{name}} needs at least one team: close the subsidiary instead.", { name: x.name });
  const contractIds = new Set(
    t.alloc.filter((a) => a.target.kind === "contract").map((a) => (a.target.kind === "contract" ? a.target.id : "")),
  );
  t.sub = undefined;
  for (const c of s.contracts) if (contractIds.has(c.id)) c.sub = undefined;
  refreshOutsourcingSub(s, x);
  return tr("{{team}} returned to the parent company.", { team: t.name });
}

/** Close an outsourcing subsidiary: its teams return to the parent; the people are never silently sold or removed. */
export function dissolveOutsourcingSub(s: GameState, id: string): string {
  const x = (s.subs ?? []).find((v) => v.id === id && isOutsourcingSub(v));
  if (!x) return "";
  endAllAgreements(s, x);
  for (const t of s.teams) if (t.sub === id) t.sub = undefined;
  for (const c of s.contracts) if (c.sub === id) c.sub = undefined;
  for (const inv of s.receivables) if (inv.sub === id) inv.sub = undefined;
  s.subs = (s.subs ?? []).filter((v) => v !== x);
  feed(s, "", feedMsg("Closed {{name}}", { name: x.name }), feedMsg("Its teams and client contracts moved back to the parent company."));
  return tr("{{name}} closed; its teams are back in the parent company.", { name: x.name });
}

/** [#356] Sell the company as a going concern. Its people go with it on the contracts they have, tenure included (transfer of
 * undertakings: Directive 2001/23/EC; Spain ET art. 44), so nobody is owed severance. The buyer takes on its clients and
 * unfinished work; invoices already sent are still paid to you. */
export function sellOutsourcingSub(s: GameState, x: OutsourceSub, price: number): string {
  const teams = s.teams.filter((t) => t.sub === x.id),
    ids = new Set(teams.flatMap((t) => t.members)),
    people = s.people.filter((p) => ids.has(p.id) && !p.founder),
    st = outsourcingStats(s, x);
  recordMaEvent(s, {
    kind: "sold",
    targetId: x.id,
    targetName: x.name,
    targetCc: x.cc,
    targetCity: x.city,
    founded: x.founded,
    what: x.what,
    price,
    rev: Math.round(st.revenue),
    heads: people.length,
    products: 0,
    subId: x.id,
    status: "sold",
  });
  for (const p of people) {
    recordExit(s, p, "sold", { pay: p.salary / Math.max(1, localMarket(s, p)) });
    Object.assign(s.exits!.at(-1)!, { to: x.name, replaced: true });
  }
  const gone = new Set(people),
    out = new Set(s.contracts.filter((c) => c.sub === x.id).map((c) => c.id));
  s.people = s.people.filter((p) => !gone.has(p));
  for (const p of people) dropRefs(s, p);
  for (const t of teams) detachFromOrgs(s, t.id);
  s.teams = s.teams.filter((t) => !teams.includes(t));
  s.jobs = s.jobs.filter((j) => !teams.some((t) => t.id === j.team));
  s.contracts = s.contracts.filter((c) => !out.has(c.id));
  for (const t of s.teams) t.alloc = t.alloc.filter((a) => a.target.kind !== "contract" || !out.has(a.target.id));
  for (const inv of s.receivables) if (inv.sub === x.id) inv.sub = undefined;
  s.subs = (s.subs ?? []).filter((v) => v !== x);
  earn(s, "Asset sales|" + x.name, price, "sold a subsidiary");
  expireDecisions(s);
  feed(
    s,
    "",
    feedMsg("You sold {{name}}", { name: x.name }),
    feedMsg("{{v0}}. Its {{n}} people went with it and keep their contracts. Invoices already sent are still paid to you.", {
      v0: fmt$(price),
      n: people.length,
    }),
  );
  return tr("{{name}} sold for {{v0}}.", { name: x.name, v0: fmt$(price) });
}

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

/** Name, colour, director and prices of the company. */
export function setOutsourcing(s: GameState, id: string, v: { name?: string; color?: string; md?: string; stance?: Stance }): string {
  const x = (s.subs ?? []).find((z) => z.id === id && isOutsourcingSub(z));
  if (!x) return tr("That subsidiary is gone.");
  if (v.name != null) {
    const name = v.name.trim().slice(0, 40);
    if (!name) return tr("Give the company a name.");
    if (
      (s.subs ?? []).some((y) => y !== x && y.name.toLowerCase() === name.toLowerCase()) ||
      s.company?.name.toLowerCase() === name.toLowerCase()
    )
      return tr("There's already a company with that name.");
    x.name = name;
  }
  if (v.color && /^#[0-9a-f]{6}$/i.test(v.color)) x.color = v.color;
  if (v.stance && STANCES[v.stance]) x.stance = v.stance;
  if (v.md != null) {
    if (!v.md) x.md = undefined;
    else {
      const p = rosterOf(s, x).find((q) => q.id === v.md);
      if (!p) return tr("The director must work at the company.");
      if (placementOf(s, p.id)) return tr("{{name}} works at a client: bring them back before they run the company.", { name: p.name });
      x.md = p.id;
      return tr("{{name}} runs {{company}} now.", { name: p.name, company: x.name });
    }
  }
  return "";
}

/** Update the stored summary fields used by ranking and valuation (called monthly by subsMonth). */
export function refreshOutsourcingSub(s: GameState, x: Sub): OutsourcingStats {
  const st = outsourcingStats(s, x);
  x.rev = st.revenue;
  x.margin = clamp(st.margin, -0.5, 0.6);
  x.g = st.growth;
  x.heads = st.heads;
  x.products = 0;
  const key = monthKey(s, s.day),
    log = (x.costLog ??= []);
  if (!log.some((e) => monthKey(s, e.d) === key)) log.push({ d: s.day, amt: Math.round(st.monthlyCost), heads: st.heads });
  if (log.length > 24) x.costLog = log.slice(-24);
  return st;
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

/** Let an outsourcing arm take fitting client offers by itself (default on for newly spun-out arms). */
export function setOutsourcingAuto(s: GameState, id: string, v: boolean): string {
  const x = (s.subs ?? []).find((z) => z.id === id && isOutsourcingSub(z));
  if (!x) return "";
  x.auto = v;
  return v
    ? tr("{{name}} will take fitting client work automatically.", { name: x.name })
    : tr("{{name}} paused automatic client work.", { name: x.name });
}

/** Its account in the group's cash pool (notional cash pooling: the group keeps one bank balance and each company's share
 * of it is tracked): receipts are added when clients pay, and each day takes its share of the monthly cost. */
function accountDay(s: GameState) {
  for (const x of s.subs ?? []) {
    if (!isOutsourcingSub(x)) continue;
    const st = outsourcingStats(s, x);
    // older saves start from an estimate: what it received minus today's cost for every month since it was founded
    x.acct ??= Math.round((x.earnedRev ?? 0) - x.paid - (st.avgCost * (s.day - x.since)) / 30.4);
    x.acct -= (st.monthlyCost * 12) / 365;
  }
}
/** Daily: each auto outsourcing arm takes at most one fitting offer, within team capacity and at a safe day rate. */
export function autoOutsourcingTick(s: GameState) {
  accountDay(s);
  if (dow(s) === 0 || dow(s) === 6) return;
  const away = placedMap(s);
  for (const x of s.subs ?? []) {
    if (!isOutsourcingSub(x) || x.auto === false) continue;
    const teams = s.teams.filter((t) => t.sub === x.id && t.members.length),
      offers = s.offers.filter((o) => !o.skip);
    if (!teams.length || !offers.length) continue;
    const city = cityById(x.city ?? homeCityOf(s)),
      floor = dayRate(year(s)) * (city?.pay ?? priceLevel(s)) * 0.75;
    const picks: { t: Team; o: (typeof offers)[number]; score: number }[] = [];
    for (const t of teams) {
      const here = t.members.filter((id) => !away.has(id) && id !== x.md).length;
      if (!here) continue;
      const lim = Math.max(1, Math.ceil(here / 3)),
        mine = s.contracts.filter((c) => contractShare(s, c)?.team === t.id).length;
      if (mine >= lim) continue;
      for (const o of offers) {
        const day = gigPayFor(s, o) / Math.max(1, o.d);
        // [#350] only work it can deliver with a quarter of the time to spare, without making the jobs it already has late
        const share = 1 / (mine + 1);
        if (day < floor || !teamMeetsBar(s, t.id, o).ok || offerEta(s, o, t.id, share) > o.dl * 0.75) continue;
        if (!slowdown(s, t.id, share).every((v) => v.after == null || v.after <= v.left)) continue;
        picks.push({ t, o, score: day });
      }
    }
    picks.sort((a, b) => b.score - a.score || a.o.exp - b.o.exp);
    for (const p of picks.slice(0, 8)) {
      if (!s.offers.includes(p.o)) continue;
      if (!takeOffer(s, p.o.id, p.t.id, 1)) {
        const c = s.contracts[s.contracts.length - 1];
        if (c) c.auto = true;
        break;
      }
    }
  }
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
