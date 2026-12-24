// [#33] A business product built for one industry: a smaller market at a scaled price, compliance work by year.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { indMarket, missingRules } from "../engine/industry";
import { refPrice } from "../engine/products";
import { MODELS } from "../engine/data/categories";
import { IndustryLine } from "./industryPick";
import type { IndustryId } from "../engine/data/industries";

function setup(y: number, industry?: IndustryId, cat = "saas") {
  const s = newGame(11, undefined, undefined, y);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  s.people[0].gear.pc = "pc"; // any computer
  act(s, {
    t: "newProduct",
    name: "Ledgerly",
    cat,
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
    industry,
  } as never);
  return { s, p: s.products[0] };
}

describe("[#33] industry targeting", () => {
  it("finance: 2.7% of the market at 3.34× the price", () => {
    const { s, p } = setup(2005, "finance");
    expect(p.industry).toBe("finance");
    expect(refPrice(p)).toBeCloseTo(MODELS.sub.price * 1.5 * 3.34, 5);
    expect(p.price).toBeCloseTo(refPrice(p), 5);
    expect(indMarket(s, p)).toBeCloseTo(0.027, 5);
    act(s, { t: "industry", id: p.id, industry: "" });
    expect(indMarket(s, p)).toBe(1);
    expect(refPrice(p)).toBeCloseTo(MODELS.sub.price * 1.5, 5);
  });

  it("health in 2019: the rules' work is on the backlog first and it can't sell until it ships", () => {
    const { s, p } = setup(2019, "health");
    const law = p.features.filter((f) => f.origin === "compliance").map((f) => f.name);
    expect(law).toEqual(["High-level data security", "GDPR special-category safeguards"]);
    expect(missingRules(s, p).length).toBe(2);
    expect(indMarket(s, p)).toBe(0);
    let html = renderToStaticMarkup(createElement(IndustryLine, { s, p }));
    expect(html).toContain("can&#x27;t win customers");
    for (const f of p.features) if (f.origin === "compliance") f.status = "done";
    expect(indMarket(s, p)).toBeCloseTo(0.073, 5);
    html = renderToStaticMarkup(createElement(IndustryLine, { s, p }));
    expect(html).not.toContain("win customers");
  });

  it("finance in 2024: DORA arrives a year ahead and binds from 2025; consumer products can't target", () => {
    const { s, p } = setup(2024, "finance");
    expect(p.features.some((f) => f.name === "DORA resilience testing")).toBe(true);
    expect(missingRules(s, p).length).toBe(0);
    s.day += 366;
    expect(missingRules(s, p).length).toBe(1);
    const c = setup(2010, undefined, "game");
    expect(act(c.s, { t: "industry", id: c.p.id, industry: "health" })).toContain("business products");
    expect(c.p.industry).toBeUndefined();
  });
});
