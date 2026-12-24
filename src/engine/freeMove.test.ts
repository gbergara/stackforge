// Stability run on 0.72.3: moving back to your parents (free) was refused while overdrawn, so rent kept piling up.
import { describe, expect, it } from "vitest";
import { act, newGame } from "./index";

describe("moving back to your parents while overdrawn", () => {
  for (const bal of [-2088, -1, 0, 1])
    it(`works at ${bal} €, keeps the debt and stops the rent`, () => {
      const s = newGame(4, "mad");
      s.age0 = 25;
      s.home = { id: "studio", own: false, value: 0, since: 0, loan: null, city: "mad" } as never;
      s.savings = bal;
      const msg = act(s, { t: "moveHome", id: "parents", buy: false } as never);
      expect(msg).not.toMatch(/Moving costs/);
      expect(s.home.id).toBe("parents");
      expect(s.savings).toBe(bal);
    });
  it("a paid move still needs the money", () => {
    const s = newGame(4, "mad");
    s.age0 = 25;
    s.savings = -100;
    expect(act(s, { t: "moveHome", id: "studio", buy: false } as never)).toMatch(/Moving costs/);
  });
});
