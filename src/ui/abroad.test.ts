// [#106] Banking across borders: conversion fees when your bank's currency differs from where you live or borrow, none
// in the euro area from 2002 or with a neobank; an account at a foreign lender with its fee; Bank account shows it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { tick } from "../engine/tick";
import { abroadCosts, converts, curOf } from "../engine/abroad";
import { lenderFor, myBank } from "../engine/banks";
import { bankById } from "../engine/data/banks";
import { OtherLenders } from "./bankAccount";

describe("[#106] banking across borders", () => {
  it("currencies: the euro from the cash changeover", () => {
    expect(curOf("ES", 1998)).toBe("ESP");
    expect(curOf("ES", 2005)).toBe("EUR");
    expect(curOf("PL", 2005)).toBe("PLN");
  });
  it("a Spanish bank's card in Kraków pays the markup, charged monthly; Bank account shows it", () => {
    const s = newGame(9, "krk", undefined, 2005);
    s.pbank = "lacaixa";
    expect(converts(myBank(s), "PL", 2005)).toBe(true);
    const c = abroadCosts(s);
    expect(c.living).toBeGreaterThan(0);
    const before = s.savings;
    for (let i = 0; i < 40 && s.feed.every((f) => !/another currency/.test(f.title)); i++) tick(s);
    expect(s.feed.some((f) => /another currency/.test(f.title) && f.mail)).toBe(true);
    expect(s.savings).not.toBe(before);
    expect(renderToStaticMarkup(createElement(OtherLenders, { s }))).toContain("Across borders");
  });
  it("in the euro area, or with a neobank, nothing", () => {
    const s = newGame(9, "par", undefined, 2005);
    s.pbank = "lacaixa";
    expect(abroadCosts(s).living).toBe(0);
    const neo = bankById("n26");
    if (neo) expect(converts(neo, "PL", 2020)).toBe(false);
  });
  it("a mortgage from a Polish bank comes with an account there", () => {
    const s = newGame(9, "noi", undefined, 2005);
    s.props = [
      {
        id: "p1",
        type: "flat",
        area: "x",
        value: 50000,
        paid: 10000,
        since: 0,
        loan: { bal: 40000, rate: 0.06, pay: 250, left: 300, months: 300, bank: lenderFor(s, "PL") },
        tenant: null,
        vacantSince: 0,
        city: "krk",
        m2: 50,
      },
    ] as never;
    const c = abroadCosts(s);
    expect(c.accounts.length).toBe(1);
    expect(c.repay).toBe(5);
    const html = renderToStaticMarkup(createElement(OtherLenders, { s }));
    expect(html).toContain("Current account · for the repayments");
  });
});
