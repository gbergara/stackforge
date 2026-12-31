// [#320] Batching turnover maths: one retention multiplier and each person's quit risk are the same numbers.
import { makePerson, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import type { Person } from "./index";
import { peopleCare } from "./hr";
import { staff } from "./people";

describe("[#320] batched quit risk", () => {
  it("peopleCare sums everyone's own risk", () => {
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
    const direct = staff(s).reduce((a, x) => a + x.risk, 0);
    expect(peopleCare(s).leavers).toBeCloseTo(direct, 10);
  });
});
