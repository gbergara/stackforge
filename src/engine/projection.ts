// [#321] Compact, indexed projections for the active screen. The worker owns GameState; the UI receives only
// these small row sets (never a full-state clone) and asks for pages as the player scrolls or searches.
import type { GameState, JobPost, Person, Team } from "./types";
import { dateStr, peopleRevision, teamOf, year } from "./core";
import { postTitle, titleOf } from "./people";
import { roleOf } from "./data/people";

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

export type ProjectionRequest = { screen: "dashboard" } | { screen: "people"; query?: PeopleQuery } | { screen: "jobs" };

export type ProjectionResult = DashboardProjection | PeopleProjection | JobsProjection;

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
    else byTeam.set("", [...(byTeam.get("") ?? []), p]);
  }
  const next: ProjectionIndex = { people: s.people, teams: s.teams, jobs: s.jobs, byTeam, teamName, rev };
  cache.set(s, next);
  return next;
}

export function projectDashboard(s: GameState): DashboardProjection {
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

export function buildProjection(s: GameState, req: ProjectionRequest): ProjectionEnvelope {
  switch (req.screen) {
    case "dashboard":
      return { screen: "dashboard", projection: projectDashboard(s) };
    case "people":
      return { screen: "people", projection: projectPeople(s, req.query) };
    case "jobs":
      return { screen: "jobs", projection: projectJobs(s) };
  }
}
