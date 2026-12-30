// [#111] Mortgages: partial early repayment on a let home with the fee of its country, the lender recorded on each loan,
// and Bank account showing each mortgage at the bank that lent it.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { myMortgages } from "../engine/mortgages";
import { lenderFor, myBank } from "../engine/banks";
import { BankProducts, OtherLenders } from "./bankAccount";
import type { Property } from "../engine/property";

const flat = (city: string, bank?: string): Property =>
  ({
    id: "p1",
    type: "flat",
    area: "x",
    value: 33000,
    paid: 10000,
    since: 0,
    loan: { bal: 23000, rate: 0.05, pay: 125, left: 359, months: 360, bank },
    tenant: null,
    vacantSince: 0,
    city,
    m2: 71,
  }) as never;

describe("[#111] mortgages", () => {
  it("part of a Kraków mortgage can be repaid, with Poland's 3% fee in the first three years", () => {
    const s = newGame(9, "noi", undefined, 1999);
    // [#115] the loan's law is the lender's: a Spanish bank's loan on a Kraków flat pays Spain's 0.25%
    s.props = [flat("krk")] as never;
    expect(myMortgages(s)[0].fee).toBe(0.0025);
    s.props = [flat("krk", lenderFor(s, "PL"))] as never;
    s.savings = 10000;
    expect(myMortgages(s)[0].fee).toBe(0.03);
    act(s, { t: "payPropLoan", id: "p1", amt: 5000, mode: "term" });
    const L = (s.props as Property[])[0].loan!;
    expect(L.bal).toBe(18000);
    expect(L.left).toBeLessThan(359);
    expect(s.savings).toBe(10000 - 5000 - 150);
  });
  it("an older loan stays at your bank; a new one abroad comes from that country's bank", () => {
    const s = newGame(9, "noi", undefined, 1999);
    s.props = [flat("krk")] as never;
    expect(myMortgages(s)[0].bank.id).toBe(myBank(s).id);
    const pl = lenderFor(s, "PL");
    expect(pl).not.toBe(myBank(s).id);
    s.props = [flat("krk", pl)] as never;
    const html = renderToStaticMarkup(createElement(OtherLenders, { s }));
    expect(html).toContain("Buy-to-let mortgage");
    expect(html).toContain("Repay early");
    expect(renderToStaticMarkup(createElement(BankProducts, { s }))).not.toContain("Buy-to-let mortgage");
  });
});

describe("[#117] switching your bank leaves mortgages where they are", () => {
  it("an older mortgage keeps the old bank after you switch", async () => {
    const { pickBank, banksNow } = await import("../engine/banks");
    const s = newGame(9, "noi", undefined, 2005);
    s.props = [flat("noi")] as never;
    const before = myBank(s).id;
    const other = banksNow(s, "ES").find((b) => b.id !== before)!;
    pickBank(s, "me", other.id);
    expect(myBank(s).id).toBe(other.id);
    expect(myMortgages(s)[0].bank.id).toBe(before);
  });
});
