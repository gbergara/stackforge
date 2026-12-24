// [#135] The Industries view, generated from the engine tables: each industry's share of companies and spending power
// (Eurostat SBS, data/industries.ts), its market size, the rules a supplier meets there and when, and your products in it.
import { year } from "./core";
import { CATS } from "./data/categories";
import { INDUSTRIES, type IndustryId } from "./data/industries";
import { missingRules } from "./industry";
import type { GameState } from "./types";

/** Eurostat's broad split of the business economy: industry and construction (NACE B–F) and services (G–S). */
export type IndGroup = "Industry and construction" | "Services";
export const groupOf = (nace: string): IndGroup => (nace <= "F" ? "Industry and construction" : "Services");
/** a rule in force, announced (it applies next year: the work is on the backlog), or later */
export type RuleState = "now" | "soon" | "later";
export interface IndRule {
  from: number;
  l: string;
  f?: string;
  state: RuleState;
}
export interface IndRow {
  id: IndustryId;
  nace: string;
  l: string;
  icon: string;
  group: IndGroup;
  share: number;
  value: number;
  /** its share of all the business economy's value added: share × value ÷ Σ share × value */
  market: number;
  rules: IndRule[];
  /** rules in force now */
  now: number;
  mine: { id: string; name: string; blocked: string[] }[];
}
export function industryRows(s: GameState): IndRow[] {
  const y = year(s),
    total = INDUSTRIES.reduce((a, i) => a + i.share * i.value, 0);
  return INDUSTRIES.map((i) => {
    const rules = i.rules.map((r) => ({ ...r, state: (r.from <= y ? "now" : r.from === y + 1 ? "soon" : "later") as RuleState }));
    return {
      id: i.id,
      nace: i.nace,
      l: i.l,
      icon: i.icon,
      group: groupOf(i.nace),
      share: i.share,
      value: i.value,
      market: (i.share * i.value) / total,
      rules,
      now: rules.filter((r) => r.state === "now").length,
      mine: s.products
        .filter((p) => p.industry === i.id && CATS[p.cat].b2b)
        .map((p) => ({ id: p.id, name: p.name, blocked: missingRules(s, p).map((r) => r.f!) })),
    };
  });
}
