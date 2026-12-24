// [#80] Ukraine from 2022: the exit ban, call-ups and Diia City, from the engine to the Employment card.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { employerSS, payroll } from "../engine/ledger";
import { exitBan, isMan, liable, MOBILISE_YEAR, warMonth, warRussia } from "../engine/war";
import { citEstimate, hqCountry } from "../engine/ledger";
import type { GameState } from "../engine/types";
import { makePerson } from "../engine/hiring";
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
  it("shares follow the sources and the exit ban starts on 24 Feb 2022", () => {
    const s = game();
    const staff = s.people.filter((p) => !p.founder),
      men = staff.filter(isMan).length / 400,
      li = staff.filter(liable).length / 400;
    expect(men).toBe(0.75); // the recorded sex (#126): every fourth is a woman here
    expect(li / men).toBeGreaterThan(0.55);
    expect(li / men).toBeLessThan(0.74);
    expect(s.people.filter((p) => p.sex === "f").every((p) => !isMan(p) && !liable(p))).toBe(true);
    const m = s.people.find(isMan)!;
    expect(exitBan(s, m, "UA", "PL")).toBe("");
    to(s, 20220224);
    expect(exitBan(s, m, "UA", "PL")).toContain("martial law");
    expect(exitBan(s, s.people.find((p) => !isMan(p))!, "UA", "PL")).toBe("");
  });

  it("call-ups happen at about the sourced rate; the called-up are unpaid and can't be let go", () => {
    const s = game();
    to(s, 20220301);
    const before = payroll(s);
    for (let m = 0; m < 60; m++) {
      s.day += 30;
      warMonth(s, () => true);
    }
    const n = s.people.filter((p) => p.service != null).length,
      expect5y = s.people.filter(liable).length * (1 - Math.pow(1 - MOBILISE_YEAR, 5));
    expect(n).toBeGreaterThan(expect5y * 0.4);
    expect(n).toBeLessThan(expect5y * 1.8);
    expect(payroll(s)).toBeLessThan(before);
    const p = s.people.find((x) => x.service != null)!;
    expect(act(s, { t: "letGo", id: p.id } as never)).toContain("can't be dismissed");
    expect(s.people.includes(p)).toBe(true);
  });

  it("Diia City cuts the employer contribution to 22% of the minimum wage, and the card shows it", () => {
    const s = game();
    to(s, 20220301);
    const p = s.people.find((x) => !x.founder)!,
      normal = employerSS(s, p);
    expect(renderToStaticMarkup(createElement(DiiaCard, { s }))).toContain("Join Diia City");
    act(s, { t: "joinDiia" });
    expect(s.diia).toBe(s.day);
    expect(employerSS(s, p)).toBeLessThan(normal / 5);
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
      warRussia(s, (p) => p.cc === "RU");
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
    expect(employerSS(s, p)).toBeCloseTo(0.076);
    expect(renderToStaticMarkup(createElement(DiiaCard, { s }))).toContain("Accredited since");
    if (hqCountry(s) === "RU") expect(citEstimate(s).rate).toBe(0);
  });
});
