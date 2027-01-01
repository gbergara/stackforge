// [#98] The personal account is a bank statement: every euro in or out has a line, the running balance adds up,
// and product income and hosting show before you have a company. Mortgages show among your bank products.
import { act, createProduct, newGame, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { accountNumber } from "../engine/bankAccount";
import { banking } from "../engine/banks";
import { BankHead, BankProducts, PendingNote, Statement } from "./bankAccount";

const setup = (y: number) => {
  const s = newGame(5, "mad", undefined, y);
  s.jobOffer = { id: "j", client: "Mutua", ctype: "insurer", salary: 1300, expires: s.day + 10, sideShare: 0.5, lvl: 1 } as never;
  act(s, { t: "acceptJob" });
  const p = createProduct(s, {
    name: "donostin.eus",
    cat: "website",
    model: "ads",
    features: ["Articles"],
    stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host: "closet" },
  });
  p.stage = "live";
  p.users = 300;
  return s;
};
describe("[#98] the bank statement", () => {
  it("the balance only moves with a booked line, and what's pending isn't in it (#405)", () => {
    const s = setup(1997);
    for (let i = 0; i < 400; i++) {
      const before = s.savings,
        last = s.ptx[s.ptx.length - 1],
        n = s.ptx.indexOf(last) + 1;
      tick(s);
      const lines = s.ptx.slice(n).reduce((a, e) => a + e.amt, 0);
      expect(s.savings - before, `day ${s.day}`).toBeCloseTo(lines, 6);
    }
    expect(s.stmtAcc?.living).toBeLessThan(0);
    expect(renderToStaticMarkup(createElement(PendingNote, { s }))).toContain("Pending this month: −€");
    const notes = s.ptx.map((e) => e.note);
    expect(notes).toContain("ads|donostin.eus");
    expect(notes).toContain("host|donostin.eus");
    expect(notes).toContain("living");
  });
  it("shows the lines, the bank and an account number; IBANs from 2003 are valid", () => {
    const s = setup(2004);
    for (let i = 0; i < 70; i++) tick(s);
    const html = renderToStaticMarkup(createElement(Statement, { s }));
    expect(html).toContain("donostin.eus: hosting");
    expect(html).toContain("donostin.eus: ad revenue");
    expect(html).toContain("Card payments: food, phone, going out");
    const no = accountNumber(s, "ES", banking(s).mine);
    expect(no.label).toBe("IBAN");
    // ISO 13616: the country and check digits go last, letters are 10 to 35, and the rest by 97 is 1
    const iban = no.value.replace(/ /g, ""),
      digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
    expect(BigInt(digits) % 97n).toBe(1n);
    expect(renderToStaticMarkup(createElement(BankHead, { s }))).toContain(banking(s).mine.n);
  });
  it("lists the mortgage among your bank products", () => {
    const s = setup(2004);
    s.home.own = true;
    s.home.loan = { bal: 150000, rate: 0.035, pay: 700, left: 300, months: 360 } as never;
    const html = renderToStaticMarkup(createElement(BankProducts, { s }));
    expect(html).toContain("Current account");
    expect(html).toContain("Mortgage");
    expect(html).toContain("150,000");
  });
  it("shows the newest month open and six months at a time", () => {
    const s = setup(2004);
    for (let i = 0; i < 300; i++) tick(s);
    const html = renderToStaticMarkup(createElement(Statement, { s }));
    expect((html.match(/<details/g) ?? []).length).toBe(6);
    expect((html.match(/<details[^>]* open/g) ?? []).length).toBe(1);
    expect(html).toContain("Show older months");
  });
});

describe("[#113] a let home's month on the statement", () => {
  it("rent in, then each charge on its own line", async () => {
    const { tick } = await import("../testPlay");
    const { lineText } = await import("./bankAccount");
    const s = newGame(9, "noi", undefined, 1998);
    s.props = [
      {
        id: "p1",
        type: "flat",
        area: "Krowodrza",
        value: 33000,
        paid: 10000,
        since: 0,
        loan: { bal: 23000, rate: 0.05, pay: 125, left: 359, months: 360 },
        tenant: { rent: 260, until: 99999, arrears: 0, since: 0 },
        vacantSince: 0,
        city: "krk",
        m2: 71,
        use: "let",
      },
    ] as never;
    for (let i = 0; i < 40; i++) tick(s);
    const lines = s.ptx.filter((e) => e.k).map((e) => lineText(s, e));
    expect(lines.some((x) => x.startsWith("Rent from your tenant"))).toBe(true);
    expect(lines.some((x) => x.startsWith("Direct debit: mortgage"))).toBe(true);
    expect(s.ptx.find((e) => e.k === "rent")!.amt).toBe(260);
  });
});
