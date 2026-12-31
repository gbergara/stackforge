// [#194] Personal insolvency sells what you own beyond your home first, and a payment plan allows no new debt:
// 30 days below zero (or three short instalments) and the court revokes it.
import { lifeTick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";

import { ensureMarket, portValue } from "./market";

const debtor = () => {
  const s = newGame(1, "mad");
  s.age0 = 30;
  s.day = 400;
  s.savings = -20000;
  s.pdebt = { since: s.day - 180, step: 1 };
  return s;
};

describe("[#194] personal insolvency", () => {
  it("sells only as much of your investments as the debt needs (LEC art. 584), and clears it", () => {
    const s = debtor();
    ensureMarket(s);
    s.port = { nasdaq: { units: 50000 / s.mkt!.lvl.nasdaq, cost: 50000 } };
    lifeTick(s);
    expect(s.pdebt).toBeUndefined();
    expect(s.savings).toBeGreaterThanOrEqual(0);
    expect(s.savings).toBeLessThan(2000); // a margin for fees, not the whole fund
    expect(portValue(s)).toBeGreaterThan(27000);
  });
  it("with nothing to sell, a plan; then 30 days below zero revokes it and the debt comes back", () => {
    const s = debtor();
    lifeTick(s);
    expect(s.pdebt?.plan?.left).toBeGreaterThan(19000);
    expect(s.savings).toBeGreaterThanOrEqual(0);
    const owed = s.pdebt!.plan!.left;
    s.savings = -500; // new debt during the plan
    for (let i = 0; i < 31 && s.pdebt?.plan; i++) {
      s.day++;
      lifeTick(s);
    }
    expect(s.pdebt?.plan).toBeUndefined();
    expect(s.pdebt?.step).toBe(1);
    expect(s.savings).toBeLessThan(-owed);
  });
});

describe("[#215] a court-ordered sale takes only what the debt needs", () => {
  const prop = (id: string, value: number, loan = 0) =>
    ({
      id,
      type: "flat",
      area: id,
      city: "mad",
      m2: 70,
      value,
      paid: value,
      since: 0,
      loan: loan ? { bal: loan, rate: 0.03, pay: 500, left: 300, months: 300 } : null,
      tenant: null,
      vacantSince: 0,
    }) as never;
  it("of three rentals it sells the one that just covers a €12k overdraft, and keeps the other two", () => {
    const s = debtor();
    s.savings = -12000;
    s.props = [prop("big", 400000), prop("small", 60000, 30000), prop("mid", 150000)];
    lifeTick(s);
    expect(s.pdebt).toBeUndefined();
    expect(s.props!.map((p) => p.id).sort()).toEqual(["big", "mid"]);
    expect(s.savings).toBeGreaterThan(0);
  });
  it("when no single property covers it, it sells the biggest, then the cheapest that covers the rest", () => {
    const s = debtor();
    s.savings = -120000;
    s.props = [prop("a", 100000), prop("b", 90000), prop("c", 80000)];
    lifeTick(s);
    expect(s.pdebt).toBeUndefined();
    expect(s.props!.map((p) => p.id)).toEqual(["b"]); // a (€97k) leaves €23k: c covers it for less than b
  });
});
