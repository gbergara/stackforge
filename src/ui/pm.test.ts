// [#34] Product managers test the backlog: a third hits, a third average, a third unused; tests pick the build order.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { abUsers, discoveryTick, fitOf, testPlan } from "../engine/discovery";
import { deliveredValue, nextFeature } from "../engine/products";
import { TestPill } from "./testPill";
import type { Feature } from "../engine/types";

function setup() {
  const s = newGame(5, undefined, undefined, 2010);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  s.people[0].gear.pc = "pc";
  act(s, {
    t: "newProduct",
    name: "Ledgerly",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
    team: s.teams[0].id,
  } as never);
  const p = s.products[0];
  const t = s.teams[0];
  if (!t.alloc.some((a) => a.target.kind === "product")) t.alloc.push({ target: { kind: "product", id: p.id }, share: 1 } as never);
  const pm = makePerson(s, { name: "Pat Manager", cc: "ES", sk: [10, 50, 20, 60], techs: [], trait: "Calm" }, "pm", 3000);
  s.people.push(pm);
  t.members.push(pm.id);
  pm.hours = 8;
  return { s, p, pm };
}

describe("[#34] product managers", () => {
  it("features' hidden worth is a third each and averages one feature", () => {
    const { p } = setup();
    const n = [0, 0, 0];
    for (let i = 0; i < 3000; i++) n[fitOf(p, { name: `Idea ${i}`, origin: "category" } as Feature)]++;
    for (const k of n) expect(k / 3000).toBeCloseTo(1 / 3, 1);
    expect(fitOf(p, { name: "x", origin: "compliance" } as Feature)).toBe(1);
    expect(fitOf(p, { name: "x", origin: "mvp" } as Feature)).toBe(1);
  });

  it("an A/B test needs van Belle's sample; small products are interviewed instead", () => {
    const { p } = setup();
    expect(abUsers(p)).toBe(60800); // 2 × 16 × 0.05 × 0.95 / 0.005²
    expect(testPlan(p)).toEqual({ how: "talk", days: 28 });
    p.stage = "live";
    p.users = 60800;
    expect(testPlan(p)).toEqual({ how: "ab", days: 14 });
    p.users = 40000;
    expect(testPlan(p).days).toBe(22);
  });

  it("the PM tests the most-voted idea; hits are built first, duds skipped; the backlog shows it", () => {
    const { s, p, pm } = setup();
    p.stage = "live";
    p.users = 100000;
    for (const f of p.features) if (f.origin === "mvp") f.status = "done";
    discoveryTick(s);
    const f = p.features.find((x) => x.test)!;
    expect(f.test!.by).toBe(pm.id);
    expect(f.test!.how).toBe("ab");
    expect(renderToStaticMarkup(createElement(TestPill, { s, f }))).toContain("14 days left");
    s.day += 14;
    discoveryTick(s);
    expect(f.seen).toBe(fitOf(p, f)); // A/B is exact
    const html = renderToStaticMarkup(createElement(TestPill, { s, f }));
    expect(html).toContain(["Nobody would use it", "Average", "A hit"][f.seen!]);
    // the build order follows the verdicts
    const todo = p.features.filter((x) => x.status === "todo");
    for (const x of todo) x.seen = 0;
    todo[1].seen = 2;
    expect(nextFeature(p)?.id).toBe(todo[1].id);
    todo[1].seen = 0;
    expect(nextFeature(p)).toBeUndefined();
  });

  it("delivered value counts a hit twice and a dud not at all", () => {
    const { s, p } = setup();
    for (const f of p.features) f.status = "todo";
    const f = p.features.find((x) => x.origin === "category")!;
    f.status = "done";
    f.shipped = s.day - 10000;
    expect(deliveredValue(s, p)).toBeCloseTo(fitOf(p, f), 2);
  });
});
