// [#415] The all-hands on stage: the staff's real questions, the promises you make, and what both do to morale.
import { act, makePerson, newGame, registerNow, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { meetingChoices, question } from "../ui/MeetingLive";
import { deserialize, serialize } from "./index";
import { meetingPlan, promises } from "./meeting";
import { personCard } from "./people";
import type { GameState, Person, StaffHand } from "./types";

function setup(seed = 1, n = 6) {
  const s = newGame(seed, "bcn", undefined, 1999);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900_000;
  act(s, { t: "bank" });
  s.day += 100;
  const staff: Person[] = [];
  for (let i = 0; i < n; i++) {
    const x = makePerson(s, { name: `Ana${i} Ruiz`, cc: "ES", sk: [60, 50, 40, 40], techs: ["PHP"], trait: "Calm" }, "backend", 2500);
    x.hired = s.day - 90;
    x.morale = 65;
    s.people.push(x);
    s.teams[0].members.push(x.id);
    staff.push(x);
  }
  return { s, staff };
}
const begin = (s: GameState, over: object = {}) => act(s, { t: "meeting", asks: "open", medals: "top", food: 1, ...over });
const step = (s: GameState, ...all: string[]) => all.map((k) => act(s, { t: "meetingStep", k }));
const part = (s: GameState, p: Person, k: string) => personCard(s, p.id).morale.parts.find((m) => m.k === k)?.v ?? 0;
const kinds = (s: GameState) => s.meeting!.hands.map((h) => h.k);
/** answers what's asked, all the same way, and closes */
const play = (s: GameState, story: string, answer: string, close = "work") => {
  step(s, story);
  while (s.meeting!.at === "pick") step(s, "0", answer);
  step(s, close);
};

describe("[#415] the all-hands on stage", () => {
  it("asks what really weighs on the staff: pay, tiredness, a promotion that doesn't come, job cuts", () => {
    const { s, staff } = setup();
    staff[0].salary = 900;
    staff[1].fatigue = 90;
    staff[2].readySince = s.day - 200;
    begin(s);
    const asks = (k: StaffHand["k"]) => s.meeting!.hands.find((h) => h.k === k)?.id;
    expect(asks("pay")).toBe(staff[0].id);
    expect(asks("tired")).toBe(staff[1].id);
    expect(asks("step")).toBe(staff[2].id);
    const b = setup();
    b.s.layoffs = [{ d: b.s.day - 20, n: 3, of: 9 }];
    expect(meetingPlan(b.s).news).toEqual({ k: "cuts", v: 3 });
    begin(b.s);
    expect(kinds(b.s)[0]).toBe("cuts");
  });
  it("is paid once, counts as the quarter's all-hands, and its result is everybody's morale", () => {
    const { s, staff } = setup(),
      cash = s.cash,
      plan = meetingPlan(s);
    expect(begin(s)).toBe("");
    expect(s.cash).toBeCloseTo(cash - plan.food[1].cost, 2);
    begin(s);
    expect(s.cash).toBeCloseTo(cash - plan.food[1].cost, 2);
    expect(part(s, staff[0], "Events")).toBe(0);
    play(s, "straight", "honest");
    const m = s.meeting!;
    expect(m.at).toBe("done");
    expect(m.score).toBe(Math.round((m.peak + m.mood) / 2));
    expect(m.lift).toBe(Math.max(-4, Math.min(3, Math.round((m.score! - 50) / 10))));
    expect(part(s, staff[0], "Events")).toBeCloseTo(m.lift!, 5);
    expect(s.feed.some((f) => f.title.includes("all-hands"))).toBe(true);
    expect(act(s, { t: "holdEvent", k: "allhands" })).toMatch(/already/);
    expect(begin(s)).toMatch(/already/);
  });
  it("going around every question ends worse than honest answers, and promises win the room", () => {
    const run = (answer: string) => {
      const { s } = setup(3);
      begin(s, { food: 0, medals: "none" });
      play(s, "straight", answer);
      return s.meeting!.score!;
    };
    expect(run("dodge")).toBeLessThan(run("honest") - 8);
    expect(run("honest")).toBeLessThan(run("promise"));
  });
  it("a raise promised and given is a kept promise; one forgotten costs everybody's morale and comes back at the next one", () => {
    for (const give of [true, false]) {
      const { s, staff } = setup(5);
      staff[0].salary = 1500;
      begin(s);
      step(s, "straight", String(kinds(s).indexOf("pay")), "promise", "skip");
      const [v] = promises(s);
      expect(v.kept).toBeNull();
      expect(s.vows![0]).toMatchObject({ k: "pay", who: staff[0].id, v: 1500 });
      if (give) staff[0].salary = 2400;
      const due = give ? s.day + 3 : s.vows![0].due;
      for (let i = 0; i < 100 && s.day <= due + 1; i++) {
        tick(s);
        for (const p of staff) p.notice = undefined;
        s.cash = 900_000;
      }
      expect(s.vows![0].kept).toBe(give);
      const other = s.people.find((p) => !p.founder && p.id !== staff[0].id)!;
      const word = part(s, other, "Promises");
      if (give) expect(word).toBeGreaterThan(0);
      else {
        expect(word).toBeLessThan(-2.5);
        s.meeting = undefined;
        s.events = [];
        begin(s);
        expect(kinds(s)[0]).toBe("broken");
        expect(s.meeting!.hands[0].vow).toBe(s.vows![0].id);
        step(s, "straight", "0", "honest", "skip");
        expect(s.vows![0].said).toBe(true);
      }
    }
  });
  it("job cuts break the promise that nobody else would lose their job", () => {
    const { s } = setup(7);
    s.layoffs = [{ d: s.day - 20, n: 3, of: 9 }];
    begin(s);
    step(s, "straight", "0", "promise", "skip");
    expect(s.vows![0].k).toBe("cuts");
    tick(s);
    expect(s.vows![0].kept).toBeUndefined();
    s.layoffs.push({ d: s.day, n: 1, of: 6 });
    tick(s);
    expect(s.vows![0].kept).toBe(false);
  });
  it("goes on where it was after loading, with the same questions, and ends by itself if it's left halfway", () => {
    const { s } = setup(9);
    begin(s);
    step(s, "straight", "0");
    const back = deserialize(serialize(s));
    expect(back.meeting).toEqual(s.meeting);
    tick(back);
    expect(back.meeting!.at).toBe("done");
    expect(back.vows ?? []).toHaveLength(0);
    step(s, "honest");
    expect(s.meeting!.hands.filter((h) => h.said === "honest")).toHaveLength(1);
  });
  it("skipped, it's worth about what holding it quickly is, and never more", () => {
    const { s } = setup(11);
    begin(s);
    step(s, "skip");
    expect(s.meeting!.lift!).toBeLessThanOrEqual(2);
    expect(s.meeting!.lift!).toBeGreaterThanOrEqual(-1);
    const q = setup(11);
    expect(act(q.s, { t: "holdEvent", k: "allhands" })).toBe("");
    expect(part(q.s, q.staff[0], "Events")).toBeCloseTo(2, 5);
  });
  it("shows only choices the rules know, and has words for every question", () => {
    const { s } = setup(13);
    s.layoffs = [{ d: s.day - 20, n: 3, of: 9 }];
    begin(s);
    const dinner = { cost: 10, off: false };
    for (let i = 0; s.meeting!.at !== "done" && i < 9; i++) {
      const before = s.meeting!.marks.length,
        at = s.meeting!.at,
        all = meetingChoices(s.meeting!, dinner);
      expect(all.length).toBeGreaterThan(0);
      step(s, all[0].k);
      if (at !== "pick") expect(s.meeting!.marks.length).toBeGreaterThan(before);
    }
    expect(s.meeting!.at).toBe("done");
    for (const k of ["broken", "cuts", "quits", "loss", "pay", "tired", "step", "plan", "next"] as const)
      expect(question({ k, v: 2 }, "“x”").q.length).toBeGreaterThan(10);
  });
});
