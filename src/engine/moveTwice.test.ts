// [#120] Clicking "Move in" again on the same day doesn't move you back and pay the movers twice.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";

import { moversCost } from "./life";

describe("[#120] one move a day", () => {
  it("a second move on the same day is refused and costs nothing", () => {
    const s = newGame(3, "noi", undefined, 1999);
    s.savings = 50000;
    s.home = { ...s.home, own: true, value: 14000, loan: null };
    s.props = [
      {
        id: "p1",
        type: s.home.id,
        value: 30000,
        loan: null,
        city: "mad",
        area: "Centro",
        m2: 71,
        use: "empty",
        since: 0,
        paid: 30000,
        vacantSince: 0,
        tenant: null,
      },
    ] as never;
    s.day += 1;
    act(s, { t: "moveIntoProp", id: "p1" });
    expect(s.home.city).toBe("mad");
    const after = s.savings,
      back = (s.props as unknown as { id: string; city?: string }[]).find((p) => p.city !== "mad")!;
    act(s, { t: "moveIntoProp", id: back.id });
    expect(s.home.city).toBe("mad");
    expect(s.savings).toBe(after);
    expect(moversCost(s)).toBeGreaterThan(400);
  });
});
