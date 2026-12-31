// [#357] The quarter's plan gets carried out: by chiefs, by directors behind them, and never silently ignored.
import { dateOf } from "./core";
import {
  act,
  createProduct,
  execWeek,
  executor,
  executors,
  makePerson,
  newGame,
  planFor,
  productDraft,
  quarterStart,
  registerNow,
  runStep,
  stepChance,
  stepDone,
  tick,
} from "../testPlay";
import { plain } from "../i18n/messages";
import { beforeEach, describe, expect, it } from "vitest";
import type { GameState, Person, RoleId } from "./index";
import { hiring } from "./jobMarket";
import { GEAR } from "./data/gear";
import type { Okr, Step } from "./exec";
import { directorStatus } from "./seatStatus";

let s: GameState;
function hire(role: RoleId, x: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P${s.people.length} ${role}`, cc: "ES", sk: [60, 60, 65, 65], techs: ["PHP"], trait: "Calm" },
    role,
    2300,
  );
  Object.assign(p, { hired: s.day - 200, eng: "employee", morale: 70, level: 2, ...x });
  s.people.push(p);
  return p;
}
const chief = (role: RoleId, lead = 100) => hire(role, { track: "mgr", level: 7, lead, sk: [100, 100, 100, 100] as never });
const director = (role: RoleId, lead = 60) => hire(role, { track: "mgr", level: 4, lead });
const goal = (steps: Step[], kind: Okr["kind"] = "cover"): Okr => ({
  id: "g",
  who: s.people[0].id,
  seat: "CEO",
  title: "Goal",
  why: "",
  kind,
  base: 0,
  target: 1,
  dir: 1,
  steps,
});
const plan = (...goals: Okr[]) => {
  goals.forEach((g, i) => (g.id = `g${i}`));
  s.exec = { q: "2005 Q1", day: s.day, props: goals, picked: goals.map((g) => g.id), held: true, hist: [] };
};
const weeks = (n: number) => {
  for (let i = 0; i < 7 * n; i++) {
    s.day++;
    execWeek(s);
  }
};
const bugs = (): Step => ({
  id: "st",
  l: "Bugs first",
  why: "",
  key: `prio:${s.products[0].id}:0.6`,
  act: { t: "priorities", id: s.products[0].id, bugs: 0.6, features: 0.3, debt: 0.1 } as never,
});
beforeEach(() => {
  s = newGame(5, "mad", "Boardco", 2005);
  s.savings += 3000;
  registerNow(s, "Boardco", "llc");
  s.bank = true;
  s.people[0].gear.pc = GEAR.find((g) => g.cat === "pc" && g.id !== "nopc")!.id;
  s.cash = 2_000_000;
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  Object.assign(p, { stage: "live", launchDay: s.day - 200, users: 9000, tasks: null, bugs: 34, debt: 20 });
});
const buildOrg = (who: Person) => {
  s.teams.push({ id: "t1", name: "Ledger Team", color: "#888", members: [who.id], alloc: [], duties: ["build"] } as never);
  s.orgs = [{ id: "og1", duty: "build", name: "Engineering", teams: ["t1"], scope: [], director: who.id } as never];
};

describe("[#357] directors carry the plan", () => {
  it("does the chief's steps when the seat is empty, and the screen's numbers show it", () => {
    const d = director("backend");
    buildOrg(d);
    plan(goal([bugs()], "bugs"));
    expect(executor(s, bugs())?.id).toBe(d.id);
    expect(directorStatus(s)[0]).toMatchObject({ who: d.id, chief: false, open: 1, done: 0, seat: "CTO" });
    weeks(6);
    expect(s.products[0].priorities.bugs).toBe(0.6);
    expect(directorStatus(s)[0]).toMatchObject({ open: 0, done: 1 });
  });
  it("backs up a chief: two tries fail less often than one", () => {
    const cto = chief("backend", 0);
    const alone = stepChance(s, bugs()),
      d = director("backend");
    buildOrg(d);
    expect(executors(s, bugs()).map((p) => p.id)).toEqual([cto.id, d.id]);
    expect(stepChance(s, bugs())).toBeGreaterThan(alone);
  });
});

describe("[#357] no step waits in silence", () => {
  const post = (role: string, key: string): Step => ({
    id: key,
    l: key,
    why: "",
    key,
    act: { t: "postJob", role, lvl: 2, sal: 2300, remote: "hybrid", lang: "", chan: "board", team: "auto::0" } as never,
  });
  it("counted hiring belongs to the Head of People, and says why it waits", () => {
    const hr = chief("recruiter"),
      st = post("backend", "jobs:backend:2");
    expect(executor(s, st)?.id).toBe(hr.id);
    s.bank = false;
    plan(goal([st], "heads"));
    weeks(1);
    expect(st.hold).toMatch(/bank account/);
    expect(stepDone(s, st)).toBe(false);
  });
  it("a pay rise given by hand ticks the step", () => {
    const p = hire("backend", { salary: 900 }),
      st: Step = { id: "r", l: "", why: "", key: `raise:${p.id}`, act: { t: "raise", id: p.id, pct: 80 } as never };
    expect(stepDone(s, st)).toBe(false);
    p.salary = 9000;
    expect(stepDone(s, st)).toBe(true);
    expect(stepDone(s, { ...st, act: undefined, key: "raise:seed" })).toBe(false); // a funding round, still to raise
  });
  it("two goals never pull the same product both ways", () => {
    chief("backend");
    const id = s.products[0].id,
      feat: Step = {
        id: "f",
        l: "",
        why: "",
        key: `feat:${id}`,
        act: { t: "priorities", id, features: 0.7, bugs: 0.2, debt: 0.1 } as never,
      };
    plan(goal([bugs()], "bugs"), goal([feat], "features"));
    weeks(4);
    expect(s.products[0].priorities.bugs).toBe(0.6);
    expect(plain(feat.hold)).toMatch(/bugs first/);
  });
});

describe("[#357] entering a market", () => {
  const enter = () => goal(planFor(s, { ...goal([], "enter"), cat: "shop" }), "enter");
  const step = (o: Okr) => o.steps!.find((x) => x.key === "nav:enter:shop")!;
  it("the CPO starts it once a team can spare three engineers, not before", () => {
    chief("pm");
    const crew = Array.from({ length: 4 }, () => hire("backend").id);
    s.teams.push({
      id: "t1",
      name: "Ledger Team",
      color: "#888",
      members: crew,
      alloc: [{ target: { kind: "product", id: s.products[0].id }, share: 1 }],
      duties: ["build"],
    } as never);
    const o = enter();
    plan(o);
    weeks(3);
    expect(s.products).toHaveLength(1);
    expect(plain(step(o).hold)).toMatch(/three engineers/);
    s.teams.find((x) => x.id === "t1")!.members.push(hire("backend").id, hire("backend").id);
    weeks(5);
    expect(s.products).toHaveLength(2);
    expect(s.products[1]).toMatchObject({ cat: "shop", stage: "dev" });
    expect(s.teams.find((x) => x.id === "t1")!.alloc.some((a) => (a.target as { id?: string }).id === s.products[1].id)).toBe(true);
    expect(stepDone(s, step(o))).toBe(true);
  });
  it("drafts only what the year allows, and a name that isn't taken", () => {
    const d = productDraft(s, "shop")!;
    expect(d.features).toHaveLength(3);
    act(s, { t: "newProduct", ...d } as never);
    expect(s.products.at(-1)!.name).toBe(d.name);
    expect(productDraft(s, "shop")!.name).not.toBe(d.name);
    expect(d.stack.frontend).toBe("ssr"); // what the team already uses
  });
  it("[#391] a web product gets a server and a database after a desktop one that had neither", () => {
    const local = { backend: "none", frontend: "none", client: "win32", db: "none", host: "closet" };
    act(s, { t: "newProduct", name: "Meterbook", cat: "desktop", model: "sub", stack: local, features: ["Printing"], team: "" } as never);
    expect(productDraft(s, "shop")!.stack).toMatchObject({ backend: "php", db: "mysql" });
    expect(productDraft(s, "desktop")!.stack).toMatchObject({ backend: "none", db: "none", client: "win32" });
  });
  it("nothing starts without a chief: it waits for you, one click away", () => {
    for (let i = 0; i < 6; i++) hire("backend");
    const o = enter();
    plan(o);
    for (let i = 0; i < 20; i++) tick(s);
    expect(s.products).toHaveLength(1);
    expect(executor(s, step(o))).toBeNull();
    runStep(s, s.exec!.props[0].id, step(o).id);
    expect(s.products.length).toBe(2);
  });
});

describe("[#357] who hires when the team has no lead", () => {
  const post = () => {
    s.teams = [{ id: "t1", name: "Ledger Team", color: "#888", members: [], alloc: [], duties: ["build"] } as never];
    return { team: "t1", role: "backend" as RoleId };
  };
  it("director, then the role's chief, Head of People, COO and CEO; you only when there is nobody", () => {
    const j = post(),
      add: [() => Person][] = [
        [() => hire("ceo", { level: 7 })],
        [() => hire("coo", { level: 7 })],
        [() => chief("recruiter")],
        [() => chief("backend")],
        [
          () => {
            const d = director("frontend");
            s.orgs = [{ id: "og1", duty: "build", name: "Engineering", teams: ["t1"], scope: [], director: d.id } as never];
            return d;
          },
        ],
      ];
    const p0 = { ...j, id: "j1", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", posted: s.day, apps: [] };
    s.jobs = [p0 as never];
    expect(hiring(s).deciders).toEqual({});
    for (const [f] of add) {
      const p = f();
      expect(hiring(s).deciders.j1).toBe(p.id);
    }
  });
  it("a small company with only a CEO fills its post on its own", () => {
    s.teams = [];
    hire("ceo", { level: 7, lead: 90, sk: [80, 80, 90, 90] as never });
    s.teams.push({ id: "t1", name: "Ledger Team", color: "#888", members: [], alloc: [], duties: ["build"] } as never);
    s.delegate.hiring = true;
    s.delegate.budget = true;
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3200, remote: "remote", lang: "", chan: "board", team: "t1" } as never);
    const n = s.people.length;
    for (let i = 0; i < 90 && s.people.length === n; i++) tick(s);
    expect(s.people.some((p) => p.role === "backend")).toBe(true);
  });
});

it("[#357] the plan's message names a director by title, never as null", async () => {
  buildOrg(director("backend"));
  s.meSeat = "eng"; // somebody has to hold a seat for a meeting
  while (dateOf(s).getMonth() % 3) s.day += 28;
  quarterStart(s);
  const mail = s.feed.find((f) => f.title.endsWith("executive meeting"))!;
  expect(mail.text).toMatch(/: P\d+ \([^)n]/);
  expect(mail.text).not.toContain("null");
});
