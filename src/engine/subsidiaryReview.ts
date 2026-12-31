// [#311] CFO-led subsidiary portfolio review: merge, keep, sell or trim each acquired company.
// Uses the existing acquisition models: subValue/worth (sale at ≈90%), first-year −6 pts margin,
// MERGE_MAX and trimPlan (Cobb–Douglas revenue × kept share^0.75).
import type { GameState, Person } from "./types";
import { MERGE_MAX, subValue, trimPlan, type Sub } from "./acquisitions";
import { roleOf } from "./data/people";
import { leaderSkill, seatHolder } from "./exec";

/** The CFO if the seat is held, else the best finance person (accountant/manager). No finance person, no review. */
function financeAdvisor(s: GameState): { p: Person; seat: string; skill: number } | null {
  if (!s.company) return null;
  const h = seatHolder(s, "finance");
  if (h.who) return { p: h.who, seat: "CFO", skill: leaderSkill(h.who) };
  const f = s.people
    .filter((p) => !p.founder && roleOf(p.role).d === "finance" && !p.notice)
    .sort((a, b) => leaderSkill(b) - leaderSkill(a))[0];
  return f ? { p: f, seat: "Finance team", skill: leaderSkill(f) } : null;
}

export type SubsidiaryAction = "merge" | "keep" | "sell" | "trim";
export type SubsidiaryConfidence = "confident" | "fairly sure" | "a hunch";

export interface SubsidiaryAdvice {
  sub: Sub;
  action: SubsidiaryAction;
  canMerge: boolean;
  effectiveMargin: number;
  monthlyProfit: number;
  worth: number;
  sellPrice: number;
  /** why the recommendation was chosen: key numbers used */
  young: boolean;
}

export interface SubsidiaryReview {
  advisor: Person;
  seat: string;
  confidence: SubsidiaryConfidence;
  legal: Person | null;
  coo: Person | null;
  items: SubsidiaryAdvice[];
}

const confidenceOf = (skill: number): SubsidiaryConfidence => (skill >= 75 ? "confident" : skill >= 50 ? "fairly sure" : "a hunch");

/** Recommend what to do with one acquired subsidiary, from its own numbers. */
export function subsidiaryAdvice(s: GameState, x: Sub): SubsidiaryAdvice {
  const young = s.day - x.since < 365,
    integrationPenalty = young ? 0.06 : 0,
    effectiveMargin = x.margin - integrationPenalty,
    monthlyProfit = (x.rev * effectiveMargin) / 12,
    worth = subValue(s, x),
    sellPrice = Math.round((worth * 0.9) / 1000) * 1000,
    canMerge = x.heads <= MERGE_MAX;
  let action: SubsidiaryAction;
  if (effectiveMargin < 0.05 && x.g >= 0.03 && x.heads >= 2) action = "trim";
  else if (effectiveMargin < 0 && x.g < 0) action = "sell";
  else if (x.g < 0.03 && effectiveMargin < 0.12) action = "sell";
  else if (!canMerge) action = "keep";
  else if (x.g >= 0.12 && effectiveMargin >= 0.15) action = "keep";
  else action = "merge";
  return { sub: x, action, canMerge, effectiveMargin, monthlyProfit, worth, sellPrice, young };
}

/** Build the current subsidiary portfolio review; null when there is no finance advisor or no subsidiary. */
export function subsidiaryReview(s: GameState): SubsidiaryReview | null {
  if (!s.company) return null;
  const adv = financeAdvisor(s);
  if (!adv) return null;
  const subs = (s.subs ?? []).filter((x) => x.kind !== "outsourcing");
  if (!subs.length) return null;
  const legal = seatHolder(s, "legal").who,
    coo = s.people.find((p) => p.role === "coo" && !p.notice) ?? null;
  const rank: Record<SubsidiaryAction, number> = { sell: 0, trim: 1, merge: 2, keep: 3 };
  const items = subs
    .map((x) => subsidiaryAdvice(s, x))
    .sort((a, b) => rank[a.action] - rank[b.action] || a.monthlyProfit - b.monthlyProfit || a.sub.name.localeCompare(b.sub.name));
  return { advisor: adv.p, seat: adv.seat, confidence: confidenceOf(adv.skill), legal, coo, items };
}

/** Suggested trim size for the UI shortcut: the smallest cut that clears the review's thin-margin threshold
 *  (including the first-year integration penalty), so one click actually moves the subsidiary off "Trim staff". */
export function suggestedTrim(s: GameState, x: Sub) {
  if (x.heads < 2) return trimPlan(s, x, 0);
  const penalty = s.day - x.since < 365 ? 0.06 : 0,
    clears = (n: number) => {
      const p = trimPlan(s, x, n);
      return p.margin - penalty >= 0.05 - 1e-9 || p.n >= x.heads - 1;
    };
  let lo = 1,
    hi = x.heads - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (clears(mid)) hi = mid;
    else lo = mid + 1;
  }
  return trimPlan(s, x, lo);
}
