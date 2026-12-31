// [#119] The unregistered-freelancing limit and the fee once registered follow the country you live in.
import { newGame } from "../testPlay";
import { describe, expect, it } from "vitest";
import { informalLimit, regFee } from "./tax";

describe("[#119] freelancing unregistered, by country", () => {
  it("Spain keeps one year of minimum wage; Poland had no threshold before 2018", () => {
    expect(informalLimit(1999, "ES")).toBeGreaterThan(5000);
    expect(informalLimit(1999, "PL")).toBe(0);
    expect(informalLimit(2019, "PL")).toBeGreaterThan(2500);
    expect(informalLimit(2019, "PL")).toBeLessThan(3500);
  });
  it("living in Kraków, the fee is Poland's scheme, not RETA", () => {
    const s = newGame(3, "krk", undefined, 1999);
    const f = regFee(s);
    expect(f.name).not.toBe("RETA");
    expect(f.v).toBeGreaterThan(0);
  });
});
