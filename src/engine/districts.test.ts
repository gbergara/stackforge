// [#91] Neighbourhoods beyond Spain, and generic areas in the country's language; online accountants named locally.
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { makeHomeListing } from "./homes";
import { DISTRICTS, genericAreas } from "./data/districts";
import { firmsNow } from "./gestoria";

describe("[#91] home areas and accountants in every country", () => {
  it("London listings are in real London neighbourhoods", () => {
    const s = newGame(2, "lon", undefined, 2005);
    const names = new Set(DISTRICTS.lon.map(([n]) => n));
    for (let i = 0; i < 10; i++) expect(names.has(makeHomeListing(s, "lon").area)).toBe(true);
  });
  it("cities without a list get generic areas in their language", () => {
    expect(genericAreas("DE")[1][0]).toBe("Altstadt");
    expect(genericAreas("ES")[0][0]).toBe("Centro");
    expect(genericAreas("JP")[0][0]).toBe("Centre");
  });
  it("the online accountant has a local name", () => {
    const s = newGame(3, "ber", undefined, 2015);
    s.company = { cc: "DE" } as never;
    expect(firmsNow(s).find((f) => f.key === "online")?.n).toBe("SteuerKlar");
  });
});
