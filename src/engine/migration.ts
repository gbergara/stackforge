/** [M66] Moving a live product to new technology, one layer at a time: the strangler fig pattern (Fowler 2004),
 *  not a big-bang rewrite (Spolsky 2000, "Things You Should Never Do"). The layer is rebuilt behind the running
 *  product: effort grows with the features already shipped; feature work keeps going alongside, slower.
 *  When it switches over, code quality follows the new stack, rewritten code sheds part of the debt, and some
 *  regressions slip in (bugs not found yet), more without QA. Hosting cost follows the new stack from then on. */
import type { GameState, Product } from "./types";
import type { StackGroup } from "./data/tech";
import { year } from "./core";
import { STACKS } from "./data/tech";
import { stackQuality } from "./products";

const W: Record<StackGroup, number> = { backend: 1, frontend: 0.8, client: 1, db: 0.6, host: 0.4 };

export const shipped = (p: Product) => p.features.filter((f) => f.status === "done").length;
/** Person-day points to move one layer. */
export function migrationSize(p: Product, g: StackGroup) {
  // [#102] hosting is a rehost ("lift and shift", the cheapest of the migration strategies): copy the files and the
  // database, point the domain, then a smoke test. It grows a little with the product, not like a rewrite
  if (g === "host") {
    // a small site is an evening or two (a person-day is 8 hours): half a day, plus a little per shipped feature
    const main = Math.round((0.5 + 0.05 * shipped(p)) * 4) / 4;
    return { main, qa: Math.max(0.25, Math.round(main * 0.3 * 4) / 4) };
  }
  const main = Math.round((4 + 1.6 * shipped(p)) * W[g] * 2) / 2;
  return { main, qa: Math.max(1.5, Math.round(main * 0.3 * 2) / 2) };
}
export function migrationOptions(s: GameState, p: Product, g: StackGroup) {
  const y = year(s),
    cur = p.stack[g];
  return STACKS[g].filter((o) => o.yr <= y && o.v !== cur && o.v !== "none" && !(cur === "none" || cur == null));
}
/** What the product's code quality would be with one layer swapped. */
export function qualityWith(p: Product, g: StackGroup, v: string) {
  return stackQuality({ ...p.stack, [g]: v });
}
