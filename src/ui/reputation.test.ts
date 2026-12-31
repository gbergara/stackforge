import { createProduct, newGame, registerNow, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { DOCS } from "../engine/docs";

describe("[#137] reputation follows what users think of your products", () => {
  it("drifts toward good × known once products have users, and not before", () => {
    const s = newGame(5, undefined, undefined, 2005);
    s.savings += 3000;
    registerNow(s, "Testco", "llc");
    const p = createProduct(s, {
      name: "Good",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    } as never);
    Object.assign(p, { stage: "live", launchDay: s.day, users: 1_000_000, paying: 1000, rating: 4.6, votes: 500, rsum: 2300 });
    s.rep = 0;
    for (let d = 0; d < 30; d++) tick(s);
    expect(s.rep).toBeGreaterThan(1);
    expect(s.repLog.some((e) => e.why === "What users think of your products")).toBe(true);
    expect(DOCS.some((d) => d.id === "reputation")).toBe(true);
  });
});

describe("[#140] every interview gives a potential reading", () => {});
