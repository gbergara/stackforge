// [#335] Company advisor screen reads the deterministic report from the engine.
import { adoptAdvisorGoal } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { createProduct } from "../engine/products";
import { Advisor } from "./Advisor";
import { Leadership } from "./screens/Leadership";
import { advisorReport } from "../engine/advisor";
import { makePerson } from "../engine/hiring";

describe("[#335] advisor screen", () => {
  it("renders the report, finding cards and portfolio tables", () => {
    const s = newGame(1, "mad", "UiAdvisor", 2013);
    s.savings += 2000;
    registerNow(s, "UiAdvisor", "llc");
    s.cash = 30_000_000;
    const p = createProduct(s, {
      name: "LockedApp",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "shared" },
      features: ["Invoicing"],
      industry: "utilities",
    } as never);
    p.stage = "live";
    p.users = 5000;
    p.mrr = 50_000;
    p.rating = 4.8;
    p.debt = 80;
    p.gtm = { marketing: 0, sales: 1, support: 1, ops: 0.5, sre: 0, sec: 0 };
    s.products.push(p);
    const alone = renderToStaticMarkup(createElement(Advisor, { s, go: () => {} }));
    expect(alone).toContain("Nobody advises you");
    expect(alone).toContain("Nobody is looking");
    expect(alone).not.toContain("Industry lock");
    for (const way of ["review", "promote", "hire"]) expect(alone).toContain(`data-advice-way="${way}"`);
    s.strat = { review: { day: s.day, kind: "top", ids: advisorReport(s).findings.map((f) => f.id) } };
    const html = renderToStaticMarkup(createElement(Advisor, { s, go: () => {} }));
    expect(html).toContain("Company advisor");
    expect(html).toContain("Product portfolio diagnosis");
    expect(html).toContain("Industry lock");
    expect(html).toContain("LockedApp");
    expect(html).toContain("Category headroom");
    for (const a of ["money", "products", "tech", "people", "services"]) expect(html).toContain(`data-advisor-area="${a}"`);
    expect(html).toContain("Do it");
    expect(html).toContain("You (no CTO)");
    expect(html).toContain("Add to quarterly goals");
  });

  it("shows an adopted advisor goal in the quarterly plan owned by the CSO", () => {
    const s = newGame(2, "mad", "UiPlan", 2013);
    s.savings += 2000;
    registerNow(s, "UiPlan", "llc");
    s.cash = 30_000_000;
    const cso = makePerson(s, { name: "Ada Plan", cc: "ES", sk: [70, 80, 99, 99], techs: ["PHP"], trait: "Calm" }, "cso", 7000);
    Object.assign(cso, { track: "mgr", level: 7, lead: 100, hired: s.day - 200, eng: "employee" });
    s.people.push(cso);
    const p = createProduct(s, {
      name: "Saturated",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "shared" },
      features: ["Invoicing"],
      industry: "utilities",
    } as never);
    Object.assign(p, { stage: "live", users: 100_000, mrr: 100_000, debt: 80, rating: 4.8, ratingNow: 4.8 });
    p.gtm = { marketing: 0, sales: 1, support: 20, ops: 0.5, sre: 0, sec: 0 };
    s.products.push(p);
    s.exec = { q: "2013 Q1", day: s.day, props: [], picked: [], held: true, hist: [] };
    expect(adoptAdvisorGoal(s)).toContain("Advisor plan added");
    const html = renderToStaticMarkup(createElement(Leadership, { s }));
    expect(html).toContain("Fix what the company advisor found");
    expect(html).toContain("CSO");
    expect(html).toContain("Company · Advisor");
  });
});
