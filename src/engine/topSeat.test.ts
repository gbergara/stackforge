// Stability run on 0.72.1: two or three CTOs (via a move to management, an acquisition or a merger) and
// "Marc now mentors Marc".
import { act, newGame, setMentor } from "../testPlay";
import { describe, expect, it } from "vitest";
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
