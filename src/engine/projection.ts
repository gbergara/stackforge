// [#321] Compact, indexed projections for the active screen. The worker owns GameState; the UI receives only
// these small row sets (never a full-state clone) and asks for pages as the player scrolls or searches.
import { runway } from "./runway";
import type { GameState, JobPost, Person, Team } from "./types";
import { dateLoc, dateOf, dateStr, dow, peopleRevision, teamOf, year } from "./core";
import { leadShare, postTitle, titleOf, SCHED_DAYS } from "./people";
import { roleOf } from "./data/people";
import { burn, mrr, oneOffSales, payroll } from "./ledger";
import { displayFeed } from "./feedText";
import { stageLabel } from "./products";

export interface DashboardProjection {
  gameId: string;
  day: number;
  date: string;
  year: number;
  company: string;
  cash: number;
  savings: number;
  people: number;
  teams: number;
  openJobs: number;
  applicants: number;
  unreadMail: number;
  speed: number;
  ff: number;
  staff: number;
  morale: number;
  mrr: number;
  burn: number;
  runway: number | null;
  liveProducts: number;
  bugs: number;
  products: { id: string; name: string; stage: string; users: number; revenue: number; oneOff: boolean; bugs: number }[];
  decisions: { id: string; title: string; text: string }[];
  feed: { id: string; day: number; type: string; title: string; text: string }[];
}

export interface PeopleRow {
  id: string;
  name: string;
  founder: boolean;
  role: string;
  roleId: string;
  teamId: string | null;
  team: string;
  title: string;
  level: number;
  salary: number;
  morale: number;
  onNotice: boolean;
}

export interface PeopleQuery {
  q?: string;
  teamId?: string;
  page?: number;
  pageSize?: number;
}

export interface PeopleProjection {
  total: number;
  matched: number;
  page: number;
  pageSize: number;
  pages: number;
  rows: PeopleRow[];
  teams: { id: string; name: string; count: number }[];
}

export interface JobRow {
  id: string;
  title: string;
  role: string;
  teamId: string;
  team: string;
  level: number;
  salary: number;
  applicants: number;
  remote: JobPost["remote"];
  posted: number;
}

export interface JobsProjection {
  openJobs: number;
  applicants: number;
  rows: JobRow[];
}

export interface FinanceMonthRow {
  label: string;
  day: number | null;
  revenue: number;
  costs: number;
  profit: number;
  cash: number | null;
  mrr: number | null;
}

export interface FinanceProjection {
  gameId: string;
  day: number;
  date: string;
  cash: number;
  savings: number;
  mrr: number;
  burn: number;
  net: number;
  runway: number | null;
  payroll: number;
  debt: number;
  loanPayment: number;
  cashHistory: number[];
  mrrHistory: number[];
  monthly: FinanceMonthRow[];
  loans: { id: string; lender: string; kind: string; balance: number; apr: number; payment: number; left: number }[];
}

export interface ProductsQuery {
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface ProductRow {
  id: string;
  name: string;
  stage: string;
  version: string;
  users: number;
  paying: number;
  revenue: number;
  oneOff: boolean;
  mrr: number;
  bugs: number;
  rating: number;
  featuresDone: number;
  featuresTotal: number;
}

export interface ProductsProjection {
  total: number;
  matched: number;
  page: number;
  pageSize: number;
  pages: number;
  live: number;
  users: number;
  mrr: number;
  bugs: number;
  rows: ProductRow[];
}

export interface TeamsQuery {
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface TeamRow {
  id: string;
  name: string;
  members: number;
  morale: number;
  onNotice: number;
  leadId: string | null;
  leadName: string;
  focus: string | null;
  mobileOnly: boolean;
  manual: boolean;
}

export interface TeamsProjection {
  total: number;
  matched: number;
  page: number;
  pageSize: number;
  pages: number;
  staff: number;
  rows: TeamRow[];
}

export type ProjectionRequest =
  | { screen: "dashboard" }
  | { screen: "people"; query?: PeopleQuery }
  | { screen: "jobs" }
  | { screen: "finance" }
  | { screen: "products"; query?: ProductsQuery }
  | { screen: "teams"; query?: TeamsQuery };

export type ProjectionResult =
  DashboardProjection | PeopleProjection | JobsProjection | FinanceProjection | ProductsProjection | TeamsProjection;

export interface ProjectionEnvelope {
  screen: ProjectionRequest["screen"];
  projection: ProjectionResult;
}

export interface ProjectionIndex {
  people: Person[];
  teams: Team[];
  jobs: JobPost[];
  byTeam: Map<string, Person[]>;
  teamName: Map<string, string>;
  rev: number;
}

const cache = new WeakMap<GameState, ProjectionIndex>();

/** Indexes are rebuilt only when the roster/team shape changes; they are kept in the worker, not shipped to the UI. */
export function projectionIndex(s: GameState): ProjectionIndex {
  const rev = peopleRevision(s),
    c = cache.get(s);
  if (
    c &&
    c.rev === rev &&
    c.people === s.people &&
    c.people.length === s.people.length &&
    c.teams === s.teams &&
    c.teams.length === s.teams.length &&
    c.jobs === s.jobs &&
    c.jobs.length === s.jobs.length
  )
    return c;
  const byTeam = new Map<string, Person[]>(),
    teamName = new Map<string, string>();
  for (const t of s.teams) {
    teamName.set(t.id, t.name);
    byTeam.set(t.id, []);
  }
  for (const p of s.people) {
    const t = teamOf(s, p.id);
    if (t) byTeam.get(t.id)?.push(p);
    else {
      let unassigned = byTeam.get("");
      if (!unassigned) byTeam.set("", (unassigned = []));
      unassigned.push(p);
    }
  }
  const next: ProjectionIndex = { people: s.people, teams: s.teams, jobs: s.jobs, byTeam, teamName, rev };
  cache.set(s, next);
  return next;
}

function fastForwardOf(s: GameState): number {
  if (!s.sched.ffw) return 1;
  const h = s.acc * 24,
    wd = (SCHED_DAYS[s.sched.days].d as readonly number[]).includes(dow(s)),
    [a, b] = h >= 12 ? [8, 21] : h >= 10 ? [9, 20] : h >= 8 ? [9, 18] : [9, 15];
  return wd && h >= a && h < b ? 1 : 4;
}
export function projectDashboard(s: GameState): DashboardProjection {
  const staff = s.people.filter((p) => !p.founder),
    avg = staff.length ? staff : s.people,
    morale = Math.round(avg.reduce((a, p) => a + p.morale, 0) / Math.max(1, avg.length)),
    revenue = mrr(s),
    costs = burn(s),
    pending = s.feed.filter((f) => f.choices?.length && !f.done),
    decisions = pending.slice(0, 4).map(displayFeed),
    recent = s.feed.slice(-6).reverse().map(displayFeed);
  return {
    gameId: s.gameId,
    day: s.day,
    date: dateStr(s, s.day),
    year: year(s),
    company: s.company?.name ?? "",
    cash: Math.round(s.cash),
    savings: Math.round(s.savings),
    people: s.people.length,
    teams: s.teams.length,
    openJobs: s.jobs.reduce((n, j) => n + (j.count ?? 1), 0),
    applicants: s.jobs.reduce((n, j) => n + j.apps.length, 0),
    unreadMail: s.feed.reduce((n, f) => n + (f.mail && !f.read ? 1 : 0), 0),
    speed: s.speed,
    ff: fastForwardOf(s),
    staff: staff.length,
    morale,
    mrr: Math.round(revenue),
    burn: Math.round(costs),
    runway: runway(s) === Infinity ? null : Math.round(runway(s) * 10) / 10,
    liveProducts: s.products.filter((p) => p.stage === "live").length,
    bugs: Math.round(s.products.reduce((a, p) => a + p.bugs, 0)),
    products: s.products
      .slice()
      .sort((a, b) => b.mrr - a.mrr || b.users - a.users)
      .slice(0, 4)
      .map((p) => ({
        id: p.id,
        name: p.name,
        stage: stageLabel(p),
        users: Math.round(p.users),
        revenue: p.model === "once" ? Math.round(oneOffSales(s, p.name).total) : Math.round(p.mrr),
        oneOff: p.model === "once",
        bugs: Math.round(p.bugs),
      })),
    decisions: decisions.map((f) => ({ id: f.id, title: f.title, text: f.text })),
    feed: recent.map((f) => ({ id: f.id, day: f.day, type: f.type, title: f.title, text: f.text })),
  };
}

function personRow(s: GameState, p: Person, teamNames: Map<string, string>): PeopleRow {
  const t = teamOf(s, p.id);
  return {
    id: p.id,
    name: p.name,
    founder: !!p.founder,
    role: roleOf(p.role).l,
    roleId: p.role,
    teamId: t?.id ?? null,
    team: teamNames.get(t?.id ?? "") ?? t?.name ?? "",
    title: titleOf(p),
    level: p.level,
    salary: Math.round(p.salary),
    morale: Math.round(p.morale),
    onNotice: !!p.notice,
  };
}

export function projectPeople(s: GameState, q: PeopleQuery = {}): PeopleProjection {
  const idx = projectionIndex(s),
    pageSize = Math.max(1, Math.min(200, Math.round(q.pageSize ?? 50))),
    teamId = q.teamId ?? "",
    source = teamId ? (idx.byTeam.get(teamId) ?? []) : idx.people,
    needle = (q.q ?? "").trim().toLowerCase(),
    matches = needle
      ? source.filter((p) => {
          const row = personRow(s, p, idx.teamName);
          return (
            row.name.toLowerCase().includes(needle) ||
            row.title.toLowerCase().includes(needle) ||
            row.role.toLowerCase().includes(needle) ||
            row.team.toLowerCase().includes(needle)
          );
        })
      : source,
    pages = Math.max(1, Math.ceil(matches.length / pageSize)),
    page = Math.max(1, Math.min(pages, Math.round(q.page ?? 1))),
    start = (page - 1) * pageSize;
  return {
    total: s.people.length,
    matched: matches.length,
    page,
    pageSize,
    pages,
    rows: matches.slice(start, start + pageSize).map((p) => personRow(s, p, idx.teamName)),
    teams: s.teams.map((t) => ({ id: t.id, name: idx.teamName.get(t.id) ?? t.name, count: idx.byTeam.get(t.id)?.length ?? 0 })),
  };
}

export function projectJobs(s: GameState): JobsProjection {
  const teamName = new Map(s.teams.map((t) => [t.id, t.name]));
  return {
    openJobs: s.jobs.reduce((n, j) => n + (j.count ?? 1), 0),
    applicants: s.jobs.reduce((n, j) => n + j.apps.length, 0),
    rows: s.jobs.slice(0, 100).map((j) => ({
      id: j.id,
      title: postTitle(j.role, j.lvl, j.mgr),
      role: roleOf(j.role).l,
      teamId: j.team,
      team: teamName.get(j.team) ?? "",
      level: j.lvl,
      salary: Math.round(j.sal),
      applicants: j.apps.length,
      remote: j.remote,
      posted: j.posted,
    })),
  };
}

export function projectFinance(s: GameState): FinanceProjection {
  const revenue = mrr(s),
    costs = burn(s),
    net = revenue - costs,
    debt = s.loans.reduce((a, l) => a + l.bal, 0) + s.offices.reduce((a, o) => a + (o.loan?.bal ?? 0), 0),
    loans = s.loans.map((l) => ({
      id: l.id,
      lender: l.lender,
      kind: l.kind,
      balance: Math.round(l.bal),
      apr: l.apr,
      payment: Math.round(l.pmt),
      left: l.left,
    }));
  const monthly = s.monthly.slice(-12).map((m) => {
    const d = m.day != null ? dateOf(s, m.day - 1) : null;
    return {
      label: d ? d.toLocaleDateString(dateLoc(), { month: "short", year: "numeric" }) : m.label,
      day: m.day ?? null,
      revenue: Math.round(m.rev),
      costs: Math.round(m.cost),
      profit: Math.round(m.rev - m.cost),
      cash: m.cash != null ? Math.round(m.cash) : null,
      mrr: m.mrr != null ? Math.round(m.mrr) : null,
    };
  });
  return {
    gameId: s.gameId,
    day: s.day,
    date: dateStr(s, s.day),
    cash: Math.round(s.cash),
    savings: Math.round(s.savings),
    mrr: Math.round(revenue),
    burn: Math.round(costs),
    net: Math.round(net),
    runway: runway(s) === Infinity ? null : Math.round(runway(s) * 10) / 10,
    payroll: Math.round(payroll(s)),
    debt: Math.round(debt),
    loanPayment: Math.round(s.loans.reduce((a, l) => a + l.pmt, 0)),
    cashHistory: s.hist.cash.slice(-60).map(Math.round),
    mrrHistory: s.hist.mrr.slice(-60).map(Math.round),
    monthly,
    loans,
  };
}

function pageOf(q: { q?: string; page?: number; pageSize?: number } | undefined) {
  const pageSize = Math.max(1, Math.min(200, Math.round(q?.pageSize ?? 25))),
    needle = (q?.q ?? "").trim().toLowerCase();
  return { pageSize, needle };
}
function pageMeta(total: number, pageSize: number, requested?: number) {
  const pages = Math.max(1, Math.ceil(total / pageSize)),
    page = Math.max(1, Math.min(pages, Math.round(requested ?? 1)));
  return { page, pages, start: (page - 1) * pageSize };
}

export function projectProducts(s: GameState, q: ProductsQuery = {}): ProductsProjection {
  const { pageSize, needle } = pageOf(q),
    matches = needle
      ? s.products.filter(
          (p) =>
            p.name.toLowerCase().includes(needle) || p.cat.toLowerCase().includes(needle) || stageLabel(p).toLowerCase().includes(needle),
        )
      : s.products,
    { page, pages, start } = pageMeta(matches.length, pageSize, q.page);
  const rows = matches.slice(start, start + pageSize).map((p) => {
    const oneOff = p.model === "once",
      featuresDone = p.features.filter((f) => f.status === "done").length;
    return {
      id: p.id,
      name: p.name,
      stage: stageLabel(p),
      version: p.ver.join("."),
      users: Math.round(p.users),
      paying: Math.round(p.paying),
      revenue: Math.round(oneOff ? oneOffSales(s, p.name).total : p.mrr),
      oneOff,
      mrr: Math.round(p.mrr),
      bugs: Math.round(p.bugs),
      rating: p.rating,
      featuresDone,
      featuresTotal: p.features.length,
    };
  });
  return {
    total: s.products.length,
    matched: matches.length,
    page,
    pageSize,
    pages,
    live: s.products.filter((p) => p.stage === "live").length,
    users: Math.round(s.products.reduce((a, p) => a + p.users, 0)),
    mrr: Math.round(s.products.reduce((a, p) => a + p.mrr, 0)),
    bugs: Math.round(s.products.reduce((a, p) => a + p.bugs, 0)),
    rows,
  };
}

export function projectTeams(s: GameState, q: TeamsQuery = {}): TeamsProjection {
  const idx = projectionIndex(s),
    { pageSize, needle } = pageOf(q),
    all = s.teams.map((t) => {
      const members = idx.byTeam.get(t.id) ?? [],
        lead = members.filter((p) => !p.founder && leadShare(p) > 0).sort((a, b) => b.level - a.level || b.lead - a.lead)[0];
      return {
        id: t.id,
        name: idx.teamName.get(t.id) ?? t.name,
        members: members.length,
        morale: members.length ? Math.round(members.reduce((a, p) => a + p.morale, 0) / members.length) : 0,
        onNotice: members.filter((p) => !!p.notice).length,
        leadId: lead?.id ?? null,
        leadName: lead?.name ?? "",
        focus: t.focus ?? null,
        mobileOnly: !!t.mobileOnly,
        manual: !!t.manual,
      };
    }),
    matches = needle ? all.filter((t) => t.name.toLowerCase().includes(needle) || t.leadName.toLowerCase().includes(needle)) : all,
    { page, pages, start } = pageMeta(matches.length, pageSize, q.page);
  return {
    total: s.teams.length,
    matched: matches.length,
    page,
    pageSize,
    pages,
    staff: s.people.filter((p) => !p.founder).length,
    rows: matches.slice(start, start + pageSize),
  };
}

export function buildProjection(s: GameState, req: ProjectionRequest): ProjectionEnvelope {
  switch (req.screen) {
    case "dashboard":
      return { screen: "dashboard", projection: projectDashboard(s) };
    case "people":
      return { screen: "people", projection: projectPeople(s, req.query) };
    case "jobs":
      return { screen: "jobs", projection: projectJobs(s) };
    case "finance":
      return { screen: "finance", projection: projectFinance(s) };
    case "products":
      return { screen: "products", projection: projectProducts(s, req.query) };
    case "teams":
      return { screen: "teams", projection: projectTeams(s, req.query) };
  }
}
