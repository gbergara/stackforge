// [#80] Ukraine from 2022: the exit ban, call-ups and Diia City, from the engine to the Employment card.
import { act, corporateTax, makePerson, newGame, registerNow, warMonth, warRussia } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { contractOf } from "../engine/employment";
import { books } from "../engine/ledger";
import type { GameState } from "../engine/types";
import { DiiaCard } from "./diiaCard";

const to = (s: GameState, k: number) => {
  for (;;) {
    const d = new Date(s.start);
    d.setDate(d.getDate() + s.day);
    if (d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() >= k) return;
    s.day++;
  }
};
function game() {
  const s = newGame(9, undefined, undefined, 2020);
  s.company = { name: "Kyivco", form: "llc", founded: 0, cc: "UA" } as never;
  s.entities = [{ cc: "UA", kind: "hq", opened: 0, ready: 0 }] as never;
  for (let i = 0; i < 400; i++) {
    const p = makePerson(
      s,
      { name: i % 4 === 0 ? `Olena ${i}` : `Taras ${i}`, cc: "UA", sk: [50, 40, 40, 40], techs: ["PHP"], trait: "Calm" },
      "backend" as never,
      3000,
    );
    p.sex = i % 4 === 0 ? "f" : "m";
    p.eng = "employee";
    p.mode = "remote";
    s.people.push(p);
  }
  return s;
}

describe("[#80] Ukraine at war", () => {
  it("call-ups happen at about the sourced rate; the called-up are unpaid and can't be let go", () => {
    const s = game();
    to(s, 20220301);
    const before = books(s).payroll;
    for (let m = 0; m < 60; m++) {
      s.day += 30;
      warMonth(s);
    }
    const n = s.people.filter((p) => p.service != null).length,
      // war.rs: 150/307 of IT staff are liable, 76% are men, and about 1.9% of the liable were called up a year
      expect5y = 300 * 0.64 * (1 - Math.pow(1 - 0.0194, 5));
    expect(s.people.some((p) => p.sex === "f" && p.service != null)).toBe(false);
    expect(n).toBeGreaterThan(expect5y * 0.4);
    expect(n).toBeLessThan(expect5y * 1.8);
    expect(books(s).payroll).toBeLessThan(before);
    const p = s.people.find((x) => x.service != null)!;
    expect(act(s, { t: "letGo", id: p.id } as never)).toContain("can't be dismissed");
    expect(s.people.includes(p)).toBe(true);
  });

  it("Diia City cuts the employer contribution to 22% of the minimum wage, and the card shows it", () => {
    const s = game();
    to(s, 20220301);
    const p = s.people.find((x) => !x.founder)!,
      normal = contractOf(s, p).rate;
    expect(renderToStaticMarkup(createElement(DiiaCard, { s }))).toContain("Join Diia City");
    act(s, { t: "joinDiia" });
    expect(s.diia).toBe(s.day);
    expect(contractOf(s, p).rate).toBeLessThan(normal / 5);
    expect(renderToStaticMarkup(createElement(DiiaCard, { s }))).toContain("Resident since");
  });

  it("Russia: two emigration waves and the call-up in 2022; accreditation defers staff and cuts taxes", () => {
    const s = game();
    s.company!.cc = "RU";
    s.entities = [{ cc: "RU", kind: "hq", opened: 0, ready: 0 }] as never;
    for (const p of s.people) if (!p.founder) p.cc = "RU";
    const n0 = s.people.length;
    to(s, 20220101);
    for (let d = 0; d < 365; d++) {
      warRussia(s);
      s.day++;
    }
    const quit = n0 - s.people.length,
      called = s.people.filter((p) => p.service != null).length;
    expect(quit).toBeGreaterThan(1);
    expect(quit).toBeLessThan(25);
    expect(called).toBeGreaterThan(0);
    expect(called).toBeLessThan(10);
    const p = s.people.find((x) => !x.founder && x.service == null)!;
    expect(act(s, { t: "accreditIT" })).toBe("IT accreditation granted.");
    expect(contractOf(s, p).rate).toBeCloseTo(0.076);
    expect(renderToStaticMarkup(createElement(DiiaCard, { s }))).toContain("Accredited since");
  });

  it("[#410] an accredited company in Russia is charged the profit tax it was promised", () => {
    const charged = (year: number, accredited: boolean) => {
      const s = newGame(9, "x550280", undefined, year);
      registerNow(s, "Khimki Soft", "llc");
      if (accredited) s.itAcc = 0;
      const empty = { rev: {}, exp: {}, capex: 0, fin: 0, days: 30 };
      s.monthly = [{ label: `Dec ${year}`, rev: 100_000, cost: 0, books: empty }];
      const shown = books(s).tax.tax,
        cash = s.cash;
      corporateTax(s, year);
      expect(cash - s.cash).toBe(shown); // what Finance said
      return shown;
    };
    expect(charged(2023, false)).toBe(20_000);
    expect(charged(2023, true)).toBe(0);
    expect(charged(2025, true)).toBe(5_000);
  });
});
