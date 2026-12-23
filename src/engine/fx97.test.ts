// [#97] Devaluations keep their own year: the leu in 1997 is ≈ 0.81 RON per euro, not interpolated across the crisis.
import { describe, expect, it } from "vitest";
import { fxRate } from "./countryInfo";

describe("[#97] exchange rates through the 1997–2003 devaluations", () => {
  it("Romania 1997–1998", () => {
    expect(fxRate("RO", 1997)!.rate).toBeCloseTo(0.813, 2);
    expect(fxRate("RO", 1998)!.rate).toBeCloseTo(0.995, 2);
  });
  it("Turkey 1998, Russia 1997, Ukraine 1998", () => {
    expect(fxRate("TR", 1998)!.rate).toBeCloseTo(0.292, 2);
    expect(fxRate("RU", 1997)!.rate).toBeCloseTo(6.56, 1);
    expect(fxRate("UA", 1998)!.rate).toBeCloseTo(2.75, 1);
  });
});
