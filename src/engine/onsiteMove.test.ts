// [#159] With an on-site job you can't move home to another city; within the job's city, or with a remote job, you can.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { CITIES } from "./data/offices";

const setup = (remote: boolean) => {
  const s = newGame(4, "mad");
  s.savings = 1e6;
  s.age0 = 25; // an adult can sign a lease
  s.employment = { client: "Acme", salary: 2000, since: 0, sideShare: 0, raiseAt: 365, remote, city: "mad" } as never;
  const other = CITIES.find((c) => c.cc === "ES" && c.id !== "mad")!.id;
  const L = (id: string, city: string) =>
    ({ id, type: "flat", city, area: "centre", m2: 70, cond: 70, f: 1, fr: 1, sale: false, expires: s.day + 30 }) as never;
  s.homeMarket = [L("far", other), L("near", "mad")];
  return { s, other };
};

describe("[#159] moving home with an on-site job", () => {
  it("refuses a home in another city and says why", () => {
    const { s } = setup(false);
    const msg = act(s, { t: "moveHome", id: "flat", buy: false, lid: "far" } as never);
    expect(msg).toContain("on site");
    expect(s.home.city ?? "mad").toBe("mad");
  });
  it("allows the same city, and any city with a remote job", () => {
    const a = setup(false);
    expect(act(a.s, { t: "moveHome", id: "flat", buy: false, lid: "near" } as never)).not.toContain("on site");
    const b = setup(true);
    expect(act(b.s, { t: "moveHome", id: "flat", buy: false, lid: "far" } as never)).not.toContain("on site");
  });
});
