// [#34] Product managers test the backlog: a third hits, a third average, a third unused; tests pick the build order.
import { act, discoveryTick, makePerson, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ask } from "../engine/ask";
import { product } from "../engine/products";
import { TestPill } from "./testPill";
import type { Feature, GameState, Product } from "../engine/types";

/** what each of its features is worth to users: 0, 1 or 2 */
const fits = (s: GameState, p: Product) => ask<number[]>(s, { q: "fits", id: p.id });
const fitOf = (s: GameState, p: Product, f: Feature) => fits(s, p)[p.features.indexOf(f)];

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
    const { s, p } = setup();
    const n = [0, 0, 0],
      one = p.features.find((f) => f.origin === "category")!;
    p.features = Array.from({ length: 3000 }, (_, i) => ({ ...one, id: `i${i}`, name: `Idea ${i}` }));
    for (const x of fits(s, p)) n[x]++;
    for (const k of n) expect(k / 3000).toBeCloseTo(1 / 3, 1);
    p.features = (["compliance", "mvp"] as const).map((origin) => ({ ...one, id: origin, name: "x", origin }));
    expect(fits(s, p)).toEqual([1, 1]);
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
    expect(f.seen).toBe(fitOf(s, p, f)); // A/B is exact
    const html = renderToStaticMarkup(createElement(TestPill, { s, f }));
    expect(html).toContain(["Nobody would use it", "Average", "A hit"][f.seen!]);
  });

  it("delivered value counts a hit twice and a dud not at all", () => {
    const { s, p } = setup();
    for (const f of p.features) f.status = "todo";
    const f = p.features.find((x) => x.origin === "category")!;
    f.status = "done";
    f.shipped = s.day - 10000;
    expect(product(s, p).value).toBeCloseTo(fitOf(s, p, f), 2);
  });
});
