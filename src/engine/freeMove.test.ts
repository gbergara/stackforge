// Stability run on 0.72.3: moving back to your parents (free) was refused while overdrawn, so rent kept piling up.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { upgrade } from "./state";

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

describe("an owner moving back to their parents", () => {
  const owner = () => {
    const s = newGame(4, "mad");
    s.age0 = 30;
    s.home = { id: "flat", own: true, value: 200000, since: 0, loan: null, city: "mad", area: "centre", m2: 70 } as never;
    s.savings = 1000;
    return s;
  };
  it("can sell: the price less ≈3% costs goes to the account", () => {
    const s = owner();
    const msg = act(s, { t: "moveHome", id: "parents", buy: false } as never);
    expect(s.home.id).toBe("parents");
    expect(s.savings).toBe(1000 + 194000);
    expect(msg).toContain("sold for");
  });
  it("can keep it and let it", () => {
    const s = owner();
    act(s, { t: "moveHome", id: "parents", buy: false, keep: true } as never);
    expect(s.home.id).toBe("parents");
    expect(s.props?.length).toBe(1);
    expect(s.savings).toBe(1000);
  });
});

describe("your parents live in your hometown", () => {
  const away = (job?: { remote: boolean; city: string }) => {
    const s = newGame(4, "mad");
    s.age0 = 30;
    s.hometown = "mad";
    s.home = { id: "studio", own: false, value: 0, since: 0, loan: null, city: "bcn" } as never;
    s.savings = 500;
    if (job) s.employment = { client: "Acme", salary: 2000, since: 0, sideShare: 0, raiseAt: 365, ...job } as never;
    return s;
  };
  it("moving back takes you to their city, not the game's default one", () => {
    const s = away();
    act(s, { t: "moveHome", id: "parents", buy: false } as never);
    expect(s.home.id).toBe("parents");
    expect(s.home.city ?? "bcn").toBe("mad");
  });
  it("an on-site job in another city blocks it; a remote one doesn't", () => {
    const a = away({ remote: false, city: "bcn" });
    expect(act(a, { t: "moveHome", id: "parents", buy: false } as never)).toContain("Your parents live in");
    expect(a.home.id).toBe("studio");
    const b = away({ remote: true, city: "bcn" });
    act(b, { t: "moveHome", id: "parents", buy: false } as never);
    expect(b.home.id).toBe("parents");
  });
  it("an owner can keep the home empty", () => {
    const s = newGame(4, "mad");
    s.age0 = 30;
    s.home = { id: "flat", own: true, value: 200000, since: 0, loan: null, city: "mad", area: "centre", m2: 70 } as never;
    act(s, { t: "moveHome", id: "parents", buy: false, keep: true, empty: true } as never);
    expect(s.home.id).toBe("parents");
    expect(s.props?.[0]).toMatchObject({ use: "empty" });
  });
  it("a new game remembers the hometown; an older save finds it in the home history", () => {
    expect(newGame(1, "mad").hometown).toBe("mad");
    const old = JSON.parse(JSON.stringify(newGame(1, "mad")));
    delete old.hometown;
    old.propHist = {
      "h:parents:0": { id: "h:parents:0", name: "Rented home: Your parents' place", kind: "home", city: "mad", ev: [], vals: [] },
    };
    old.home = { id: "studio", own: false, value: 0, since: 400, loan: null, city: "bcn" };
    expect(upgrade(old).hometown).toBe("mad");
  });
});
