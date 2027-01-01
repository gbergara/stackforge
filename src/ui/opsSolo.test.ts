// [#101] Anyone technical can keep a product running and move its hosting: the founder with no company, or a
// developer without an ops engineer. Slower than a specialist, so coverage stays lower.
import { act, createProduct, newGame, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { reliability } from "../engine/reliability";
import { roleMatrix } from "../engine/roleMatrix";
import { product } from "../engine/products";

const solo = (ops?: number) => {
  const s = newGame(5, "mad", undefined, 1998);
  const f = s.people.find((x) => x.founder)!;
  f.hours = 50;
  f.sk = [55, 40, 50, 30];
  f.techs = ["Linux", "PHP", "PostgreSQL"];
  f.gear.pc = "pb486";
  s.jobOffer = { id: "j", client: "Mutua", ctype: "insurer", salary: 1300, expires: s.day + 10, sideShare: 0.5, lvl: 1 } as never;
  act(s, { t: "acceptJob" });
  const p = createProduct(s, {
    name: "site",
    cat: "website",
    model: "ads",
    features: ["Articles"],
    stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host: "closet" },
  });
  p.stage = "live";
  p.users = 440;
  act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: p.id }, share: 1 }] });
  if (ops != null) act(s, { t: "priorities", id: p.id, ops });
  for (let i = 0; i < 40; i++) tick(s);
  return { s, p };
};
describe("[#101] doing the operations yourself", () => {
  it("more of your time on keeping it running raises coverage", () => {
    const a = solo(),
      b = solo(0.5);
    expect(b.p.priorities.ops).toBe(0.5);
    expect(reliability(b.s, b.p).cover).toBeGreaterThan(reliability(a.s, a.p).cover * 2);
  });
  it("with no company you can move the hosting yourself", () => {
    const { s, p } = solo();
    act(s, { t: "migrate", id: p.id, g: "host", to: "shared" });
    for (let d = 0; d < 200 && p.mig; d++) tick(s);
    expect(p.stack.host).toBe("shared");
  });
  it("full-stack developers can do ops work, more slowly; backend developers do it as their own", () => {
    const ops = (role: string) => roleMatrix(newGame(3, undefined, undefined, 2012)).find((r) => r.id === role)!.tasks.Ops;
    expect(ops("fullstack").how).toBe("side");
    expect(ops("fullstack").pace).toBeLessThan(1);
    expect(ops("backend").pace).toBe(0.7); // [#132] side work now
  });
  it("without a company the alert offers your own time, not hiring", async () => {
    const { s, p } = solo();
    const { Reliability } = await import("./screens/Products");
    p.incidents = [{ d: s.day - 2, h: 5, cause: "a bad deploy", users: 440 }] as never;
    const html = renderToStaticMarkup(createElement(Reliability as never, { s, p }));
    expect(html).toContain("Needs operations");
    expect(html).toContain("Give it more of your time");
    expect(html).not.toContain("Hire an ops engineer");
  });
  it("[#102] a hosting move is a rehost: small", () => {
    const { s, p } = solo();
    p.features.forEach((f) => (f.status = "done"));
    const { moves } = product(s, p);
    expect(moves.host.main).toBeLessThan(moves.db.main);
    act(s, { t: "migrate", id: p.id, g: "host", to: "shared" });
    let d = 0;
    for (; d < 60 && p.mig; d++) tick(s);
    expect(p.stack.host).toBe("shared");
    expect(d).toBeLessThan(30);
  });
});
