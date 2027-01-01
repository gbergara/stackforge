// [#30] Partner and children: your choices, at sourced chances, with their costs and leave.
import { act, familyTick, newGame, hoursDay } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { life } from "../engine/life";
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

describe("[#30] family", () => {
  it("the sourced numbers", () => {
    const at = (year: number, age: number) => {
      const s = newGame(8, "mad", undefined, year);
      s.age0 = age;
      s.family = { partner: { name: "Alex", since: 0 }, kids: [] };
      return life(s).family;
    };
    expect(at(2018, 26).meet).toBeGreaterThan(0.006);
    expect(at(2018, 26).meet).toBeLessThan(0.009);
    expect(1 - Math.pow(1 - at(2018, 26).conceive, 12)).toBeCloseTo(0.79, 1);
    expect(at(2018, 41).conceive).toBeCloseTo(0.054, 3);
    expect(at(2018, 26).child).toBe(587);
    expect(at(2024, 26).child).toBe(758);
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
    const before = life(s).out;
    act(s, { t: "family", a: "moveIn" });
    expect(life(s).out).toBeLessThan(before);
    act(s, { t: "family", a: "tryPartner" });
    firsts(s, 200, () => !!s.family?.due);
    expect(s.family!.due).toBeDefined();
    s.day = s.family!.due!.day;
    familyTick(s);
    expect(s.family!.kids.length).toBe(1);
    expect(life(s).family.child).toBeGreaterThan(0);
    act(s, { t: "family", a: "takeLeave" });
    expect(life(s).family.leave).toBe(true);
    hoursDay(s);
    expect(s.people.find((p) => p.founder)!.hours).toBe(0);
    const html = renderToStaticMarkup(createElement(FamilyCard, { s }));
    expect(html).toContain("On leave until");
    expect(html).toContain("born");
  });
});
