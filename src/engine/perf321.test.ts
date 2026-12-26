// [#321] Engine caches must stay exact across same-day changes, roster edits and save reloads.
import { describe, expect, it } from "vitest";
import { act, deserialize, newGame, serialize, type GameState, type Person, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import { person, peopleById } from "./core";
import { deptBoost } from "./exec";
import { eventGlow } from "./events";
import { assignmentOf } from "./work";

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

    const reloaded = deserialize(serialize(s));
    const saved = reloaded.people.find((p) => p.id === c.id);
    expect(saved).toBeDefined();
    expect(person(reloaded, c.id)).toBe(saved);
  });

  it("invalidates deptBoost on same-day leadership, seat and founder changes without a day change", () => {
    const s = company(322);
    s.meSeat = "eng"; // founder leads engineering
    const founder = s.people.find((p) => p.founder)!;
    founder.lead = 80;
    const dev = hire(s, "backend");
    expect(deptBoost(s, dev)).toBeCloseTo(1 + 0.04 * 0.8, 9);

    // A hired CTO takes the engineering seat, so the founder no longer contributes it.
    const cto = hire(s, "backend", { track: "mgr", level: 5, lead: 40 });
    expect(deptBoost(s, dev)).toBeCloseTo(1 + 0.04 * 0.4, 9);
    // Same day, the CTO's leadership improves.
    cto.lead = 100;
    expect(deptBoost(s, dev)).toBeCloseTo(1.04, 9);
    // Same day, the CTO steps down: the founder's seat boost comes back.
    cto.track = "ic";
    expect(deptBoost(s, dev)).toBeCloseTo(1 + 0.04 * 0.8, 9);
    // Founder leadership changes same day.
    founder.lead = 20;
    expect(deptBoost(s, dev)).toBeCloseTo(1 + 0.04 * 0.2, 9);

    // A fresh save starts with no cache and computes the same result.
    const reloaded = deserialize(serialize(s));
    const dev2 = reloaded.people.find((p) => p.id === dev.id)!;
    expect(deptBoost(reloaded, dev2)).toBeCloseTo(deptBoost(s, dev), 12);

    // Back on the original state, removing the CTO also invalidates (roster length changes).
    s.people = s.people.filter((p) => p.id !== cto.id);
    expect(deptBoost(s, dev)).toBeCloseTo(1 + 0.04 * 0.2, 9);
  });

  it("keeps eventGlow's old-save team fallback and counts expired events for habituation", () => {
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
    expect(eventGlow(s, p)).toBeCloseTo(3 * (1 - 15 / 30) * 0.5, 9);
    // Older events with no `who` still fall back to the team's current members.
    expect(eventGlow(s, other)).toBe(0);
  });

  it("recomputes assignmentOf when a team's allocation shares change on the same day", () => {
    const s = company(324);
    const t = s.teams[0];
    t.members = [];
    for (let i = 0; i < 5; i++) t.members.push(hire(s, i % 2 ? "backend" : "frontend").id);
    const products = [0, 1, 2, 3].map((i) =>
      createProduct(s, { name: `Q${i}`, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    t.alloc = products.map((p) => ({ target: { kind: "product" as const, id: p.id }, share: 0.25 }));
    const first = assignmentOf(s, t);
    expect(assignmentOf(s, t)).toBe(first); // cache hit while the signature is unchanged
    const oldSig = t.assign!.sig;

    t.alloc[0].share = 0.7; // same day, same members and targets, different split
    const next = assignmentOf(s, t);
    expect(t.assign!.sig).not.toBe(oldSig);
    expect(next).not.toBe(first);
    expect(new Set(Object.values(next).flat()).size).toBe(4);
  });
});
