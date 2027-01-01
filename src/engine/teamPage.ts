// What each team is missing, what it asks for, and where a new hire would join. Dzygar works it out
// (dzygar/game/src/team_page.rs).
import { ask } from "./ask";
import { staffRow } from "./people";
import type { Duty, GameState, Person, RoleId } from "./types";
import type { FeedMessage } from "../i18n/messages";

interface Need {
  role: RoleId;
  n: number;
  why: FeedMessage;
}
export interface TeamAsk extends Need {
  team: string;
  /** why the team's lead doesn't post it; null when they will at the next weekly round */
  hold: FeedMessage | null;
}
export interface TeamManager {
  id: string;
  /** share of the day spent leading, 0–1 */
  share: number;
}
export interface TeamState {
  id: string;
  /** the active lead: the first manager, ranked by level then leadership */
  lead: string | null;
  /** every manager on the team, the active lead first */
  managers: TeamManager[];
  needs: Need[];
  /** finance, people or legal only: it serves the whole company */
  back: boolean;
  /** it covers every live product, or only builds */
  all: boolean;
  builds: boolean;
  /** the most products it can take: 2 a person; no limit when it covers them all */
  most: number | null;
  /** projects at once, and the time they leave to engineers and to support and sales */
  projects: number;
  keeps: [engineers: number, support: number];
  /** what coordination leaves of its members' time */
  overhead: number;
  /** why it is spread thin */
  thin: FeedMessage | null;
  /** it only does mobile work, and its products with none to do */
  mobile: boolean;
  noMobile: string[];
  /** who re-tunes how it splits its time, and how often */
  tuned: FeedMessage;
}
export interface TeamPage {
  teams: TeamState[];
  /** net of the posts already open, the most urgent first */
  asks: TeamAsk[];
  /** posts that repeat another one */
  duplicates: string[];
}
export const teamPage = (s: GameState) => ask<TeamPage>(s, { q: "teams" });
export const teamState = (s: GameState, id: string) => teamPage(s).teams.find((t) => t.id === id)!;
export const teamNeeds = (s: GameState, t: { id: string }) => teamState(s, t.id).needs;
export const teamAsks = (s: GameState) => teamPage(s).asks;
/** Whether someone is a team manager in Dzygar's terms (a founder leading their own team is not one of them). */
export const isTeamManager = (s: GameState, p: Person) => staffRow(s, p.id).leads > 0;
/** Managers already on a team, besides the person being added there. */
export const otherManagers = (s: GameState, team: string, personId?: string) =>
  teamState(s, team).managers.filter((m) => m.id !== personId);

interface Place {
  team: string;
  create: { name: string; duties: Duty[]; pid: string | null; why: FeedMessage } | null;
}
const placeFor = (s: GameState, role: RoleId, product?: string, clients = false) => ask<Place>(s, { q: "teamFor", role, product, clients });
/** The team someone hired for this role fits best ("" without teams). */
export const teamForRole = (s: GameState, role: RoleId, product?: string) => placeFor(s, role, product).team;
/** The team to create first, when they would have nowhere to work. */
export const newTeamNeed = (s: GameState, role: RoleId, product?: string) => placeFor(s, role, product).create;
