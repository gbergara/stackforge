// [#176, #164] A team with more client work than it can finish on time: earliest deadline first, an explanation that
// says what each job really gets, and estimates that count holidays and sick days.
import { staffRow } from "./people";
import { contractsTick, newGame, workloadShares, paceOf } from "../testPlay";
import { describe, expect, it } from "vitest";

const job = (id: string, dl: number, left: number) =>
  ({
    id,
    title: id,
    client: "C",
    tech: null,
    start: 0,
    dl,
    key: "k",
    ctype: "corp",
    kind: "Website",
    pay: 5000,
    dep: 0,
    paidDep: 0,
    net: 30,
    rep: 0,
    tasks: [{ id: "t", kind: "Backend", tech: null, who: [], total: left, done: 0 }],
  }) as never;

describe("[#176] an overbooked team", () => {
  it("gives the soonest deadline all it needs, and tells the others they'll be late", () => {
    const s = newGame(4, "mad"),
      t = s.teams[0];
    s.contracts.push(job("late", 60, 400), job("soon", 20, 60), job("mid", 40, 400));
    t.alloc = ["late", "soon", "mid"].map((id) => ({ target: { kind: "contract", id }, share: 0 })) as never;
    t.manual = false;
    workloadShares(s, t);
    const by = Object.fromEntries(t.alloc.map((a) => [(a.target as { id: string }).id, a]));
    expect(by.soon.share).toBeGreaterThan(by.mid.share);
    expect(by.mid.share).toBeGreaterThanOrEqual(by.late.share);
    const lateOnes = t.alloc.filter((a) => a.why?.includes("it will be late"));
    expect(lateOnes.length).toBeGreaterThan(0);
    expect(by.soon.why).not.toContain("it will be late");
    for (const a of lateOnes) expect(a.why).toMatch(/needs \d+% to keep the deadline, gets \d+%/);
  });
  it("estimates count an employee's paid leave, not the founder's", () => {
    const s = newGame(4, "mad"),
      me = s.people.find((p) => p.founder)!;
    // the same person, where the law gives more days off and where it gives fewer
    const emp = { ...me, founder: false, id: "e1", role: "backend" as const, hired: s.day - 400, mode: "remote" as const };
    s.people.push(emp);
    const at = (cc: string) => {
      Object.assign(emp, { cc, city: undefined });
      return { days: staffRow(s, "e1").vacAllow, pace: paceOf(s, emp) };
    };
    const spain = at("ES"),
      mexico = at("MX");
    expect(spain.days).toBeGreaterThan(mexico.days);
    expect(spain.pace / mexico.pace).toBeCloseTo((1 - spain.days / 252) / (1 - mexico.days / 252), 4);
  });
});

describe("[#164] a job heading for lateness", () => {
  it("warns once, while there's time to act", async () => {
    const s = newGame(4, "mad"),
      t = s.teams[0];
    s.day = 70;
    const c = { ...(job("slow", 40, 100) as object), start: 60 } as never as import("./types").Contract;
    c.tasks[0].done = 1; // 1 point in 10 days: far too slow for 99 left in 30
    s.contracts.push(c);
    t.alloc = [{ target: { kind: "contract", id: "slow" }, share: 1 }] as never;
    if (!t.members.length) t.members.push(s.people[0].id);
    contractsTick(s);
    expect(c.lateWarned).toBe(70);
    const n = s.feed.filter((f) => f.title.includes("heading for a late delivery")).length;
    expect(n).toBe(1);
    s.day = 77;
    contractsTick(s);
    expect(s.feed.filter((f) => f.title.includes("heading for a late delivery")).length).toBe(1);
  });
});
