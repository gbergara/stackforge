// [#91] A year of play outside Spain: the money stays finite, and each game uses its own country's banks, neighbourhoods,
// stock exchange and self-employed contributions instead of Spain's.
import { act, makeHomeListing, newGame, tick } from "../testPlay";
import { describe, expect, it } from "vitest";

import { banking } from "./banks";
import { books } from "./ledger";
import { stocks } from "./market";
import { homeCc } from "./data/offices";

describe("[#91] playing outside Spain", () => {
  for (const [city, cc] of [
    ["ber", "DE"],
    ["par", "FR"],
    ["krk", "PL"],
  ] as const)
    it(`a year in ${city}`, () => {
      const s = newGame(5, city, undefined, 2010);
      expect(homeCc(s)).toBe(cc);
      expect(banking(s).mine.cc).toBe(cc);
      expect(makeHomeListing(s, city).area).not.toMatch(/^(Centre|Old town)$/);
      act(s, { t: "register", form: "sole", name: "Test" } as never);
      for (let i = 0; i < 365; i++) tick(s);
      expect(Number.isFinite(s.cash)).toBe(true);
      expect(Number.isFinite(s.savings)).toBe(true);
      if (s.company) expect(books(s).own).not.toBe(261); // what Spain charged in 2011
    });
  it("French companies list on Euronext Paris", () => expect(stocks(newGame(1, "par", undefined, 2010)).home).toBe("cac"));
});
