// [#213] "At this pace" shouldn't jump: each day's work counts at that day's share, and weekends aren't slow days.
import { contractsTick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { etaAt } from "./contracts";
import { workday } from "./people";
import type { Contract } from "./types";

describe("[#213] a steady estimate for client work", () => {
  it("stays put when the job's share drops and over a weekend", () => {
    const s = newGame(4, "mad"),
      t = s.teams[0];
    const c = {
      id: "a",
      title: "a",
      client: "C",
      tech: null,
      start: s.day,
      dl: 60,
      key: "k",
      ctype: "corp",
      kind: "Website",
      pay: 5000,
      dep: 0,
      paidDep: 0,
      net: 30,
      rep: 0,
      tasks: [{ id: "t", kind: "Backend", tech: null, who: [], total: 100, done: 0 }],
    };
    s.contracts.push(c as never);
    t.alloc = [{ target: { kind: "contract", id: "a" }, share: 1 }] as never;
    if (!t.members.length) t.members.push(s.people[0].id);
    const job = s.contracts[0] as Contract;
    const etas: number[] = [];
    for (let d = 0; d < 21; d++) {
      // a second job arrives on day 10 and takes 32% of the team's time
      if (d === 10) {
        s.contracts.push({
          ...c,
          id: "b",
          title: "b",
          tasks: [{ id: "t", kind: "Backend", tech: null, who: [], total: 999, done: 0 }],
        } as never);
        t.alloc = [
          { target: { kind: "contract", id: "a" }, share: 0.68 },
          { target: { kind: "contract", id: "b" }, share: 0.32 },
        ] as never;
      }
      const share = d >= 10 ? 0.68 : 1;
      if (d > 0 && workday(s)) job.tasks[0].done += 3 * share; // the same person, 3 points a working day at full time
      contractsTick(s);
      if (d >= 5) etas.push(etaAt(s, job, share)!);
      s.day++;
    }
    // what's really left, at 3 × 0.68 a working day, 5 working days a week
    const left = 100 - job.tasks[0].done,
      truth = Math.ceil((left / (3 * 0.68)) * (7 / 5));
    const last = etas[etas.length - 1];
    expect(Math.abs(last - truth)).toBeLessThanOrEqual(1);
    // from one day to the next it moves by little more than the day that passed
    // (except on day 10, when it really does lose a third of its time)
    for (let i = 1; i < etas.length; i++) if (i !== 5) expect(Math.abs(etas[i] - etas[i - 1])).toBeLessThanOrEqual(3);
  });
});
