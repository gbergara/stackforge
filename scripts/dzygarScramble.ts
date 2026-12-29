// [#321] Turns a normal game into an unusual but valid one, the same way for the same seed, so the comparison of both
// engines (scripts/dzygarParity.ts) reaches rules an ordinary company rarely does.
import type { GameState } from "../src/engine";
import { CATS } from "../src/engine/data/categories";
import { GEAR } from "../src/engine/data/gear";
import { CARS, HOMES } from "../src/engine/data/life";
import { CITIES } from "../src/engine/data/offices";
import { ROLES } from "../src/engine/data/people";
import { STACKS, type StackGroup } from "../src/engine/data/tech";
import { TECHS } from "../src/engine/research";
import { Rng } from "../src/engine/rng";
import type { Sub } from "../src/engine/acquisitions";
import type { Duty, TargetRef, Task, TaskKind } from "../src/engine/types";

const KINDS: TaskKind[] = ["Design", "Backend", "Frontend", "Mobile", "QA", "Ops"];
const DUTIES: Duty[] = ["build", "support", "growth", "ops", "sre", "security", "clients", "product", "finance", "people", "legal"];

export function scramble(s: GameState, seed: number) {
  const r = new Rng(seed * 7919 + 13);
  const some = <T>(all: readonly T[], p: number) => all.filter(() => r.chance(p));
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  s.day += r.int(0, 9_000);
  const day = s.day,
    city = () => r.pick(CITIES).id;
  const tech = (g: StackGroup) => r.pick(STACKS[g]);
  const tasks = (n: number): Task[] =>
    Array.from({ length: n }, (_, i) => {
      const total = r.range(0.5, 14),
        kind = r.pick(KINDS);
      return {
        id: `x${i}`,
        kind,
        tech: maybe(0.8, tech("backend").skill) ?? null,
        total,
        done: r.chance(0.2) ? total : r.range(0, total),
        who: [],
        db: maybe(0.15, true),
      };
    });

  for (const [i, p] of s.people.entries()) {
    p.gear = {
      ...p.gear,
      pc: r.pick(GEAR.filter((g) => g.cat === "pc")).id,
      mon: r.pick(GEAR.filter((g) => g.cat === "mon")).id,
      monN: r.int(1, 3),
    };
    p.morale = r.range(5, 100);
    p.fatigue = r.range(0, 110);
    p.hours = r.chance(0.08) ? 0 : r.pick([4, 7.2, 8, 10, 12]);
    p.sk = [r.range(0, 100), r.range(0, 100), r.range(0, 100), r.range(0, 100)];
    p.techs = [...new Set([...some(p.techs, 0.7), tech("backend").skill, tech("db").v, "Linux"])];
    p.lead = r.range(0, 100);
    for (const k of ["care", "rel", "sec", "db"] as const) p[k] = maybe(0.7, r.range(0, 100));
    if (p.founder) continue;
    p.hired = day - r.int(0, 60);
    if (r.chance(0.6)) p.role = r.pick(ROLES.filter((x) => x.id !== "founder" && (i < 30 || (x.id !== "ceo" && x.id !== "coo")))).id;
    p.track = r.chance(0.2) ? "mgr" : "ic";
    p.level = r.int(0, r.chance(0.1) ? 7 : 5);
    p.rd = maybe(0.07, true);
    p.mode = r.chance(0.4) ? "remote" : p.mode;
    p.cc = r.pick(CITIES).cc;
    p.eng = maybe(0.2, r.pick(["employee", "contractor", "freelance", "eor"] as const));
  }

  for (const p of s.products) {
    p.stage = r.pick(["dev", "beta", "live", "live"]) as typeof p.stage;
    p.frozen = maybe(0.15, day - 3);
    p.ebHalt = maybe(0.2, day - 1);
    for (const g of Object.keys(STACKS) as StackGroup[]) {
      const o = g === "client" && r.chance(0.6) ? r.pick(STACKS.client.filter((x) => CATS.mobile.need!.any.includes(x.v))) : tech(g);
      p.stack[g] = o.v;
      p.tech[g] = o.skill || null;
    }
    p.tasks = maybe(0.85, tasks(r.int(0, 14))) ?? null;
    const g = r.pick(Object.keys(STACKS) as StackGroup[]),
      to = r.pick(STACKS[g].filter((o) => o.v !== "none")).v;
    p.mig = maybe(0.5, {
      g,
      to,
      start: day - 9,
      tasks: [...tasks(r.int(1, 5)), { id: "q", kind: "QA" as const, tech: null, total: r.range(1, 2), done: 0, who: [] }],
    });
    if (p.mig && r.chance(0.4)) for (const t of p.mig.tasks) t.done = t.total - (r.chance(0.5) ? 0 : 0.01);
    p.bugs = r.range(0, 40);
    p.debt = r.range(0, 60);
    p.users = r.chance(0.2) ? 0 : r.range(0, 60_000);
    p.fx.backlog = r.range(0, 1);
    p.priorities = {
      features: r.range(0, 3),
      bugs: r.range(0, 3),
      debt: r.range(0, 3),
      mig: maybe(0.6, r.range(0, 2)),
      ops: maybe(0.5, r.range(0, 1)),
    };
    p.focus = maybe(0.5, { build: r.range(0, 2), support: r.range(0, 2), marketing: r.range(0, 2) });
    p.autoPick = r.chance(0.5);
  }
  while (s.contracts.length < 3) {
    const id = `c${s.contracts.length}`;
    const terms = { ctype: "sme", kind: "web", title: "A website", tech: "PHP", pay: 9_000, dep: 0, paidDep: 0, net: 30, rep: 1 };
    s.contracts.push({
      id,
      key: id,
      client: `Client ${id}`,
      ...terms,
      tasks: [],
      start: 0,
      dl: 0,
    } as unknown as GameState["contracts"][number]);
  }
  for (const c of s.contracts) {
    c.tasks = tasks(r.int(1, 7));
    c.start = day - r.int(0, 40);
    c.dl = r.int(10, 90);
  }

  const work: TargetRef[] = [
    ...s.products.map((p) => ({ kind: "product" as const, id: p.id })),
    ...s.contracts.map((c) => ({ kind: "contract" as const, id: c.id })),
    { kind: "product", id: "gone" },
    { kind: "bizdev" },
  ];
  for (const t of s.teams) {
    t.alloc = some(work, r.range(0.1, 0.9)).map((target) => ({ target, share: r.range(0, 1), prio: maybe(0.5, r.pick([0.5, 1, 2])) }));
    t.manual = maybe(0.4, true);
    t.mobileOnly = maybe(0.1, true);
    t.duties = maybe(0.5, some(DUTIES, 0.3));
    t.scope = maybe(0.3, "all" as const);
    t.focus = maybe(0.2, "clients" as const);
    t.keep = maybe(0.3, r.range(0, 1));
    t.balanced = maybe(0.7, day - r.int(0, 15));
    t.balN = maybe(0.8, t.alloc.length);
    if (t.assign) t.assign.day = day - r.int(0, 8);
  }
  s.orgs =
    s.teams.length > 2
      ? [{ id: "o1", name: "Platform", duty: "build", teams: [s.teams[1].id], scope: "all", director: r.pick(s.people).id }]
      : [];

  s.research = maybe(0.8, {
    cur: maybe(0.7, r.pick(TECHS).id),
    prog: {},
    done: some(TECHS, 0.3).map((t) => t.id),
    queue: some(TECHS, 0.1).map((t) => t.id),
    auto: r.chance(0.7),
    time: maybe(0.6, 0.1),
  });
  if (s.research?.cur && r.chance(0.6)) s.research.prog[s.research.cur] = TECHS.find((t) => t.id === s.research!.cur)!.cost - 0.01;

  s.employment =
    maybe(0.4, {
      client: r.pick(["Telefónica", "Indra 🙂", "Acme"]),
      salary: r.range(700, 9_000),
      since: 0,
      sideShare: 0.2,
      raiseAt: day + 99,
      track: r.int(0, 6),
      intern: r.chance(0.3),
      techs: maybe(0.5, ["Java", "Linux"]),
    }) ?? null;
  s.home = {
    ...s.home,
    id: r.pick(HOMES).id,
    city: city(),
    own: r.chance(0.4),
    value: r.range(5e4, 9e5),
    m2: maybe(0.5, r.range(30, 200)),
    fr: maybe(0.5, r.range(0.8, 1.2)),
  };
  s.car = maybe(0.6, { id: r.pick(CARS).id, price: 9_000, day: 0 }) ?? null;
  s.savings = r.range(-3_000, 3_000);
  s.meSeat = r.pick([undefined, null, "exec", "eng", "sales", "people", "coo"]);
  s.paperUntil = maybe(0.1, day + 2);
  s.layout = r.pick([s.layout, "cowork"]) as typeof s.layout;
  if (s.exec) {
    s.exec.held = r.chance(0.5);
    s.exec.strategy = maybe(0.7, { focus: "growth", title: "Grow", why: "", since: 0, kinds: [] } as unknown as NonNullable<
      typeof s.exec.strategy
    >);
  }
  const placed = some(s.people, 0.04).map((p) => p.id);
  const terms = {
    ctype: "sme",
    big: false,
    role: "backend",
    seats: 2,
    need: 2,
    rate: 300,
    start: 0,
    end: day + 90,
    term: 6,
    sat: 60,
    days: 0,
    billed: 0,
  };
  const deal = { id: "a1", client: "Nordic Bank", ...terms, people: placed } as unknown as NonNullable<Sub["deals"]>[number];
  s.subs = [
    {
      id: "s1",
      name: "Outsourcing",
      rev: 0,
      margin: 0,
      heads: 0,
      products: 0,
      since: 0,
      paid: 0,
      g: 0,
      kind: "staffing",
      deals: [deal],
    } as unknown as Sub,
  ];
  if (r.chance(0.3)) for (const t of s.teams) t.members = t.members.filter((id) => !s.people.find((p) => p.id === id)?.founder);
}
