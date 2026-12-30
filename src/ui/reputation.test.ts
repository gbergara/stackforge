import { tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { DOCS } from "../engine/docs";
import { registerNow } from "../engine/incorporation";
import { repTarget } from "../engine/reputation";
import { createProduct } from "../engine/products";

describe("[#137] reputation follows what users think of your products", () => {
  it("drifts toward good × known once products have users, and not before", () => {
    const s = newGame(5, undefined, undefined, 2005);
    s.savings += 3000;
    registerNow(s, "Testco", "llc");
    expect(repTarget(s)).toBeNull();
    const p = createProduct(s, {
      name: "Good",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    } as never);
    Object.assign(p, { stage: "live", launchDay: s.day, users: 1_000_000, paying: 1000, rating: 4.6, votes: 500, rsum: 2300 });
    const t = repTarget(s)!;
    expect(t).toBeCloseTo(90, 0);
    s.rep = 0;
    for (let d = 0; d < 30; d++) tick(s);
    expect(s.rep).toBeGreaterThan(1);
    expect(s.repLog.some((e) => e.why === "What users think of your products")).toBe(true);
    expect(DOCS.some((d) => d.id === "reputation")).toBe(true);
  });
});

import { interviewRead } from "../engine/hiring";
describe("[#140] every interview gives a potential reading", () => {
  it("sets the signal when it marks someone interviewed, and keeps an existing one", () => {
    const s = newGame(5, undefined, undefined, 2005);
    const a: { iv?: boolean; signal?: number; potential?: number } = { potential: 1.4 };
    interviewRead(s, a);
    expect(a.iv).toBe(true);
    expect(a.signal).toBeGreaterThan(0.4);
    const first = a.signal;
    interviewRead(s, a);
    expect(a.signal).toBe(first);
  });
});
