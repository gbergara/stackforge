// [#33] A business product built for one industry sells to that industry's share of companies, at prices scaled by
// what they can spend (Eurostat SBS, data/industries.ts), and only once it ships the compliance work the rules there
// require. Each rule is added to the backlog a year before it applies (EU rules are adopted years ahead: PSD2 2015 →
// 2018, the GDPR 2016 → 2018, DORA 2022 → 2025).
import { feedMsg } from "../i18n/messages";
import { feed, uid, year } from "./core";
import { CATS } from "./data/categories";
import { INDUSTRY, type Industry, type Rule } from "./data/industries";
import type { Feature, GameState, Product } from "./types";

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
/** puts each rule's work on the backlog a year before it applies */
export function ensureCompliance(s: GameState, p: Product) {
  const y = year(s);
  for (const r of gates(p)) {
    if (r.from > y + 1 || p.features.some((f) => f.name === r.f)) continue;
    const f: Feature = { id: uid(s, "ft"), name: r.f!, status: "todo", origin: "compliance", votes: 0 };
    p.features.push(f);
    if (p.stage !== "dev")
      feed(
        s,
        r.from > y ? "" : "bad",
        feedMsg("{{name}}: new rules for {{ind}}", { name: p.name, ind: feedMsg(INDUSTRY[p.industry!].l) }),
        r.from > y
          ? feedMsg("{{rule}}. Build “{{f}}” before {{y}} to keep selling there.", { rule: feedMsg(r.l), f: feedMsg(r.f!), y: r.from })
          : feedMsg("{{rule}}. It can't win customers there until it ships “{{f}}”.", { rule: feedMsg(r.l), f: feedMsg(r.f!) }),
      );
  }
}
/** market multiplier: the industry's share, or 0 while a rule in force isn't met */
export const indMarket = (s: GameState, p: Product) => (missingRules(s, p).length ? 0 : indShare(p));
