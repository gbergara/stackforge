// [#389] Changing jobs can't raise your pay without end: an employer pays up to the top of its range for the level.
import { act, careerTick, newGame, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import type { GameState } from "./index";
import { myJob } from "./career";

const working = (seed: number, salary: number) => {
  const s = newGame(seed);
  s.people[0].sk = [70, 20, 20, 20];
  s.employment = { client: "Testco", salary, since: 0, sideShare: 0.2, raiseAt: 9999, lvl: 2, track: 0 } as GameState["employment"];
  return s;
};
/** every opening of ten years, with the pay it has to beat unchanged */
const openings = (s: GameState) => {
  const out: GameState["jobBoard"] = [];
  for (let d = 3; d < 3650; d += 7) {
    s.day = d;
    s.jobBoard = [];
    careerTick(s);
    out.push(...s.jobBoard);
  }
  return out;
};

describe("[#389] pay ranges when you change jobs", () => {
  it("offers beat your pay while it's under the range", () => {
    const list = openings(working(5, 1500));
    expect(list.length).toBeGreaterThan(50);
    for (const o of list) expect(o.salary).toBeGreaterThan(1500);
  });
  it("nobody chases someone paid far over the market", () => {
    expect(openings(working(5, 200_000))).toEqual([]);
  });
  it("asking for more stops at the top of the range", () => {
    const s = working(7, 1000);
    for (let i = 0; i < 200; i++) {
      s.jobOffer ??= { id: "j", client: "Otherco", ctype: "shop", salary: 2000, expires: 9999, sideShare: 0.2, lvl: 2, track: 0 };
      const before = s.jobOffer.salary,
        top = myJob(s).job!.top; // the same level and city as the offer
      act(s, { t: "counterJob" });
      if (s.jobOffer) expect(s.jobOffer.salary).toBeLessThanOrEqual(Math.max(before, top));
    }
  });
  it("five years of taking every better offer ends near the going rate, not at €248,850 a month", () => {
    for (const seed of [101, 202, 303]) {
      const s = newGame(seed);
      for (let d = 0; d < 365 * 5; d++) {
        for (const o of s.jobBoard.slice()) act(s, { t: "applyJob", id: o.id });
        if (s.jobOffer) act(s, { t: "acceptJob" });
        tick(s);
      }
      const e = s.employment!;
      expect(e.salary).toBeGreaterThan(500);
      expect(e.salary).toBeLessThan(myJob(s).job!.top * 1.5);
    }
  });
});
