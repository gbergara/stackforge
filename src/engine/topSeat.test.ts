// Stability run on 0.72.1: two or three CTOs (via a move to management, an acquisition or a merger) and
// "Marc now mentors Marc".
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { upgrade } from "./state";
import { mgrTitle, oneTopSeat, setMentor } from "./people";
import type { Person } from "./types";

const company = () => {
  const s = newGame(1, "mad");
  s.age0 = 30;
  act(s, { t: "register", name: "Testco", form: "sole" });
  return s;
};
const exec = (s: ReturnType<typeof company>, id: string, since: number) =>
  ({
    ...s.people[0],
    id,
    founder: false,
    role: "backend",
    track: "mgr",
    level: 7,
    levelSince: since,
    name: `Person ${id}`,
    career: [],
  }) as unknown as Person;

describe("one holder per top title", () => {
  it("keeps the one longest in the post; the others become Director on the same pay", () => {
    const s = company();
    const a = exec(s, "pA", 100),
      b = exec(s, "pB", 50),
      c = exec(s, "pC", 300);
    const pay = (a.salary = 9000);
    s.people.push(a, b, c);
    oneTopSeat(s);
    expect([a.level, b.level, c.level]).toEqual([6, 7, 6]);
    expect(a.salary).toBe(pay);
    expect(s.feed.some((f) => f.title === `One ${mgrTitle("backend", 7)}: Person pB`)).toBe(true);
  });
  it("an older save with two CTOs loads with one, and a day later still has one", () => {
    const s = company();
    s.people.push(exec(s, "pA", 100), exec(s, "pB", 50));
    const u = upgrade(JSON.parse(JSON.stringify(s)));
    const top = () => u.people.filter((p) => p.track === "mgr" && p.level >= 7).length;
    expect(top()).toBe(1);
    tick(u);
    expect(top()).toBe(1);
  });
  it("a mentor and mentee with the same first name are told apart", () => {
    const s = company();
    const m = { ...exec(s, "pM", 0), track: "ic", level: 4, name: "Marc Vidal", sk: [99, 99, 99, 99] } as Person,
      p = { ...exec(s, "pP", 0), track: "ic", level: 1, name: "Marc Soler", sk: [10, 10, 10, 10] } as Person;
    s.people.push(m, p);
    expect(setMentor(s, "pP", "pM")).toBe(
      "Marc Vidal now mentors Marc Soler. Marc Soler learns 60% faster; mentoring takes 10% of Marc Vidal's time.",
    );
  });
});
