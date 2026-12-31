import { year } from "./core";
import { CATS } from "./data/categories";
import { INDUSTRY, type Industry, type Rule } from "./data/industries";
import type { GameState, Product } from "./types";

export const industryOf = (p: Product): Industry | undefined => (p.industry && CATS[p.cat].b2b ? INDUSTRY[p.industry] : undefined);
/** share of the category's buyers it can reach */
export const indShare = (p: Product) => industryOf(p)?.share ?? 1;
/** price scale: the industry's value added per company against the average */
export const indValue = (p: Product) => (p.model === "ads" ? 1 : (industryOf(p)?.value ?? 1));
const gates = (p: Product): Rule[] => industryOf(p)?.rules.filter((r) => r.f) ?? [];
/** the rules in force that its shipped work doesn't meet yet: it can't win customers there until it does */
export function missingRules(s: GameState, p: Product): Rule[] {
  const y = year(s);
  return gates(p).filter((r) => r.from <= y && !p.features.some((f) => f.name === r.f && f.status === "done"));
}
/** market multiplier: the industry's share, or 0 while a rule in force isn't met */
export const indMarket = (s: GameState, p: Product) => (missingRules(s, p).length ? 0 : indShare(p));
