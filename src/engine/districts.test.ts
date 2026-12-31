// [#91] Neighbourhoods beyond Spain, and generic areas in the country's language; online accountants named locally.
import { makeHomeListing, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import { DISTRICTS } from "./data/districts";
import { accountants } from "./gestoria";

describe("[#91] home areas and accountants in every country", () => {
  it("London listings are in real London neighbourhoods", () => {
    const s = newGame(2, "lon", undefined, 2005);
    const names = new Set(DISTRICTS.lon.map(([n]) => n));
    for (let i = 0; i < 10; i++) expect(names.has(makeHomeListing(s, "lon").area)).toBe(true);
  });
  it("the online accountant has a local name", () => {
    const s = newGame(3, "ber", undefined, 2015);
    s.savings += 50000;
    registerNow(s, "Testco", "llc");
    expect(accountants(s).firms.find((f) => f.id === "online")?.name).toBe("SteuerKlar");
  });
});
