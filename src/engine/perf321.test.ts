// [#321] Engine caches must stay exact across same-day changes, roster edits and save reloads.
import { MENTOR_TIME } from "./people";
import {
  act,
  alerts,
  asScreens,
  createProduct,
  feed,
  makePerson,
  newGame,
  promote,
  registerNow,
  setMentor,
  hoursDay,
  allocateDay,
} from "../testPlay";
import { describe, expect, it } from "vitest";
import { deserialize, serialize, type GameState, type Person, type Sk } from "./index";
import { peopleIn, person, peopleById } from "./core";
import { leaderPlace } from "./placement";
import { seatLift } from "./seatStatus";
import { personCard } from "./people";

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
const SK: Sk = [60, 60, 60, 60];

function company(seed = 321) {
  const s = newGame(seed, "mad", "CacheCo", 2012);
  s.savings += 2000;
  registerNow(s, "CacheCo", "llc");
  s.cash = 2_500_000;
  act(s, { t: "bank" });
  return s;
}

function hire(s: GameState, role: Person["role"], extra: Partial<Person> = {}) {
  const p = makePerson(s, { name: `P${s.people.length} ${role}`, cc: "ES", sk: SK, techs: ["PHP", "MySQL"], trait: "Calm" }, role, 4000);
  Object.assign(p, { hired: s.day - 200, ...extra });
  s.people.push(p);
  return p;
}

describe("[#321] engine caches and indexes", () => {
  it("keeps the person index fresh after push, pop, filter and save reload", () => {
    const s = company();
    const a = hire(s, "backend");
    const b = hire(s, "frontend");
    expect(peopleById(s).size).toBe(s.people.length);
    expect(person(s, a.id)).toBe(a);
    expect(person(s, "missing")).toBeUndefined();

    s.people.pop();
    expect(person(s, b.id)).toBeUndefined();
    const c = hire(s, "support");
    expect(person(s, c.id)).toBe(c);
    expect(person(s, b.id)).toBeUndefined();

    s.people = s.people.filter((p) => p.id !== a.id);
    expect(person(s, a.id)).toBeUndefined();
    expect(person(s, c.id)).toBe(c);

    // pop + push a new person on the same array without a lookup in between: last-person sentinel catches it
    const before = s.people.length,
      oldLast = s.people[before - 1];
    s.people.pop();
    const d = hire(s, "designer");
    expect(s.people.length).toBe(before);
    expect(s.people[before - 1]).not.toBe(oldLast);
    expect(person(s, oldLast.id)).toBeUndefined();
    expect(person(s, d.id)).toBe(d);

    const reloaded = deserialize(serialize(s));
    const saved = reloaded.people.find((p) => p.id === d.id);
    expect(saved).toBeDefined();
    expect(person(reloaded, d.id)).toBe(saved);
  });

  it("follows a chief's lift on same-day leadership, seat and founder changes without a day change", () => {
    const s = company(322);
    s.meSeat = "eng"; // founder leads engineering
    const founder = s.people.find((p) => p.founder)!;
    founder.lead = 80;
    const dev = hire(s, "backend");
    expect(seatLift(s, dev)).toBeCloseTo(3.2, 1);

    // A Director (level 6) is not a C-level yet; promoting them to Executive (level 7) must invalidate the stable table.
    const mgr = hire(s, "backend", { track: "mgr", level: 6, lead: 100 });
    expect(seatLift(s, dev)).toBeCloseTo(3.2, 1);
    expect(promote(s, mgr.id)).toBe("");
    expect(seatLift(s, dev)).toBeCloseTo(4, 1);

    // Same day, the CTO's leadership changes (cached leader reference detects it) and then they step down.
    mgr.lead = 40;
    expect(seatLift(s, dev)).toBeCloseTo(1.6, 1);
    mgr.track = "ic";
    expect(seatLift(s, dev)).toBeCloseTo(3.2, 1);
    // Founder leadership changes same day.
    founder.lead = 20;
    expect(seatLift(s, dev)).toBeCloseTo(0.8, 1);

    // A fresh save starts with no cache and computes the same result.
    const reloaded = deserialize(serialize(s));
    const dev2 = reloaded.people.find((p) => p.id === dev.id)!;
    expect(seatLift(reloaded, dev2)).toBe(seatLift(s, dev));

    // Back on the original state, removing a person (new array) also invalidates.
    s.people = s.people.filter((p) => p.id !== mgr.id);
    expect(seatLift(s, dev)).toBeCloseTo(0.8, 1);
  });

  it("keeps the events' old-save team fallback and counts expired events for habituation", () => {
    const s = company(323);
    const before = s.day;
    s.day = before + 100;
    const p = hire(s, "backend", { hired: before });
    const other = hire(s, "backend", { hired: before });
    s.teams.push({ id: "t1", name: "T1", color: "#888", members: [p.id], alloc: [] } as never);
    s.events = [
      { id: "e1", day: s.day - 30, k: "lunch", team: "t1", n: 1, cost: 0 } as never, // expired, no `who`
      { id: "e2", day: s.day - 15, k: "lunch", team: "t1", n: 1, cost: 0, who: [p.id] } as never,
    ];
    // e1 is expired so it adds nothing, but it still halves e2 through habituation (expired events still count).
    const glow = (x: Person) => personCard(s, x.id).morale.parts.find((m) => m.k === "Events")?.v ?? 0;
    expect(glow(p)).toBeCloseTo(3 * (1 - 15 / 30) * 0.5, 9);
    // Older events with no `who` still fall back to the team's current members.
    expect(glow(other)).toBe(0);
  });

  it("keeps the legacy weekly assignment schedule on an in-week share change", () => {
    const s = company(324);
    const t = s.teams[0];
    t.members = [];
    for (let i = 0; i < 5; i++) t.members.push(hire(s, i % 2 ? "backend" : "frontend").id);
    const products = [0, 1, 2, 3].map((i) =>
      createProduct(s, { name: `Q${i}`, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    t.alloc = products.map((p) => ({ target: { kind: "product" as const, id: p.id }, share: 0.25 }));
    const assigned = (s: GameState) => {
      for (const p of s.people) p.hours = 8;
      allocateDay(s);
      return s.teams[0].assign!.map;
    };
    const first = assigned(s);
    expect(assigned(s)).toEqual(first); // cache hit while the legacy signature is unchanged
    const firstSig = t.assign!.sig,
      day0 = t.assign!.day;

    t.alloc[0].share = 0.7; // same day, same members and targets, different split
    expect(assigned(s)).toEqual(first);
    expect(t.assign!.day).toBe(day0);
    expect(t.assign!.sig).toBe(firstSig);

    // Once the weekly schedule is due, it recomputes (and still covers all four projects).
    t.assign!.day -= 10;
    const next = assigned(s);
    expect(t.assign!.day).toBe(s.day);
    expect(new Set(Object.values(next).flat()).size).toBe(4);

    // A v0.114.1 save (the brief @share signature) keeps its remaining week through reload, with both unchanged
    // and changed shares: match ordered members/targets independently of the old share suffix.
    const [members, targets] = t.assign!.sig.split("|"),
      withShares = (shares: number[]) =>
        `${members}|${targets
          .split(",")
          .map((k, i) => `${k}@${shares[i]}`)
          .join(",")}`;
    t.assign!.sig = withShares([0.25, 0.25, 0.25, 0.25]); // changed since the saved signature
    const imported = deserialize(serialize(s)),
      it = imported.teams[0];
    const importedMap = it.assign!.map;
    expect(assigned(imported)).toEqual(importedMap);
    const kept = it.assign!.day;
    it.assign!.sig = withShares([0.7, 0.25, 0.25, 0.25]); // same current shares
    const importedMap2 = it.assign!.map;
    expect(assigned(imported)).toEqual(importedMap2);
    expect(it.assign!.day).toBe(kept);
    // Expiry still recomputes after the remaining week.
    it.assign!.day -= 7;
    assigned(imported);
    expect(it.assign!.day).toBe(imported.day);
  });
  it("time for mentees comes off the mentor's day, and goes back when it ends", () => {
    const s = company(325);
    const mentor = hire(s, "backend", { level: 4, track: "ic", sk: [95, 40, 40, 40] });
    const mentee = hire(s, "backend", { level: 1, track: "ic", sk: [20, 20, 20, 20], mentor: undefined });
    s.day = 1; // a Tuesday
    const mentees = () => {
      hoursDay(s);
      return Math.round((1 - mentor.hours / s.sched.hours) / MENTOR_TIME);
    };
    expect(mentees()).toBe(0);
    expect(setMentor(s, mentee.id, mentor.id)).toMatch(/mentors/);
    expect(mentees()).toBe(1);
    expect(setMentor(s, mentee.id, "")).toMatch(/no longer mentors/);
    expect(mentees()).toBe(0);
  });
});

// [#388] What the screens work out every day grows with the company, not with its square. Reads are counted, so a busy
// computer can't fail this.
describe("[#388] a big company's screens", () => {
  /** a company of n people in teams of eight, and how often their ids, names and roles are read */
  function counted(n: number) {
    const s = company(),
      roles = ["backend", "support", "sales", "qa", "recruiter"] as const;
    for (let i = 0; i < n; i++) hire(s, roles[i % roles.length], { name: `${["Ana", "Leo", "Eva"][i % 3]} S${i}`, activities: [] });
    const staff = s.people.filter((p) => !p.founder);
    s.teams = [];
    for (let i = 0; i < staff.length; i += 8)
      s.teams.push({ id: `t${i}`, name: `T${i}`, color: "#000", members: staff.slice(i, i + 8).map((p) => p.id), alloc: [] });
    const f = feed(s, "", "Ana asks for a raise", "");
    let reads = 0;
    s.people = s.people.map(
      (p) =>
        new Proxy(p, {
          get(x, k, me) {
            if (k === "id" || k === "name" || k === "role") reads++;
            return Reflect.get(x, k, me);
          },
        }),
    );
    const cost = (work: () => unknown) => {
      reads = 0;
      work();
      return reads;
    };
    return {
      alerts: cost(() => alerts(s)),
      about: cost(() => peopleIn(s, f)),
      places: cost(() => asScreens(() => s.people.map((p) => leaderPlace(s, p)))),
    };
  }
  it("twice the people take about twice the work", () => {
    const [small, big] = [counted(200), counted(400)];
    for (const k of Object.keys(small) as (keyof typeof small)[]) expect([k, big[k] / small[k] < 2.5]).toEqual([k, true]);
  });
  it("an alert names a dozen people and says how many more there are", () => {
    const s = company();
    for (let i = 0; i < 40; i++) hire(s, "backend", { name: `N${i} Q`, hours: 8, activities: [] });
    const alert = alerts(s).find((x) => x.title === "40 people have nothing to do");
    expect(alert?.text).toMatch(/^N0, .*N11 and 28 more: put them on a team/);
  });
});
