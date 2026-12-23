// [#91] Self-employed contributions where the game has no scheme of the country's own: the country's social security
// rate on the pay you take, never below a minimum base moved to local pay.
import { describe, expect, it } from "vitest";
import { selfFallback } from "./tax";
import { ssRate } from "./data/countries";

describe("[#91] self-employed fallback", () => {
  it("uses the country's own rate and grows with pay above the floor", () => {
    const lo = selfFallback("AT", 2015, 0),
      hi = selfFallback("AT", 2015, 6000);
    expect(lo).toBeGreaterThan(0);
    expect(hi).toBe(Math.round(ssRate("AT", 2015) * 6000));
  });
  it("a poorer country's floor is lower", () => {
    expect(selfFallback("RO", 2015, 0)).toBeLessThan(selfFallback("AT", 2015, 0));
  });
});
