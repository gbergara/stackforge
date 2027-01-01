// [#86] developer pay in the poorest countries: a floor from GNI per capita, fitted on the surveyed countries
import { newGame } from "../testPlay";
import { describe, expect, it } from "vitest";
import { PAY_FIT, SURVEYED, countryPath, payFloor } from "./data/wagePaths";
import { cityPay, payLevel } from "./jobMarket";
import { WORLD } from "./data/world";
import { GNI, GNI_YEARS } from "./data/gni";
import { marketPay } from "./data/people";
import { countryRows } from "./countryInfo";

const monthly = (cc: string, y: number) => marketPay(1, y) * countryPath(cc, y);

describe("developer pay floor from national income (#86)", () => {
  it("the fit is a real relationship: elasticity below one, most of the variance explained", () => {
    expect(PAY_FIT.n).toBeGreaterThanOrEqual(100);
    expect(PAY_FIT.b).toBeGreaterThan(0.4);
    expect(PAY_FIT.b).toBeLessThan(0.9);
    expect(PAY_FIT.r2).toBeGreaterThan(0.75);
  });

  it("no atlas country with data falls below its fitted pay, and the poorest pay a plausible wage", () => {
    for (const w of WORLD) {
      if (SURVEYED.includes(w.cc) || !GNI[w.cc]) continue;
      for (const y of GNI_YEARS) expect(countryPath(w.cc, y)).toBeGreaterThanOrEqual(payFloor(w.cc, y) - 1e-9);
    }
    for (const cc of ["KP", "AF", "ER", "SO", "KM", "MM", "LR", "MZ"])
      for (const y of [2012, 2020, 2024]) {
        expect(monthly(cc, y), `${cc} ${y}`).toBeGreaterThan(100);
        expect(monthly(cc, y), `${cc} ${y}`).toBeLessThan(600);
      }
  });

  it("surveyed paths are unchanged", () => {
    expect(countryPath("ES", 2010)).toBe(1);
    expect(countryPath("NG", 2002)).toBeCloseTo(0.12 + ((0.25 - 0.12) * 4) / 16, 6);
  });

  it("a city keeps its place inside its country, and the Countries page shows the new pay", () => {
    const s = newGame(1),
      then = newGame(1, "mad", undefined, 2015);
    const mz = WORLD.find((w) => w.cc === "MZ")!;
    expect(mz).toBeTruthy();
    const y = 2015;
    const row = countryRows(then).find((r) => r.cc === "MZ")!;
    expect(row.dev).toBeGreaterThan(100);
    expect(row.dev).toBeCloseTo(monthly("MZ", y), -1);
    // the country's level today is the raised path, not the atlas one
    expect(payLevel(s, "MZ")).toBeGreaterThan(0.04);
    // Maputo's pay index (0.04) is the atlas's 2024 level, so it pays the country's level, not a 25th of it
    expect((cityPay(s, "mpm") * payLevel(s, "ES")) / payLevel(s, "MZ")).toBeCloseTo(1, 6);
  });
});
