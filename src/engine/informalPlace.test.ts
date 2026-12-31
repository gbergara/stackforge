// [#119] The unregistered-freelancing limit and the fee once registered follow the country you live in.
// [#91] Where the game has no scheme of the country's own: its social security rate on the pay you take, never below a
// minimum base moved to local pay.
import { newGame } from "../testPlay";
import { describe, expect, it } from "vitest";
import { ssRate } from "./data/countries";
import { registering } from "./incorporation";

const living = (city: string, year: number, pay = 0) => {
  const s = newGame(3, city, undefined, year);
  s.people[0].salary = pay;
  return registering(s).informal;
};
describe("[#119] freelancing unregistered, by country", () => {
  it("Spain keeps one year of minimum wage; Poland had no threshold before 2018", () => {
    expect(living("bcn", 1999).limit).toBeGreaterThan(5000);
    expect(living("krk", 1999).limit).toBe(0);
    expect(living("krk", 2019).limit).toBeGreaterThan(2500);
    expect(living("krk", 2019).limit).toBeLessThan(3500);
  });
  it("living in Kraków, the fee is Poland's scheme, not RETA", () => {
    const { scheme, fee } = living("krk", 1999);
    expect(scheme).not.toBe("RETA");
    expect(fee).toBeGreaterThan(0);
  });
});
describe("[#91] self-employed without a scheme of the country's own", () => {
  it("uses the country's own rate and grows with pay above the floor", () => {
    expect(living("vie", 2015).fee).toBeGreaterThan(0);
    expect(living("vie", 2015, 6000).fee).toBe(Math.round(ssRate("AT", 2015) * 6000));
  });
  it("a poorer country's floor is lower", () => {
    expect(living("buh", 2015).fee).toBeLessThan(living("vie", 2015).fee);
  });
});
