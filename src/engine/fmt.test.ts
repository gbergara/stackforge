// [#348] Formatting: tiny negative amounts that round to €0 must not render as "−€0".
import { describe, expect, it } from "vitest";
import { fmt$ } from "./core";

describe("[#348] money formatting", () => {
  it("never shows negative zero after rounding", () => {
    expect(fmt$(-0.37)).toBe("€0");
    expect(fmt$(-0.0001)).toBe("€0");
    expect(fmt$(-1.4)).toBe("−€1");
    expect(fmt$(-1.6)).toBe("−€2");
    expect(fmt$(0)).toBe("€0");
  });
});
