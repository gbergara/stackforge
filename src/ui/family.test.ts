// [#30] Partner and children: your choices, at sourced chances, with their costs and leave.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { childCost, familyTick, fecundity, kidsCost, leaveDays, LOOK_P, onLeave } from "../engine/family";
import { outgoings } from "../engine/life";
import { hoursToday } from "../engine/people";
import { dateOf } from "../engine/core";
import { FamilyCard } from "./familyCard";
import type { GameState } from "../engine/types";

const firsts = (s: GameState, months: number, f: () => boolean) => {
  for (let m = 0; m < months && !f(); m++) {
    do s.day++;
    while (dateOf(s).getDate() !== 1);
    familyTick(s);
  }
};
const at = (s: GameState, k: number) => {
  while (dateOf(s).getFullYear() * 10000 + (dateOf(s).getMonth() + 1) * 100 + dateOf(s).getDate() < k) s.day++;
};

describe("[#30] family", () => {
  it("the sourced numbers", () => {
    expect(LOOK_P).toBeGreaterThan(0.006);
    expect(LOOK_P).toBeLessThan(0.009);
    expect(1 - Math.pow(1 - fecundity(26), 12)).toBeCloseTo(0.79, 1);
    expect(fecundity(41)).toBeCloseTo(0.054, 3);
    expect(childCost(2018)).toBe(587);
    expect(childCost(2024)).toBe(758);
    const s = newGame(3, "mad", undefined, 2005);
    at(s, 20180801);
    expect(leaveDays(s, false)).toBe(35);
    at(s, 20210101);
    expect(leaveDays(s, false)).toBe(112);
    expect(leaveDays(s, true)).toBe(112);
  });

  it("look → meet → move in (half the home) → try → birth → leave, all from the Life card", () => {
    const s = newGame(8, "mad", undefined, 2015);
    s.age0 = 25;
    expect(renderToStaticMarkup(createElement(FamilyCard, { s }))).toContain("Look for a partner");
    act(s, { t: "family", a: "look" });
    firsts(s, 2000, () => !!s.family?.partner);
    expect(s.family!.partner).toBeDefined();
    expect(act(s, { t: "family", a: "moveIn" })).toContain("home of your own");
    s.home = { ...s.home, id: "flat" } as never;
    const before = outgoings(s);
    act(s, { t: "family", a: "moveIn" });
    expect(outgoings(s)).toBeLessThan(before);
    act(s, { t: "family", a: "tryPartner" });
    firsts(s, 200, () => !!s.family?.due);
    expect(s.family!.due).toBeDefined();
    s.day = s.family!.due!.day;
    familyTick(s);
    expect(s.family!.kids.length).toBe(1);
    expect(kidsCost(s)).toBeGreaterThan(0);
    act(s, { t: "family", a: "takeLeave" });
    expect(onLeave(s)).toBe(true);
    expect(hoursToday(s, s.people.find((p) => p.founder)!)).toBe(0);
    const html = renderToStaticMarkup(createElement(FamilyCard, { s }));
    expect(html).toContain("On leave until");
    expect(html).toContain("born");
  });
});
