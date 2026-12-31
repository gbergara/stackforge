// [#314] Office listings use real districts from DISTRICTS (Bucharest etc.), not a hard-coded English "Centre".
import { describe, expect, it } from "vitest";
import { newGame, type GameState } from "./index";
import { registerNow } from "./incorporation";
import { makeListing } from "./offices";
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
});
