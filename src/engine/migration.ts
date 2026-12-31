import { startLegacy } from "./oldVersion";
import { feedMsg } from "../i18n/messages";
/** [M66] Moving a live product to new technology, one layer at a time: the strangler fig pattern (Fowler 2004),
 *  not a big-bang rewrite (Spolsky 2000, "Things You Should Never Do"). The layer is rebuilt behind the running
 *  product: effort grows with the features already shipped; feature work keeps going alongside, slower.
 *  When it switches over, code quality follows the new stack, rewritten code sheds part of the debt, and some
 *  regressions slip in (bugs not found yet), more without QA. Hosting cost follows the new stack from then on. */
import type { GameState, Product } from "./types";
import type { StackGroup } from "./data/tech";
import { feed, year } from "./core";
import { STACKS } from "./data/tech";
import { stackOpt, stackQuality } from "./products";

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
/** [#102] a hosting move started before the rehost sizing: shrink it to today's size, keeping its progress */
export function resizeHostMove(p: Product) {
  const m = p.mig;
  if (m?.g !== "host" || (m.resized ?? 0) >= 2) return;
  const z = migrationSize(p, "host");
  for (const t of m.tasks) {
    const want = t.kind === "QA" ? z.qa : z.main;
    if (t.total > want) {
      t.done = Math.min(want, (t.done / t.total) * want);
      t.total = want;
    }
  }
  m.resized = 2;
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
/** Called after a day of work: switch over when the rebuilt layer is done. */
export function migrationTick(s: GameState, p: Product) {
  const m = p.mig;
  if (!m) return;
  if (m.tasks.some((t) => t.done < t.total)) return;
  const o = stackOpt(m.g, m.to)!,
    before = p.stackQuality,
    n = shipped(p),
    from = p.stack[m.g];
  p.stack = { ...p.stack, [m.g]: m.to };
  if (m.g === "client") startLegacy(s, p, from); // [#125]
  p.tech = { ...p.tech, [m.g]: o.skill };
  p.stackQuality = stackQuality(p.stack);
  if (m.g !== "host") p.debt = Math.round(p.debt * (m.g === "db" ? 0.85 : 0.55));
  const qaDone = m.tasks.find((t) => t.kind === "QA")!;
  p.latent += n * 0.5 * W[m.g] * (qaDone.total >= 1.5 ? 1 : 2);
  p.mig = undefined;
  feed(
    s,
    "good",
    feedMsg("{{name}} now runs on {{l}}", { name: p.name, l: o.l }),
    feedMsg("Code quality {{before}} → {{stackQuality}}.{{v2}} Expect a few regressions over the next weeks.", {
      before,
      stackQuality: p.stackQuality,
      v2: m.g !== "host" ? feedMsg(" The rewritten code shed much of the debt.") : "",
    }),
  );
}

/** [#171, #175] Monthly: a migration that hasn't moved in three weeks, or a product in development nobody is building,
 *  is flagged (at most every three months), with what is missing. */
/** [#183] below this, a skill barely moves the work (a beginner's level) */
export const MIN_SKILL = 15;
