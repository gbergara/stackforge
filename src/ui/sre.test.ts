// [#129] SRE: a reliability skill learned on the job, SRE teams, and fewer failed releases as SRE matures.
import { createProduct, makePerson, newGame, registerNow, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ask } from "../engine/ask";
import { reliability } from "../engine/reliability";
import { dutyBuckets, productBuckets } from "../engine/work";
import { Reliability } from "./screens/Products";
import { PersonCard } from "./person";

/** starting reliability, security and database skill of a Regular hire */
const starts = (role: string, prog: number, ops: number) =>
  ask<[rel: number, sec: number, db: number]>(newGame(1), { q: "starts", role, level: 2, sk: [prog, 0, ops, 0] });
function setup() {
  const s = newGame(12, undefined, undefined, 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 2_000_000;
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "live";
  p.launchDay = s.day - 100;
  p.users = 4000;
  const ops = makePerson(s, { name: "Olga Ops", cc: "ES", sk: [40, 10, 70, 10], techs: ["Linux", "PHP"], trait: "Calm" }, "ops", 3000);
  const dev = makePerson(s, { name: "Dana Dev", cc: "ES", sk: [70, 20, 30, 10], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
  s.people.push(ops, dev);
  return { s, p, ops, dev };
}

describe("[#129] SRE", () => {
  it("ops engineers start with reliability skill; developers with a little; others none", () => {
    expect(starts("ops", 0, 70)[0]).toBe(40);
    expect(starts("backend", 0, 40)[0]).toBe(8);
    expect(starts("marketer", 0, 40)[0]).toBe(0);
    const { ops, dev } = setup();
    expect(ops.rel).toBeGreaterThan(dev.rel ?? 0);
  });

  it("an SRE team works on the product, learns, and its maturity cuts failed releases toward DORA's elite band", () => {
    const { s, p, ops, dev } = setup();
    expect(reliability(s, p).fails).toBeCloseTo(0.53, 5);
    expect(dutyBuckets([["F", 1]], ["sre"]).map(([k]) => k)).toEqual(["SRE"]);
    const t = s.teams[0];
    t.duties = ["sre"];
    t.members.push(ops.id, dev.id);
    t.alloc = [{ target: { kind: "product", id: p.id }, share: 1 } as never];
    const rel0 = dev.rel ?? 0;
    for (let i = 0; i < 60 || !dev.hours; i++) tick(s);
    expect(dev.activities.some((a) => a.detail?.kind === "sre")).toBe(true);
    expect(dev.rel ?? 0).toBeGreaterThan(rel0);
    expect(reliability(s, p).sre).toBeGreaterThan(0);
    expect(reliability(s, p).fails).toBeLessThan(0.53);
    p.sreAvg = 99;
    expect(reliability(s, p).fails).toBeCloseTo(0.075, 5);
    const html = renderToStaticMarkup(createElement(Reliability, { s, p }));
    expect(html).toContain("SRE maturity 100%");
    expect(renderToStaticMarkup(createElement(PersonCard, { s, p: dev }))).toContain("Reliability");
  });

  it("a spent error budget sends developers to SRE work", () => {
    const { p, dev } = setup();
    p.ebHalt = 1;
    expect(productBuckets(p, dev).some(([k]) => k === "SRE")).toBe(true);
    expect(productBuckets(p, dev).some(([k]) => k === "F")).toBe(false);
  });
});
