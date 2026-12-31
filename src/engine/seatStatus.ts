// [#272] What each C-level seat and each director does for the company right now. Dzygar works it out
// (dzygar/game/src/seats.rs).
import { ask } from "./ask";
import type { GameState } from "./types";

export type SeatFactKey =
  | "staff"
  | "openBugs"
  | "minCoverage"
  | "users"
  | "openMarkets"
  | "clientRevenue"
  | "financeTier"
  | "hrCoverage"
  | "recruitCoverage"
  | "legalCoverage"
  | "atRiskContractors"
  | "openCases"
  | "ideasTested"
  | "uncoveredProducts"
  | "securityMaturity"
  | "breaches"
  | "pendingSteps"
  | "doneSteps"
  | "emptySeats";
export interface SeatFact {
  k: SeatFactKey;
  v: number;
}
interface SeatStatus {
  d: string;
  /** what the seat adds to its department's output, in % */
  boostPct: number;
  facts: SeatFact[];
}
/** [#357] One organization's director at work: who they stand behind, their teams, and their part of the plan. */
interface DirectorStatus {
  org: string;
  name: string;
  who: string | null;
  /** the chief's title for that area, and whether that chief exists */
  seat: string;
  chief: boolean;
  teams: number;
  people: number;
  /** plan steps they own or back up, still open; and done by them */
  open: number;
  done: number;
}
const status = (s: GameState) => ask<{ seats: SeatStatus[]; directors: DirectorStatus[] }>(s, { q: "seats" });
export const seatStatus = (s: GameState, d: string) => status(s).seats.find((x) => x.d === d)!;
export const directorStatus = (s: GameState) => status(s).directors;
