// [#96] Rules for foreigners buying a home: shown on Countries, enforced when you buy.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { lookHomes } from "../engine/homes";
import { permitTick } from "../engine/permitTick";
import { buyCheck } from "../engine/buyRules";
import { BuyThere } from "./screens/Countries";

type S = ReturnType<typeof newGame>;
const forSale = (s: S, city: string, type: string) => {
  lookHomes(s, city);
  const l = (s.homeMarket ?? []).find((x) => x.city === city)!;
  l.type = type;
  l.sale = true;
  return l;
};
const html = (s: S, cc: string) => renderToStaticMarkup(createElement(BuyThere, { s, cc, m: (v: number) => `€${v}` }));

describe("[#96] foreign buyers", () => {
  it("Romania before 2007: no land for foreigners, flats are fine", () => {
    const s = newGame(21, "mad", undefined, 1998);
    s.age0 = 30; // an adult founder (#30)
    s.savings = 500000;
    const h = forSale(s, "buh", "house");
    expect(act(s, { t: "buyToLet", type: h.type, lid: h.id, down: 1 })).toMatch(/Foreigners can't buy/);
    const f = forSale(s, "buh", "flat");
    expect(act(s, { t: "buyToLet", type: f.type, lid: f.id, down: 1 })).toMatch(/It's yours/);
    expect(html(s, "RO")).toContain("Constitution art. 44");
  });
  it("Switzerland: Lex Koller keeps out buyers living abroad", () => {
    const s = newGame(22, "mad", undefined, 2010);
    s.age0 = 30; // an adult founder (#30)
    s.savings = 2000000;
    const f = forSale(s, "zrh", "flat");
    expect(act(s, { t: "buyToLet", type: f.type, lid: f.id, down: 1 })).toMatch(/Lex Koller/);
    expect(html(s, "CH")).toContain("not allowed");
  });
  it("Singapore: foreigners pay the Additional Buyer's Stamp Duty", () => {
    const s = newGame(23, "mad", undefined, 2024);
    s.age0 = 30; // an adult founder (#30)
    s.savings = 5000000;
    const f = forSale(s, "sin", "flat");
    const c = buyCheck(s, "sin", "flat");
    expect(c.tax).toBe(0.6);
    const before = s.savings;
    expect(act(s, { t: "buyToLet", type: f.type, lid: f.id, down: 1 })).toMatch(/It's yours/);
    expect(s.ptx.some((x) => x.note === "Foreign buyer tax" && x.amt < 0)).toBe(true);
    expect(before - s.savings).toBeGreaterThan(-s.ptx.find((x) => x.note === "Foreign buyer tax")!.amt);
  });
  it("Denmark: a permit to buy, applied for, granted, then the purchase goes through", () => {
    const s = newGame(24, "mad", undefined, 2010);
    s.age0 = 30; // an adult founder (#30)
    s.savings = 2000000;
    const f = forSale(s, "cph", "flat");
    expect(act(s, { t: "buyToLet", type: f.type, lid: f.id, down: 1 })).toMatch(/You need a permit to buy/);
    expect(html(s, "DK")).toContain("needs a permit");
    expect(act(s, { t: "applyBuyPermit", cc: "DK" })).toMatch(/decision in about/);
    const pm = s.permits!.find((x) => x.kind === "prop")!;
    pm.refuse = 0;
    s.day = pm.ready;
    permitTick(s);
    expect(s.buyPermits?.DK).toBeGreaterThan(s.day);
    expect(html(s, "DK")).toContain("permit held");
    const f2 = forSale(s, "cph", "flat");
    expect(act(s, { t: "buyToLet", type: f2.type, lid: f2.id, down: 1 })).toMatch(/It's yours/);
  });
  it("a citizen buys freely at home", () => {
    const s = newGame(25, "mad", undefined, 2010);
    s.age0 = 30; // an adult founder (#30)
    expect(buyCheck(s, "mad", "house").ban).toBeUndefined();
    expect(buyCheck(s, "mad", "house").permit).toBeUndefined();
  });
});
