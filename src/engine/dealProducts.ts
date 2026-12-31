// [#277] Target company products: explicit, inspectable records with seller-claimed and verified figures, matching
// the real product model so a merged acquisition gets the same products (names, stack, users, MRR, rating, features and
// history) instead of generic replacements. Dzygar makes them (dzygar/game/src/deals.rs).
import type { Product } from "./types";
import type { CategoryId, Model } from "./data/categories";
import type { IndustryId } from "./data/industries";

export type TargetMetrics = {
  users: number;
  paying: number;
  mrr: number;
  revenue: number;
  growth: number;
  rating: number;
  churn: number;
  bugs: number;
  debt: number;
  uptime: number;
  security: number;
  stackQuality: number;
  price: number;
  featuresDone: number;
  backlog: number;
};
export type TargetWeek = {
  agoWeeks: number;
  users: number;
  paying: number;
  mrr: number;
  rating: number;
  bugs: number;
  debt: number;
  churn: number;
};
export type TargetHistoryKind = "launch" | "release" | "pricing" | "team" | "outage" | "security";
export type TargetHistoryEvent = {
  agoDays: number;
  kind: TargetHistoryKind;
  version?: string;
  feature?: string;
  detail?: number;
};
export type TargetFeature = { name: string; status: "done" | "todo"; votes: number };
export type TargetProduct = {
  id: string;
  name: string;
  cat: CategoryId;
  model: Model;
  stage: "live" | "beta";
  color?: string;
  industry?: IndustryId;
  stack: Product["stack"];
  features: TargetFeature[];
  actual: TargetMetrics;
  claimed: TargetMetrics;
  weeks: TargetWeek[];
  claimedWeeks: TargetWeek[];
  history: TargetHistoryEvent[];
  headcount: number;
};
