// [#335] [#351] [#374] The company advisor's page: what holds the company back as far as your advisor sees, who
// answers for each area and how to get better advice. Dzygar works it out (dzygar/game/src/advisor.rs, strategist.rs).
import type { FeedText } from "../i18n/messages";
import type { Action } from "./actions";
import { ask } from "./ask";
import type { CategoryId } from "./data/categories";
import type { GameState } from "./types";

export type AdvisorSeverity = "critical" | "warn" | "info" | "good";
export type AdvisorArea = "money" | "products" | "tech" | "people" | "services";
export interface AdvisorFinding {
  id: string;
  area: AdvisorArea;
  severity: AdvisorSeverity;
  title: FeedText;
  detail: FeedText;
  evidence: { label: FeedText; value: FeedText }[];
  /** where to act: "screen" or "screen:tab" */
  go: string;
}
export interface AdvisorAction {
  id: string;
  /** the finding it solves */
  solves: string;
  horizon: "now" | "next" | "later";
  title: FeedText;
  detail: FeedText;
  effect: FeedText;
  go: string;
  /** the product to select on the Products screen */
  product?: string;
  /** something the player can do right from the advisor */
  act?: Action;
}
export interface AdvisorReport {
  findings: AdvisorFinding[];
  actions: AdvisorAction[];
}
export interface AdvisorProduct {
  id: string;
  users: number;
  ceiling: number;
  atCeiling: boolean;
  mrr: number;
  growth13: number | null;
  marketing: number;
  sales: number;
  rating: number;
}
export interface AdvisorCategory {
  cat: CategoryId;
  market: number;
  share: number;
  users: number;
  ceiling: number;
  headroom: number;
  mrr: number;
  saturation: number;
}
export interface AdvisorPage {
  report: AdvisorReport;
  /** the hired chief who answers for each area, or nobody (you) */
  owners: [AdvisorArea, string | null][];
  metrics: {
    cash: number;
    /** months of cash; null when it isn't shrinking */
    runway: number | null;
    mrr: number;
    /** from enterprise deals */
    deals: number;
    /** sales of the last year, and what was sold once */
    operating: number;
    oneOff: number;
    heads: number;
    rank: number;
  };
  products: AdvisorProduct[];
  categories: AdvisorCategory[];
  strategist: {
    id: string;
    /** how well they know the company, 0–1 */
    knows: number;
    home: AdvisorArea;
    skill: number;
    /** areas where they would miss most ordinary problems */
    weak: AdvisorArea[];
    /** whether their old job waits for them */
    promoted: boolean;
  } | null;
  review: { kind: string; day: number; left: number; found: number; open: number } | null;
  /** working days a review takes, and what each seller asks */
  reviewDays: number;
  reviews: [string, number][];
  /** who could be promoted to strategist, with the pay it takes */
  leaders: { id: string; skill: number; pay: number }[];
  /** whether there's an executive team to set goals */
  team: boolean;
  /** by problem: where its number is heading, as the strategist reads it */
  outlooks: [string, AdvisorOutlook][];
  /** what they see coming */
  soon: { id: string; area: AdvisorArea; months: number; title: FeedText; detail: FeedText; go: string }[];
  /** how the advice you followed turned out */
  record: { right: number; judged: number; calls: StratCall[]; waiting: NonNullable<Strat["told"]> };
}
type Strat = NonNullable<GameState["strat"]>;
export type StratCall = NonNullable<Strat["calls"]>[number];
/** A number today and its range in three months, which should hold 8 times in 10. */
export interface AdvisorOutlook {
  what: "cash" | "mrr" | "users";
  pid: string | null;
  now: number;
  lo: number;
  hi: number;
}
export const advisor = (s: GameState) => ask<AdvisorPage>(s, { q: "advisor" });
