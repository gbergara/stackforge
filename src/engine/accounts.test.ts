// [#118] Several personal accounts: open one where you live, move money to it, let it pay your bills.
import { act, newGame, tick } from "../testPlay";
import { describe, expect, it } from "vitest";

import { abroadCosts } from "./abroad";
import { acctCountries, extraBalance, openable, transferCost, acctOf, WIRE_FEE } from "./accounts";
import { serialize, deserialize } from "./state";

// a Spanish founder living in Kraków in 1999, banking with a Spanish bank
function kr() {
  const s = newGame(5, "noi", undefined, 1999);
  s.home = { ...s.home, city: "krk" };
  s.savings = 20000;
  s.pbank = "openbank";
  return s;
}
const plBank = (s: ReturnType<typeof kr>) => openable(s).find((x) => x.cc === "PL")!.banks[0];

describe("[#118] more than one personal account", () => {
  it("you can open accounts where you live and in your own country", () => {
    const s = kr();
    expect(acctCountries(s)).toEqual(expect.arrayContaining(["PL", "ES"]));
    act(s, { t: "openAcct", bank: plBank(s).id });
    expect(s.paccts).toHaveLength(1);
    expect(s.paccts![0].cc).toBe("PL");
  });
  it("a transfer to Poland in 1999 pays the conversion and the cross-border charge", () => {
    const s = kr();
    act(s, { t: "openAcct", bank: plBank(s).id });
    const id = s.paccts![0].id,
      c = transferCost(s, acctOf(s, "main")!, acctOf(s, id)!, 1000);
    expect(c.wire).toBe(WIRE_FEE);
    expect(c.fx).toBe(20);
    const before = s.savings;
    act(s, { t: "transfer", from: "main", to: id, amt: 1000 });
    expect(s.paccts![0].bal).toBe(1000);
    expect(before - s.savings).toBeCloseTo(1000 + c.total, 2);
    expect(extraBalance(s)).toBe(1000);
  });
  it("paying living costs from the Polish account stops the conversion markup and takes the money from there", () => {
    const s = kr();
    expect(abroadCosts(s).living).toBeGreaterThan(0);
    act(s, { t: "openAcct", bank: plBank(s).id });
    const id = s.paccts![0].id;
    act(s, { t: "transfer", from: "main", to: id, amt: 5000 });
    act(s, { t: "setRoute", what: "living", id });
    expect(abroadCosts(s).living).toBe(0);
    const main = s.savings,
      pl = s.paccts![0].bal;
    for (let i = 0; i < 10; i++) tick(s);
    expect(s.paccts![0].bal).toBe(pl); // [#405] pending until the month is booked
    for (let i = 0; i < 25; i++) tick(s);
    const booked = s.paccts![0].tx.filter((e) => e.dd);
    expect(booked.some((e) => e.note === "living")).toBe(true);
    expect(s.paccts![0].bal).toBeLessThan(pl);
    expect(s.savings).toBeGreaterThanOrEqual(main - 50); // only one-offs, not living costs
  });
  it("closing an account brings its balance home and the bills back to the main account", () => {
    const s = kr();
    act(s, { t: "openAcct", bank: plBank(s).id });
    const id = s.paccts![0].id;
    act(s, { t: "transfer", from: "main", to: id, amt: 500 });
    act(s, { t: "setRoute", what: "living", id });
    const before = s.savings;
    act(s, { t: "closeAcct", id });
    expect(s.paccts).toHaveLength(0);
    expect(s.route?.living).toBeUndefined();
    expect(s.savings).toBeGreaterThan(before + 400);
  });
  it("accounts survive a save and load; an old save has none", () => {
    const s = kr();
    act(s, { t: "openAcct", bank: plBank(s).id });
    expect(deserialize(serialize(s)).paccts).toHaveLength(1);
    expect(deserialize(serialize(kr())).paccts ?? []).toHaveLength(0);
  });
});
