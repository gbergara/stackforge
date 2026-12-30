// [#348] Formatting: tiny negative amounts that round to €0 must not render as "−€0".
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/core";
import { fmt$, fmtMoney } from "./core";
import { fmtRev } from "./ranking";

const flat = (v: string) => v.replaceAll("\u00a0", " ");

describe("[#348] money formatting", () => {
  it("never shows negative zero after rounding", () => {
    expect(fmt$(-0.37)).toBe("€0");
    expect(fmt$(-0.0001)).toBe("€0");
    expect(fmt$(-1.4)).toBe("−€1");
    expect(fmt$(-1.6)).toBe("−€2");
    expect(fmt$(0)).toBe("€0");
  });
});

describe("[#387] Spanish and English money formatting", () => {
  afterEach(() => setLang("en"));
  it("writes Spanish amounts with the euro after the number and compact unit", () => {
    setLang("es");
    expect(flat(fmt$(1650))).toBe("1650 €");
    expect(flat(fmt$(0))).toBe("0 €");
    expect(flat(fmt$(-0.37))).toBe("0 €");
    expect(flat(fmtMoney(1.5, 2))).toBe("1,50 €");
    expect(flat(fmtMoney(1.2, 1, "M"))).toBe("1,2 M€");
    expect(flat(fmtRev(82.6e9))).toBe("82,6 B€");
    expect(flat(fmtRev(1.7e9))).toBe("1,7 B€");
    expect(flat(fmtRev(1.2e6))).toBe("1,2 M€");
  });
  it("keeps English amounts before the number", () => {
    setLang("en");
    expect(fmt$(1650)).toBe("€1,650");
    expect(fmtMoney(1.5, 2)).toBe("€1.50");
    expect(fmtRev(82.6e9)).toBe("€82.6B");
    expect(fmtRev(1.2e6)).toBe("€1.2M");
  });
});
