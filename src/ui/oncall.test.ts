// [#36] The error-budget policy halts feature work; out-of-hours incidents page the on-call engineer.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { createProduct } from "../engine/products";
import { ebPolicyDay, OFF_HOURS, pageAtNight, pages, rota } from "../engine/reliability";
import { productBuckets } from "../engine/work";
import { fnv } from "../engine/rng";
import { Reliability } from "./screens/Products";

function setup() {
  const s = newGame(9, undefined, undefined, 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "live";
  p.launchDay = s.day - 200;
  p.users = 5000;
  p.bugs = 5;
  p.slo = 0.995; // 3.6 hours a month
  const dev = makePerson(s, { name: "Dana Dev", cc: "ES", sk: [70, 30, 30, 30], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
  const ops = makePerson(s, { name: "Olga Ops", cc: "ES", sk: [40, 10, 80, 10], techs: ["Linux"], trait: "Calm" }, "ops", 3000);
  s.people.push(dev, ops);
  ops.activities = [{ target: { kind: "product", id: p.id }, label: "Run", task: "Run", share: 1 }];
  return { s, p, dev, ops };
}

describe("[#36] error-budget policy and on-call", () => {
  it("a spent budget stops feature work until it recovers; the policy can be turned off", () => {
    const { s, p, dev } = setup();
    expect(productBuckets(p, dev).some(([k]) => k === "F")).toBe(true);
    p.incidents = [{ d: s.day - 3, h: 5, users: 5000, cause: "a bad deploy" }];
    ebPolicyDay(s, p);
    expect(p.ebHalt).toBe(s.day);
    const b = productBuckets(p, dev);
    expect(b.some(([k]) => k === "F")).toBe(false);
    expect(b.some(([k]) => k === "Bugfix")).toBe(true);
    expect(s.feed.some((f) => /feature releases stop/.test(JSON.stringify(f.title)))).toBe(true);
    expect(renderToStaticMarkup(createElement(Reliability, { s, p }))).toContain("Feature releases stopped");
    s.day += 31;
    ebPolicyDay(s, p);
    expect(p.ebHalt).toBeUndefined();
    s.day -= 31;
    ebPolicyDay(s, p);
    expect(p.ebHalt).toBeDefined();
    act(s, { t: "ebPolicy", id: p.id, on: false });
    ebPolicyDay(s, p);
    expect(p.ebHalt).toBeUndefined();
    expect(productBuckets(p, dev).some(([k]) => k === "F")).toBe(true);
  });

  it("about 3 in 4 incidents fall out of hours and tire the on-call engineer; the panel shows the rota", () => {
    const { s, p, ops } = setup();
    expect(rota(s, p).map((x) => x.id)).toEqual([ops.id]);
    let night = 0;
    for (let d = 0; d < 2000; d++) if ((fnv(`${p.id}:${d}:night`) >>> 0) / 2 ** 32 < OFF_HOURS) night++;
    expect(night / 2000).toBeCloseTo(128 / 168, 1);
    while ((fnv(`${p.id}:${s.day}:night`) >>> 0) / 2 ** 32 >= OFF_HOURS) s.day++;
    const f0 = ops.fatigue;
    expect(pageAtNight(s, p, 3)?.id).toBe(ops.id);
    expect(ops.fatigue).toBeCloseTo(f0 + 3, 5);
    p.incidents = [{ d: s.day, h: 3, users: 5000, cause: "a full disk", night: ops.id }];
    expect(pages(s, p).get(ops.id)).toBe(1);
    const html = renderToStaticMarkup(createElement(Reliability, { s, p }));
    expect(html).toContain("People on call: 1");
    expect(html).toContain("Olga 1");
    expect(html).toContain("Error-budget policy");
  });
});
