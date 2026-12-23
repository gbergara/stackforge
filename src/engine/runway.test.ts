// [#93] Before a company, runway is measured on your own account, not the (empty) company cash.
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { insights } from "./insights";
import { burn, mrr } from "./ledger";
import { createProduct } from "./products";

describe("[#93] runway before a company", () => {
  it("uses your personal account", () => {
    const s = newGame(3, "mad", undefined, 1997);
    const pr = createProduct(s, {
      name: "Ledger",
      cat: "saas",
      model: "sub",
      features: ["Invoicing"],
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "vps" },
    });
    pr.stage = "live";
    pr.hostBase = 363;
    const net = mrr(s) - burn(s);
    expect(net).toBeLessThan(0);
    expect(s.company).toBeFalsy();
    expect(s.cash).toBe(0);
    s.savings = 4995;
    expect(insights(s).some((i) => /^Runway/.test(i.title))).toBe(false);
    s.savings = Math.round(-net * 1.5);
    const r = insights(s).find((i) => /^Runway/.test(i.title));
    expect(r?.title).toMatch(/Runway: 1\.5 months/);
  });
});
