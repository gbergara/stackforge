/**
 * [M120] Organizations: groups of teams that share one duty (Engineering builds, Support answers, Growth sells and
 * markets, Platform runs the servers, Client work delivers contracts). Dzygar shares out their work
 * (dzygar/game/src/orgs.rs); here are their labels and what the screens ask.
 */
import { ask } from "./ask";
import { TOP_MGR } from "./data/people";
import { mgrTitle } from "./people";
import type { Duty, GameState, RoleId, TargetRef, Team } from "./types";
import { BACK_OFFICE } from "./work";

export interface Org {
  id: string;
  name: string;
  duty: Duty;
  teams: string[];
  scope: "all" | string[];
  /** each team keeps the products chosen for it, instead of the organization splitting its work (the default) */
  manualProducts?: boolean;
  director?: string;
  day?: number;
  sig?: string /** [M120] last day the director moved people */;
  moved?: number;
}
/** Duties that cover products (not client work or back-office teams). */
export const productDuty = (o: Pick<Org, "duty">) => o.duty !== "clients" && !BACK_OFFICE.includes(o.duty);
/** Whether each team's products are chosen by hand; so in older saves too. */
export const manualProducts = (o: Pick<Org, "duty" | "manualProducts">) => productDuty(o) && o.manualProducts !== false;

export const ORG_PRESETS: [Duty, string][] = [
  ["build", "Engineering"],
  ["product", "Product"],
  ["support", "Support"],
  ["growth", "Growth"],
  ["ops", "Platform"],
  ["security", "Security"],
  ["sre", "SRE"],
  ["clients", "Client work"],
  ["finance", "Finance"],
  ["people", "People Ops"],
  ["legal", "Legal"],
];
export const orgOf = (s: GameState, t: Team) => (s.orgs ?? []).find((o) => o.teams.includes(t.id));

/** [M120] Which positions can direct an organization: the role to post, and the titles (Manager level 4, Executive level 7). */
const DIRECTOR_ROLES: Record<Duty, RoleId[]> = {
  build: ["backend", "qa", "designer"],
  product: ["pm"],
  support: ["support"],
  growth: ["marketer", "sales"],
  ops: ["ops", "backend"],
  sre: ["ops", "backend"],
  security: ["security"],
  clients: ["backend", "sales"],
  finance: ["accountant"],
  people: ["recruiter"],
  legal: ["lawyer"],
};
export function directorTitles(o: Org): { role: RoleId; mgr: string; exec: string }[] {
  const seen = new Set<string>();
  return DIRECTOR_ROLES[o.duty]
    .map((r) => ({ role: r, mgr: mgrTitle(r, 4), exec: mgrTitle(r, TOP_MGR) }))
    .filter((x) => !seen.has(x.mgr) && !!seen.add(x.mgr));
}

export interface TeamLoad {
  id: string;
  load: number;
  /** work for each person, against the organization's average (1) */
  ratio: number;
}
interface OrgState {
  id: string;
  /** each product or job, how much work it has and the teams on it */
  work: { target: TargetRef; load: number; teams: string[] }[];
  /** nothing for finance, people and legal, which serve the whole company */
  teams: TeamLoad[];
  directors: string[];
}
/** A team of three or more without a lead: who could be it, or the closest one when nobody is ready. */
export interface Leaderless {
  team: string;
  /** whose advice it is: its director, or the CEO */
  by: string | null;
  pick: string | null;
  near: string | null;
  role: RoleId;
  need: number;
}
const page = (s: GameState) => ask<{ orgs: OrgState[]; leaderless: Leaderless[] }>(s, { q: "orgs" });
export const orgState = (s: GameState, id: string) => page(s).orgs.find((o) => o.id === id)!;
export const teamLoads = (s: GameState, o: Org) => new Map(orgState(s, o.id).teams.map((t) => [t.id, t]));
export const leaderless = (s: GameState) => page(s).leaderless;
