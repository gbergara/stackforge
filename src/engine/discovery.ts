// [#34] Product managers: product discovery. Most feature ideas don't do what they were meant to: at Microsoft about a
// third of tested ideas improved their target metric, a third made no difference and a third made it worse (Kohavi,
// Crook & Longbotham 2009; Kohavi, Tang & Xu 2020). So each feature has a hidden worth: 2 (a hit), 1 (as good as an
// average feature) or 0 (nobody uses it), a third each, mean 1. A product manager finds out before it's built:
// - an A/B test (Kohavi et al.): 2 × 16·p(1−p)/δ² users (van Belle's rule of thumb, δ = a 10% relative change in the
//   conversion p), run for at least two weeks to cover the weekly cycle, longer when the product has fewer users;
// - when that would take more than four weeks: about 20 customer interviews, one a working day (Griffin & Hauser 1993:
//   20–30 interviews find 90–95% of customer needs), right 90% of the time.
// With a PM on its team the backlog builds the tested hits first and skips the duds.
import { feedMsg } from "../i18n/messages";
import { feed, rng, teamOf } from "./core";
import { MODELS } from "./data/categories";
import { fnv } from "./rng";
import { isCLevel, outputBoost, seatHolder } from "./exec";
import type { Feature, GameState, Person, Product } from "./types";

export const AB_MIN_DAYS = 14,
  TALK_DAYS = 28,
  TALK_RIGHT = 0.9,
  MDE = 0.1;
/** the hidden worth of a feature: 2, 1 or 0, a third each. The MVP is the product itself and compliance work just
 *  counts as done: the thirds are about ideas tried on top. */
export function fitOf(p: Product, f: Feature): 0 | 1 | 2 {
  if (f.origin === "compliance" || f.origin === "mvp") return 1;
  let h = fnv(`${p.id}|${f.name}`);
  // MurmurHash3's fmix32 finaliser, so similar names don't land together
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  const u = (h >>> 0) / 2 ** 32;
  return u < 1 / 3 ? 2 : u < 2 / 3 ? 1 : 0;
}
/** users an A/B test needs, both groups together */
export function abUsers(p: Product) {
  const c = Math.min(0.5, MODELS[p.model].conv),
    d = MDE * c;
  return Math.ceil((2 * 16 * c * (1 - c)) / (d * d));
}
/** how a PM would test a feature on this product now, and how long it takes */
export function testPlan(p: Product): { how: "ab" | "talk"; days: number } {
  const ab = p.stage === "dev" || p.users < 1 ? Infinity : Math.ceil(Math.max(AB_MIN_DAYS, (AB_MIN_DAYS * abUsers(p)) / p.users));
  return ab <= TALK_DAYS ? { how: "ab", days: ab } : { how: "talk", days: TALK_DAYS };
}
/** [#272] A PM's test takes the base days divided by the management and department boost (leadership speeds discovery). */
export function testPlanFor(s: GameState, p: Product, pm: Person): { how: "ab" | "talk"; days: number } {
  const plan = testPlan(p);
  return { ...plan, days: Math.max(1, Math.round(plan.days / Math.max(1, outputBoost(s, pm)))) };
}
const pmsOn = (s: GameState, p: Product): Person[] =>
  s.people.filter(
    (x) =>
      x.role === "pm" && !isCLevel(x) && teamOf(s, x.id)?.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id) === true,
  );
export const hasPm = (s: GameState, p: Product) => pmsOn(s, p).length > 0;
const testable = (f: Feature) => f.status === "todo" && f.origin !== "compliance" && f.origin !== "mvp" && f.seen == null && !f.test;

export function discoveryTick(s: GameState) {
  for (const p of s.products) {
    for (const f of p.features) {
      if (!f.test || s.day < f.test.from + f.test.days) continue;
      const real = fitOf(p, f),
        r = rng(s);
      f.seen = f.test.how === "ab" || r.chance(TALK_RIGHT) ? real : ([0, 1, 2].filter((x) => x !== real)[r.int(0, 1)] as 0 | 1 | 2);
      const by = s.people.find((x) => x.id === f.test!.by)?.name ?? "";
      delete f.test;
      if (f.seen !== 1)
        feed(
          s,
          f.seen === 2 ? "good" : "",
          f.seen === 2
            ? feedMsg("{{name}}: “{{f}}” tested well", { name: p.name, f: feedMsg(f.name) })
            : feedMsg("{{name}}: users wouldn't use “{{f}}”", { name: p.name, f: feedMsg(f.name) }),
          f.seen === 2
            ? feedMsg("{{pm}}'s test says it's worth about twice an average feature. It goes to the top of the backlog.", { pm: by })
            : feedMsg("{{pm}}'s test says it wouldn't be used. It stays in the backlog, but the team won't build it unless you pick it.", {
                pm: by,
              }),
        );
    }
  }
  const cpo = seatHolder(s, "product");
  for (const pm of s.people) {
    if (pm.role !== "pm" || pm.hours <= 0) continue;
    if (s.products.some((p) => p.features.some((f) => f.test?.by === pm.id))) continue;
    const isCpo = isCLevel(pm) && cpo.who?.id === pm.id;
    if (isCLevel(pm) && !isCpo) continue;
    const t = teamOf(s, pm.id);
    // [#302] the CPO always tests across the whole portfolio, prioritising products no PM covers
    const mine = isCpo ? s.products : s.products.filter((p) => t?.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id));
    const cands = mine.flatMap((p) => p.features.filter(testable).map((f) => ({ p, f })));
    if (!cands.length) continue;
    const { p, f } = cands.sort((a, b) => (isCpo ? Number(hasPm(s, a.p)) - Number(hasPm(s, b.p)) : 0) || b.f.votes - a.f.votes)[0];
    const plan = testPlanFor(s, p, pm);
    f.test = { from: s.day, days: plan.days, how: plan.how, by: pm.id };
  }
}
