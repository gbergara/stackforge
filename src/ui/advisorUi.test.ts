// [#335] Company advisor screen reads the deterministic report from the engine.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { createProduct } from "../engine/products";
import { Advisor } from "./Advisor";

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
    p.gtm = { marketing: 0, sales: 1, support: 1, ops: 0.5, sre: 0, sec: 0 };
    s.products.push(p);
    const html = renderToStaticMarkup(createElement(Advisor, { s, go: () => {} }));
    expect(html).toContain("Company advisor");
    expect(html).toContain("Product portfolio diagnosis");
    expect(html).toContain("Industry lock");
    expect(html).toContain("LockedApp");
    expect(html).toContain("Category headroom");
    expect(html).toContain("Action plan");
  });
});
