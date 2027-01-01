// [#106] Banking across borders: conversion fees when your bank's currency differs from where you live or borrow, none
// in the euro area from 2002 or with a neobank; an account at a foreign lender with its fee; Bank account shows it.
import { newGame, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { banking } from "../engine/banks";
import { OtherLenders } from "./bankAccount";

describe("[#106] banking across borders", () => {
  it("a Spanish bank's card in Kraków pays the markup, charged monthly; Bank account shows it", () => {
    const s = newGame(9, "krk", undefined, 2005);
    s.pbank = "lacaixa";
    const c = banking(s);
    expect(c.living).toBeGreaterThan(0);
    const before = s.savings;
    for (let i = 0; i < 40 && s.feed.every((f) => !/another currency/.test(f.title)); i++) tick(s);
    expect(s.feed.some((f) => /another currency/.test(f.title) && f.mail)).toBe(true);
    expect(s.savings).not.toBe(before);
    expect(renderToStaticMarkup(createElement(OtherLenders, { s }))).toContain("Across borders");
  });
  it("in the euro area, nothing", () => {
    const s = newGame(9, "par", undefined, 2005);
    s.pbank = "lacaixa";
    expect(banking(s).living).toBe(0);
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
        loan: { bal: 40000, rate: 0.06, pay: 250, left: 300, months: 300, bank: "pko" },
        tenant: null,
        vacantSince: 0,
        city: "krk",
        m2: 50,
      },
    ] as never;
    const c = banking(s);
    expect(c.lenders.length).toBe(1);
    expect(c.repay).toBe(5);
    const html = renderToStaticMarkup(createElement(OtherLenders, { s }));
    expect(html).toContain("Current account · for the repayments");
  });
});
