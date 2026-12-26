// [#314] Office listings use real districts from DISTRICTS (Bucharest etc.), not a hard-coded English "Centre".
import { describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState } from "./index";
import { registerNow } from "./incorporation";
import { listingAreas, makeListing } from "./offices";
import { fnv } from "./rng";
import { DISTRICTS } from "./data/districts";

function setup(seed = 314): GameState {
  const s = newGame(seed, "mad", "OfficeCo", 2012);
  s.savings += 2000;
  registerNow(s, "OfficeCo", "llc");
  s.cash = 500_000;
  return s;
}

describe("[#314] office listing neighbourhoods", () => {
  it("uses Bucharest's real districts instead of Centre and keeps the area for the map card", () => {
    const s = setup();
    const names = new Set(DISTRICTS.buh.map(([n]) => n));
    for (let i = 0; i < 20; i++) {
      for (const kind of ["office", "cowork"] as const) {
        const l = makeListing(s, "buh", kind);
        expect(l.area, `${kind} ${i}`).toBeTruthy();
        expect(names.has(l.area!), `${l.name} / ${l.area}`).toBe(true);
        expect(l.name).toContain(l.area!);
        expect(l.name).not.toContain("Centre");
      }
    }
  });

  it("rewrites old saved Centre listings to a deterministic real district on load", () => {
    const s = setup(315);
    s.mig = { ...(s.mig ?? {}), officeAreas: true };
    s.officeMarket = [
      {
        id: "old-listing-1",
        city: "buh",
        kind: "office",
        name: "120 m² loft, Centre",
        m2: 120,
        desks: 12,
        cond: 75,
        rent: 1800,
        price: 180000,
        expires: s.day + 30,
      },
    ];
    delete s.mig?.officeAreas;
    const loaded = deserialize(serialize(s));
    const l = loaded.officeMarket[0];
    const area = listingAreas("buh")[fnv(`old-listing-1:buh`) % listingAreas("buh").length];
    expect(l.area).toBe(area);
    expect(l.name).toBe(`120 m² loft, ${area}`);
    expect(l.name).not.toContain("Centre");
  });
});
