// What each team is missing, what it asks for, and where a new hire would join. Dzygar works it out
// (dzygar/game/src/team_page.rs).
import { ask } from "./ask";
import type { Duty, GameState, RoleId } from "./types";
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
export interface TeamPage {
  teams: { id: string; lead: string | null; needs: Need[] }[];
  /** net of the posts already open, the most urgent first */
  asks: TeamAsk[];
  /** posts that repeat another one */
  duplicates: string[];
}
export const teamPage = (s: GameState) => ask<TeamPage>(s, { q: "teams" });
export const teamState = (s: GameState, id: string) => teamPage(s).teams.find((t) => t.id === id)!;
export const teamNeeds = (s: GameState, t: { id: string }) => teamState(s, t.id).needs;
export const teamAsks = (s: GameState) => teamPage(s).asks;

interface Place {
  team: string;
  create: { name: string; duties: Duty[]; pid: string | null; why: FeedMessage } | null;
}
const placeFor = (s: GameState, role: RoleId, product?: string, clients = false) => ask<Place>(s, { q: "teamFor", role, product, clients });
/** The team someone hired for this role fits best ("" without teams). */
export const teamForRole = (s: GameState, role: RoleId, product?: string) => placeFor(s, role, product).team;
/** The team to create first, when they would have nowhere to work. */
export const newTeamNeed = (s: GameState, role: RoleId, product?: string) => placeFor(s, role, product).create;
