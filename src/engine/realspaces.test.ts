// [#76] Noia and its real coworking space appear from the year it opened, at its own price.
import { tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { cityById, REAL_SPACES } from "./data/offices";
import { realListings, deskRent } from "./offices";

describe("[#76] real coworking spaces", () => {
  it("Noia is a start city in Spain", () => {
    expect(cityById("noi")).toMatchObject({ l: "Noia", cc: "ES" });
    expect(newGame(1, "noi").home?.city ?? "noi").toBe("noi");
  });
  it("O Coworking is listed in Noia from 2025, not before, priced like its Resident plan", () => {
    const early = newGame(3, "noi", undefined, 2005);
    expect(realListings(early)).toHaveLength(0);
    const s = newGame(3, "noi", undefined, 2025);
    s.day = 7 * 30;
    while (s.day % 7 !== 6) s.day++;
    tick(s);
    const l = s.officeMarket.find((x) => x.name === "O Coworking")!;
    expect(l).toBeTruthy();
    expect(l.city).toBe("noi");
    expect(l.url).toBe(REAL_SPACES[0].url);
    // 2025–26: €181.50 with VAT = €150 a desk; the city's desk rate follows Spain's cycle from 2019's €130
    expect(l.rent).toBeGreaterThanOrEqual(140);
    expect(l.rent).toBeLessThanOrEqual(165);
    expect(Math.abs(deskRent(s, "noi") - 150)).toBeLessThan(15);
    expect(realListings(s)).toHaveLength(0); // listed once
  });
});
