// The group's companies: those you bought, those for sale and the outsourcing ones. Dzygar works them out
// (dzygar/game/src/group_page.rs, companies.rs).
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { TargetProduct } from "./dealProducts";
import type { GameState } from "./types";

export type SubsidiaryAction = "merge" | "keep" | "sell" | "trim";
/** What letting some of its people go does to a company you bought. */
export interface Trim {
  n: number;
  cost: number;
  rev: number;
  margin: number;
}
export interface Owned {
  id: string;
  worth: number;
  /** what a buyer pays */
  price: number;
  /** in its first year, which costs six points of margin */
  young: boolean;
  margin: number;
  monthlyProfit: number;
  action: SubsidiaryAction;
  canMerge: boolean;
  /** the smallest cut that brings back a healthy margin */
  trim: Trim;
}
export type TargetRisk = "highChurn" | "buggy" | "techDebt" | "unstable" | "weakSecurity" | "smallTeam" | "lowRating" | "shrinking";
interface ForSale {
  id: string;
  /** what looking at the books costs */
  check: number;
  items: TargetProduct[];
  risks: TargetRisk[][];
}
export type ArmState = "client" | "project" | "bench" | "lead" | "other";
/** Someone an outsourcing company could send to a client. */
export interface Candidate {
  id: string;
  fit: number;
  /** a project of its own needs them */
  busy: boolean;
}
interface Seats {
  id: string;
  free: Candidate[];
}
export interface Arm {
  id: string;
  heads: number;
  payroll: number;
  office: number;
  entity: number;
  cost: number;
  /** in the last twelve months, or since it was founded */
  revenue: number;
  monthlyRevenue: number;
  monthlyProfit: number;
  margin: number;
  /** what those figures cover: fewer than 12 for a young company */
  months: number;
  /** signed work not invoiced yet */
  pipeline: number;
  owed: number;
  price: number;
  rep: number;
  director: string | null;
  /** who could run it, the best first */
  managers: { id: string; skill: number }[];
  people: { id: string; state: ArmState; on: string[]; cost: number }[];
  bench: number;
  benchCost: number;
  /** it has people clients rent */
  rents: boolean;
  /** part of the last three months its people were paid for; null before the first working day */
  billed: number | null;
  healthy: number;
  /** who could go, for each request and each agreement */
  asks: Seats[];
  deals: Seats[];
  /** the chance each client renews, in the order of its agreements */
  renews: number[];
  history: { y: number; m: number; revenue: number; cost: number }[];
  clients: {
    name: string;
    cc: string | null;
    revenue: number;
    share: number;
    seats: number;
    contracts: number;
    owed: number;
    overdue: number;
    satisfaction: number | null;
    lastPaid: number | null;
  }[];
}
export interface Companies {
  arms: Arm[];
  owned: Owned[];
  /** null without anyone in finance to do it, or without companies */
  review: {
    advisor: string;
    seat: string;
    confidence: "confident" | "fairly sure" | "a hunch";
    legal: string | null;
    coo: string | null;
    /** the most pressing first */
    items: string[];
  } | null;
  sale: ForSale[];
  /** the price of a plain company for each euro it sells a year, and what you pay on top to own one */
  typical: number;
  premium: number;
  mergeMax: number;
}
export const companies = (s: GameState) => ask<Companies>(s, { q: "companies" });
export const armOf = (s: GameState, id: string) => companies(s).arms.find((x) => x.id === id)!;
export const ownedOf = (s: GameState, id: string) => companies(s).owned.find((x) => x.id === id)!;
export const forSale = (s: GameState, id: string) => companies(s).sale.find((x) => x.id === id);
export const trimPlan = (s: GameState, id: string, n: number) => ask<Trim>(s, { q: "trim", id, n });

/** A client team that could become a company of its own, or what stops it. */
export interface SpinOut {
  team: string;
  error: FeedMessage | null;
  /** where it could be based, the best first */
  places: { key: string; cc: string; city: string; members: number; cost: number }[];
}
export const spinOuts = (s: GameState) => ask<SpinOut[]>(s, { q: "spinOuts" });
