// [#320] Batching turnover maths: one retention multiplier and each person's quit risk are the same numbers.
import { describe, expect, it } from "vitest";
import { newGame, type Person } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { hrRetention, peopleCare } from "./hr";
import { quitHazard } from "./people";

describe("[#320] batched quit risk", () => {
  it("accepts a precomputed retention multiplier and peopleCare sums the same risks", () => {
    const s = newGame(320, "mad", "PerfCo", 2012);
    s.savings += 2000;
    registerNow(s, "PerfCo", "llc");
    for (let i = 0; i < 8; i++) {
      const p = makePerson(
        s,
        { name: `P ${i}`, cc: "ES", sk: [50, 40, 40, 40], techs: ["PHP"], trait: "Calm" },
        (i % 2 ? "backend" : "recruiter") as Person["role"],
        3000,
      );
      p.hired = s.day - 100;
      s.people.push(p);
    }
    const retention = hrRetention(s);
    for (const p of s.people) expect(quitHazard(s, p, retention)).toBeCloseTo(quitHazard(s, p), 12);
    const direct = s.people.filter((p) => !p.founder).reduce((a, p) => a + 1 - Math.pow(1 - quitHazard(s, p), 12), 0);
    expect(peopleCare(s).leavers).toBeCloseTo(direct, 10);
  });
});
