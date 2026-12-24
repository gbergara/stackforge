// [#194] Personal insolvency sells what you own beyond your home first, and a payment plan allows no new debt:
// 30 days below zero (or three short instalments) and the court revokes it.
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { lifeTick } from "./life";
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
  it("sells your investments before setting a plan, and clears the debt if they cover it", () => {
    const s = debtor();
    ensureMarket(s);
    s.port = { nasdaq: { units: 50000 / s.mkt!.lvl.nasdaq, cost: 50000 } };
    lifeTick(s);
    expect(portValue(s)).toBe(0);
    expect(s.pdebt).toBeUndefined();
    expect(s.savings).toBeGreaterThan(0);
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
