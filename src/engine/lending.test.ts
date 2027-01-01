import { act, feed, internTick, loanPayments, makePerson, newGame, registerNow, tick, windUp } from "../testPlay";
import { describe, expect, it } from "vitest";
import { BANK_COLOR, BANKS, bankById } from "./data/banks";
import { banking } from "./banks";
import { lendersNow, lending, loanQuote } from "./finance";
import { internDays, internLaw, internMaxDays, internMonths } from "./data/internLaw";
import type { Action, GameState } from "./index";
import type { Loan } from "./types";
import { feedMsg } from "../i18n/messages";

const owe = (s: GameState, lid: string, bal: number, guar?: string): Loan => {
  const l: Loan = {
    id: `x${s.loans.length}`,
    lid,
    lender: "",
    kind: "",
    P: bal,
    bal,
    apr: 8,
    term: 24,
    left: 24,
    grace: 0,
    pmt: 0,
    start: 0,
    missed: 0,
    guar,
  };
  s.loans.push(l);
  return l;
};
const at = (y: number) => {
  const s = newGame(5, "mad");
  s.start = `${y}-01-08T12:00:00`;
  return s;
};
const myBank = (s: GameState) => banking(s).mine;
const knownBy = (s: GameState, id: string) => banking(s).personal.find((b) => b.id === id)!.known;
const owed = (s: GameState, id: string) => lending(s).loans.find((l) => l.id === id)!;

describe("[#364] loans you answer for", () => {
  it("a freelancer's loan is paid from their own account", () => {
    const s = newGame(5, "mad");
    s.savings = 50000;
    owe(s, "pers", 10000);
    for (let i = 0; i < 100; i++) tick(s);
    expect(s.loans[0].bal).toBeLessThan(9000);
    expect(s.loans[0].missed).toBe(0);
    expect(s.creditBan).toBeLessThanOrEqual(s.day);
    expect(s.ptx.some((x) => x.note === "Loan payments" && x.amt < 0)).toBe(true);
  });
  it("guaranteed loans outlive a limited company, the others don't", () => {
    const s = newGame(5, "mad");
    registerNow(s, "Testco", "llc");
    owe(s, "med", 200000); // from an old save: no guarantee recorded
    owe(s, "caixabank/biz", 50000, "Personal guarantee from you");
    owe(s, "gov", 90000, "None (subordinated to banks)");
    windUp(s);
    expect(s.loans.map((l) => l.bal)).toEqual([200000, 50000]);
    expect(s.feed.some((f) => /You still owe/.test(JSON.stringify(f)))).toBe(true);
  });
  it("a sole trader keeps every loan", () => {
    const s = newGame(5, "mad");
    registerNow(s, "Testco", "sole");
    owe(s, "gov", 90000, "None (subordinated to banks)");
    expect(owed(s, s.loans[0].id).yours).toBe(true);
    windUp(s);
    expect(s.loans).toHaveLength(1);
  });
});

describe("[#366] banks lend", () => {
  it("every bank's id, successor and dates make sense", () => {
    expect(new Set(BANKS.map((b) => b.id)).size).toBe(BANKS.length);
    expect(BANKS.length).toBeGreaterThan(200);
    for (const b of BANKS) {
      expect(BANK_COLOR[b.id] === undefined || /^#/.test(BANK_COLOR[b.id])).toBe(true);
      if (b.to == null) continue;
      const next = bankById(b.next);
      expect(next, b.id).toBeDefined();
      expect(next!.cc, b.id).toBe(b.cc);
      expect(next!.from, b.id).toBeLessThanOrEqual(b.to);
      let last = b;
      for (let i = 0; i < 9 && last.next; i++) last = bankById(last.next)!;
      expect(last.to, b.id).toBeUndefined();
    }
  });
  it("the lenders are the banks of the year and country", () => {
    const names = (s: GameState) => lendersNow(s).map((L) => L.n);
    expect(names(at(1996))).toEqual(expect.arrayContaining(["la Caixa", "Banesto", "BBK", "Bankinter"]));
    expect(names(at(1996))).not.toContain("CaixaBank");
    expect(names(at(2020))).toEqual(expect.arrayContaining(["CaixaBank", "Kutxabank", "ENISA"]));
    expect(names(at(2020))).not.toContain("Banesto");
  });
  it("your bank knows you after six months, and moving starts again", () => {
    const s = at(1996),
      home = myBank(s).id;
    expect(knownBy(s, home)).toBe(false);
    s.day = 200;
    expect(knownBy(s, home)).toBe(true);
    const need = (id: string) =>
      lendersNow(s)
        .find((L) => L.id === `${id}/biz`)!
        .offer.needs.map((r) => r.label.key);
    expect(need(home)).not.toEqual(need("cajamadrid")); // two savings banks: only one knows you
    act(s, { t: "pickBank", who: "me", id: "cajamadrid" });
    expect(knownBy(s, "cajamadrid")).toBe(false);
    s.day += 180;
    expect(knownBy(s, "cajamadrid")).toBe(true);
    act(s, { t: "pickBank", who: "me", id: "cajamadrid" }); // choosing the same bank again changes nothing
    expect(knownBy(s, "cajamadrid")).toBe(true);
  });
  it("ten banks don't mean ten times the credit", () => {
    const s = at(1996),
      card = (id: string) => loanQuote(s, `${id}/card`, 500, 12).cap;
    expect(card("bankinter")).toBe(5000);
    owe(s, "bbv/card", 3000);
    expect(card("bankinter")).toBe(2000);
    s.loanApps.push({ id: "a", lid: "popular/card", amt: 2000, term: 12, day: 0, decide: 9, p: 1, apr: 9 });
    expect(card("bankinter")).toBe(0);
  });
  it("a loan follows its bank through a merger", () => {
    const s = at(2020),
      l = owe(s, "cajamadrid/biz", 1000);
    expect(owed(s, l.id).lender).toBe("Bankia");
    s.start = "2023-01-08T12:00:00";
    expect(owed(s, l.id).lender).toBe("CaixaBank");
    loanPayments(s);
    expect(l.lender).toBe("CaixaBank");
  });
  it("applies, gets an answer and records who answers for it", () => {
    const s = at(1996);
    s.savings = 20000;
    s.age0 = 30;
    const lid = `${myBank(s).id}/card`;
    for (let i = 0; i < 20 && !s.loans.length; i++) {
      act(s, { t: "applyLoan", lid, amt: 1000, term: 12 });
      tick(s);
      tick(s);
    }
    expect(s.loans[0]?.guar).toBe("You are personally liable");
  });
  it("the renamed local high-street bank can be chosen", () => {
    const s = newGame(5, "lad");
    expect(myBank(s).id).toBe("local");
    act(s, { t: "pickBank", who: "me", id: "localsav" });
    expect(myBank(s).id).toBe("localsav");
    act(s, { t: "pickBank", who: "me", id: "local" }); // it shows a local name, so it's a copy of the list's entry
    expect(myBank(s).id).toBe("local");
  });
});

describe("[#364/#160] internships end", () => {
  const intern = () => {
    const s = newGame(5, "mad");
    registerNow(s, "Testco", "llc");
    s.cash = 200000;
    const p = makePerson(s, { name: "Ada Test", cc: "ES", sk: [20, 10, 10, 10], techs: [], trait: "Calm" }, "backend", 900);
    p.internUntil = s.day + 1;
    s.people.push(p);
    return { s, p };
  };
  it("asks once, then says goodbye after two weeks without an answer", () => {
    const { s, p } = intern();
    for (let i = 0; i < 10; i++) tick(s);
    const asks = () => s.feed.filter((f) => f.choices?.some((c) => c.action.t === "keepIntern")).length;
    expect(asks()).toBe(1);
    expect(s.people).toContain(p);
    for (let i = 0; i < 8; i++) tick(s);
    expect(asks()).toBe(1);
    expect(s.people).not.toContain(p);
  });
  it("an intern forgotten in an old save is asked about again before leaving", () => {
    const { s, p } = intern();
    s.day = 900;
    p.internUntil = 300;
    internTick(s);
    expect(p.internAsk).toBe(900);
    expect(s.people).toContain(p);
    act(s, { t: "keepIntern", id: p.id, salary: 1000 });
    s.day = 950;
    internTick(s);
    expect(s.people).toContain(p);
  });
  it("uses four months and respects each country's legal cap", () => {
    expect(internMonths("ES")).toBe(4);
    expect(internDays("ES")).toBe(120);
    expect(internMaxDays("ES")).toBe(182);
    expect(internMaxDays("FR")).toBe(182);
    expect(internLaw("ES")).toMatch(/592\/2014/);
    expect(internLaw("FR")).toMatch(/L124-5/);
    expect(internDays("ZZ")).toBe(120);
    expect(internMaxDays("ZZ")).toBeUndefined();
  });
  it("an intern can turn down the permanent offer when the internship went badly", () => {
    const { s, p } = intern();
    p.morale = 40;
    s.day = p.internUntil!;
    internTick(s);
    expect(p.internAsk).toBe(s.day);
    act(s, { t: "keepIntern", id: p.id, salary: 1000 });
    expect(s.people).not.toContain(p);
    expect(s.feed.some((f) => /turned down your offer/.test(f.title))).toBe(true);
    expect(s.feed.some((f) => /moved on/.test(f.text))).toBe(true);
  });
});

// [#385] the statement showed your whole balance coming in and going out around the payment
it("shows one movement for a decision paid before registering", () => {
  const s = newGame(5, "mad", "Ana");
  s.savings = 5000;
  const claim: Action = { t: "ipClaim", name: "Ada", amt: 400, fight: false };
  const f = feed(s, "decision", feedMsg("They said no."), feedMsg("They said no."), [{ label: feedMsg("Not now"), action: claim }]);
  const n = s.ptx.length;
  act(s, { t: "resolve", feed: f.id, choice: 0 });
  expect(s.savings).toBe(4600);
  expect(s.ptx.slice(n).map((x) => x.amt)).toEqual([-400]);
});
