// [#321] Turns a normal game into an unusual but valid one, the same way for the same seed, so the comparison of both
// engines (scripts/dzygarParity.ts) reaches rules an ordinary company rarely does.
import type { GameState } from "../src/engine";
import { dateOf } from "../src/engine/core";
import { CATS, MODELS, type CategoryId } from "../src/engine/data/categories";
import { INDUSTRY, type IndustryId } from "../src/engine/data/industries";
import { GEAR, PERKS } from "../src/engine/data/gear";
import { probationDays } from "../src/engine/people";
import { marketRole, payWhere } from "../src/engine/wages";
import { dayRate } from "../src/engine/data/gigs";
import { CARS, HOMES } from "../src/engine/data/life";
import { CITIES } from "../src/engine/data/offices";
import { ROLES } from "../src/engine/data/people";
import { STACKS, TECH, type StackGroup } from "../src/engine/data/tech";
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

/** What a product's day depends on: how it sells, who uses it, its servers, its rivals and the law. */
export function scrambleProducts(s: GameState, seed: number) {
  const r = new Rng(seed * 104_729 + 7);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  // often the 1st of a month, when service credits are paid, or a day the history is written
  if (r.chance(0.4)) while (dateOf(s).getDate() !== 1) s.day++;
  else if (r.chance(0.5)) while (s.day % 7) s.day++;
  const day = s.day,
    y = dateOf(s).getFullYear();
  s.rep = r.range(0, 100);
  if (r.chance(0.4)) {
    s.company = null;
    s.informal = { yr: r.chance(0.7) ? y : y - 1, inc: r.range(0, 20_000), by: {}, owed: 0, untaxed: 0 };
    s.home = { ...s.home, city: r.pick(CITIES).id };
  }
  if (r.chance(0.7)) s.jobs = s.jobs.filter((j) => j.role !== "ops");
  s.opsAsked = maybe(0.4, day - r.int(0, 90));
  if (r.chance(0.5)) for (const p of s.people) p.hired = day - r.int(31, 900);
  const cats = Object.keys(CATS) as CategoryId[],
    industries = Object.keys(INDUSTRY) as IndustryId[];
  for (const p of s.products) {
    p.cat = r.pick(cats);
    const cat = CATS[p.cat];
    p.model = r.pick(["sub", "freemium", "once", "ads"] as const);
    p.price = MODELS[p.model].price * r.pick([0.3, 0.8, 1, 1.5, 6]);
    p.industry = maybe(0.6, r.pick(industries)) as typeof p.industry;
    p.betaDay = p.stage === "dev" ? undefined : day - r.int(0, 2_500);
    p.launchDay = p.stage === "live" ? day - r.int(0, 2_000) : undefined;
    p.ver = [r.int(0, 3), r.int(0, 9), r.int(0, 2)];
    p.frozen = undefined;
    p.stackQuality = r.range(30, 95);
    p.launchReadyNotice = undefined;
    p.reachWarned = undefined;
    const names = [...cat.requests, "Cloud sync", "Multiplayer", "Cloud saves", "Log in", "Reports 2.0"];
    p.features = names
      .filter(() => r.chance(r.pick([0.4, 0.95])))
      .map((name, i) => {
        const status = r.pick(["done", "done", "done", "todo"] as const);
        return {
          id: `y${i}`,
          name,
          status,
          origin: r.pick(["mvp", "request", "request", "request"] as const),
          votes: r.int(0, 30),
          shipped: status === "done" ? day - r.pick([1, 40, 900]) : undefined,
          seen: maybe(0.3, r.pick([0, 1, 2] as const)),
        };
      }) as typeof p.features;
    if (r.chance(0.5)) for (const f of p.features) if (f.status === "todo") f.status = "done";
    const wip = p.features.find((f) => f.status === "todo");
    if (wip && r.chance(0.7)) wip.status = "wip";
    if (p.tasks && r.chance(0.5)) for (const t of p.tasks) t.done = t.total;
    p.autoPick = r.chance(0.7);
    p.users = r.chance(0.1) ? 0 : r.lognormal(6_000, 2);
    p.paying = r.chance(0.2) ? 0 : p.users * r.range(0, 0.1);
    p.conv = r.range(0.005, 0.1);
    p.mrr = r.chance(0.2) ? 0 : r.int(1, 90_000);
    p.bonusMrr = r.range(0, 4_000);
    p.latent = r.range(0, 90);
    p.bugsFixed = r.int(0, 30);
    p.rating = r.chance(0.1) ? 0 : r.range(1, 5);
    p.votes = r.range(1, 900);
    p.rsum = p.votes * r.range(1, 5);
    p.outageDays = r.pick([0, 0, 1, 3]);
    p.lastNews = day - r.int(0, 60);
    p.slo = maybe(0.6, r.pick([0, 0.99, 0.995, 0.999, 0.9995]));
    p.ebPolicy = maybe(0.2, false);
    p.ebHalt = maybe(0.4, day - r.int(1, 30));
    p.opsAvg = maybe(0.8, r.range(0, 1));
    p.gtm = { marketing: r.range(0, 4), sales: r.pick([0, r.range(0, 6)]), support: r.range(0, 3), ops: r.pick([0, r.range(0, 1)]) };
    p.gtm.sre = maybe(0.5, r.range(0, 1));
    p.gtm.sec = maybe(0.5, r.range(0, 1));
    p.gtmAvg = maybe(0.7, { marketing: r.range(0, 4), sales: r.range(0, 4) });
    p.fx.backlog = r.chance(0.5) ? 0 : r.range(0, 5_000);
    if (r.chance(0.3)) p.fx.why = undefined;
    p.legacy = maybe(0.5, {
      from: r.pick(["ios", "win32", "electron"]),
      start: day - 90,
      share: r.pick([0.0001, r.range(0, 1)]),
      off: maybe(0.4, day - r.int(-3, 3)),
    }) as typeof p.legacy;
    p.incidents = maybe(
      0.8,
      Array.from({ length: r.pick([0, 2, 9, 80]) }, () => ({
        d: day - r.int(0, 60),
        h: Math.round(r.lognormal(2, 1.2) * 10) / 10,
        users: 10,
        cause: "a full disk",
        credit: maybe(0.2, 50),
      })),
    );
    // the servers go down much more often than they would
    if (r.chance(0.5)) {
      p.debt = 9_000;
      p.users = r.lognormal(20_000, 1);
    }
  }
  if (r.chance(0.5)) s.rivals = s.rivals?.filter(() => r.chance(0.3));
}

/** What the smaller steps of a day depend on: sales and closures, lawsuits, family, tests of ideas, pay and homes. */
export function scrambleRest(s: GameState, seed: number) {
  const r = new Rng(seed * 15_485_863 + 3);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const day = s.day;
  for (const p of s.products) {
    p.created = r.int(0, day);
    p.closing = maybe(0.3, day + r.int(-2, 2));
    p.sale = maybe(0.6, day - r.int(-1, 3));
    for (const f of p.features)
      if (r.chance(0.6)) {
        f.seen = undefined;
        f.status = "todo";
        f.test = maybe(0.6, {
          from: day - r.int(1, 40),
          days: 14,
          how: r.pick(["ab", "talk"] as const),
          by: r.pick(s.people).id,
        });
      }
  }
  for (const o of s.orgs ?? []) if (r.chance(0.5)) o.scope = s.products.filter(() => r.chance(0.6)).map((p) => p.id);
  s.suits = Array.from({ length: r.int(0, 3) }, (_, i) => ({
    id: `l${i}`,
    rival: `Rival ${i}`,
    founder: "Ana Gil",
    prod: "Reports",
    claim: r.int(1_000, 90_000),
    demand: 5_000,
    fees: r.int(500, 50_000),
    filed: day - 400,
    due: day - r.int(-2, 5),
    ends: maybe(0.5, day - r.int(-2, 5)),
    done: maybe(0.2, day - 9),
  }));
  for (const p of s.people) {
    if (p.founder) continue;
    if (r.chance(0.2)) p.role = "pm";
    if (p.role === "pm" && r.chance(0.1)) {
      p.track = "mgr";
      p.level = 7;
    }
  }
  s.age0 = maybe(0.7, r.pick([17, 22, 27, 33, 38, 44]));
  s.home = { ...s.home, city: r.chance(0.5) && s.offices.length ? r.pick(s.offices).city : r.pick(CITIES).id };
  const me = s.people.find((p) => p.founder);
  if (me) me.mode = undefined;
  const partner = maybe(0.6, { name: "Ana", since: 0 });
  s.family = maybe(0.9, {
    looking: partner ? undefined : maybe(0.8, 0),
    partner,
    trying: maybe(0.7, { since: 0, carrier: r.pick(["me", "partner"] as const) }),
    due: maybe(0.4, { day: day - r.int(-1, 1), carrier: r.pick(["me", "partner"] as const) }),
    kids: [],
  }) as typeof s.family;
  if (r.chance(0.2)) s.wages = undefined;
  if (s.wages && r.chance(0.3)) s.wages.h = Array.from({ length: 420 }, (_, i) => ({ d: i, x: {} }));
}

/** What morale, promotions, notices and leaving depend on. */
export function scrambleCareers(s: GameState, seed: number) {
  const r = new Rng(seed * 32_452_843 + 11);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  // often the day of the month notices are handed in, and a month promotions are
  if (r.chance(0.6)) while (s.day % 30 !== 7) s.day++;
  const day = s.day,
    month = dateOf(s).getMonth();
  s.promoRounds = r.pick([undefined, [], [month], [(month + 1) % 12]]);
  const on = () => maybe(0.6, true);
  s.delegate = { ...s.delegate, promotions: r.chance(0.5), retention: on(), probation: on() };
  s.events = Array.from({ length: r.int(0, 9) }, (_, i) => ({
    id: `e${i}`,
    day: day - r.int(0, 200),
    k: r.pick(["lunch", "offsite", "party", "hackathon", "allhands"] as const),
    team: maybe(0.4, r.pick(s.teams)?.id),
    n: 5,
    cost: 100,
    who: maybe(
      0.3,
      s.people.filter(() => r.chance(0.5)).map((p) => p.id),
    ),
  }));
  s.layoffs = Array.from({ length: r.int(0, 3) }, () => ({ d: day - r.int(0, 500), n: r.int(1, 9), of: r.int(10, 60), care: on() }));
  s.layoffNotice = maybe(0.2, { ids: [], day: day - 3, due: day + 10 });
  s.insolv = { late: r.pick([0, 0, 0, 1, 2]) };
  s.perks = PERKS.filter(() => r.chance(0.3)).map((p) => p.id);
  s.home.cond = maybe(0.6, r.range(0, 100));
  s.entities = maybe(
    0.6,
    CITIES.filter(() => r.chance(0.05)).map((c) => ({ cc: c.cc, kind: "sub" as const, opened: 0, ready: day + r.int(-5, 5) })),
  );
  if (s.subs?.[0]) s.subs[0].cc = r.pick(CITIES).cc;
  for (const o of s.offices) {
    o.city = r.pick(CITIES).id;
    o.cond = r.range(0, 100);
    o.renoUntil = maybe(0.3, day + r.int(-3, 3));
  }
  const kit = (cat: "desk" | "chair" | "per") => r.pick(GEAR.filter((g) => g.cat === cat)).id;
  const lines = ["Feature work", "Testing", "Design", "Bug fixing", "Bugs fixed", "Features shipped", "Contracts delivered"];
  const ago = (n: number) => day - r.int(0, n);
  for (const p of s.people) {
    p.mode = r.pick(["onsite", "hybrid", "remote"] as const);
    p.office = r.pick(s.offices)?.id ?? p.office;
    p.gear = { ...p.gear, desk: kit("desk"), chair: kit("chair"), per: kit("per") };
    p.vac = maybe(0.1, { from: ago(5), to: day + r.int(-1, 5), days: 5 });
    p.vacEnd = maybe(0.3, ago(40));
    p.log = maybe(
      0.8,
      Array.from({ length: r.int(0, 5) }, () => {
        const k = r.pick(["pay", "promo", "star"] as const);
        return {
          d: ago(900),
          k,
          t: r.pick(["🥇 first", "🥈 second", "🥉 third", "A raise"]),
          sal: 2_000,
          was: maybe(0.7, r.pick([1_900, 2_100])),
        };
      }),
    );
    if (r.chance(0.3))
      p.training = {
        kind: r.pick(["books", "course", "conf"] as const),
        sk: r.int(0, 4),
        from: day - 9,
        until: day - r.int(-2, 2),
        tech: maybe(0.5, "Linux"),
      };
    if (p.founder) continue;
    p.workDays = r.pick([0, 15, 45, 200]);
    p.rec = Object.fromEntries(lines.filter(() => r.chance(0.6)).map((k) => [k, r.range(0, 90)]));
    p.recSince = ago(500);
    p.levelSince = ago(3_000);
    p.readySince = maybe(0.4, ago(120)) ?? null;
    p.refused = maybe(0.3, r.pick([day - 120, ago(300)]));
    p.askedRound = maybe(0.2, dateOf(s).getFullYear() * 12 + month);
    p.level = r.int(0, 8);
    if (p.track === "mgr") p.level = Math.min(7, p.level);
    p.morale = r.pick([r.range(2, 30), r.range(30, 95)]);
    p.salary = r.int(20, 300) * 50;
    p.hired = r.chance(0.3) ? day - probationDays(s, p) + 10 : ago(9_000);
    p.notice = maybe(0.1, day + r.int(-1, 9));
    p.internUntil = maybe(0.05, day + r.int(-9, 60));
    p.service = maybe(0.03, day - 9);
    p.acquired = maybe(0.2, ago(900));
    p.leftFor = maybe(0.4, "Nordic Bank");
    p.trait = r.pick(["Ambitious", "Calm"]);
    p.mentor = maybe(0.2, r.pick(s.people.filter((x) => x !== p)).id);
    p.clauses = maybe(0.7, { nc: r.pick([0, 6, 40]), ip: r.chance(0.4), conf: r.chance(0.4) });
  }
  // contracts and products some team is alone on
  for (const c of s.contracts) {
    c.asks = maybe(0.5, r.int(0, 3));
    if (s.teams.length && r.chance(0.6)) r.pick(s.teams).alloc.push({ target: { kind: "contract", id: c.id }, share: 0.5 });
  }
  for (const t of s.teams) if (r.chance(0.3)) t.members = t.members.slice(0, 1);
  for (const o of s.orgs ?? []) o.director = r.pick(s.people).id;
  // open questions, some about people who have gone
  const who = () => (r.chance(0.4) ? "gone" : r.pick(s.people).id),
    team = () => (r.chance(0.4) ? "gone" : (r.pick(s.teams)?.id ?? "gone"));
  const acts = [
    ...["retain", "promote", "poach", "keepIntern", "refusePromo", "raise"].map((t) => () => ({ t, id: who() })),
    () => ({ t: "hire", job: r.pick(s.jobs)?.id ?? "gone", app: "gone" }),
    () => ({ t: "hireInbound", id: "gone" }),
    () => ({ t: "approveHeadcount", team: team(), role: r.pick(ROLES).id }),
    () => ({ t: "createTeamFor", from: team(), people: [who(), who()] }),
    () => ({ t: "moveMember", person: who(), team: team() }),
    () => ({ t: "termSheet" }),
    () => ({ t: "letOffice", id: r.pick(s.offices)?.id ?? "gone" }),
    () => ({ t: "noop" }),
  ];
  for (let i = r.int(0, 20); i > 0; i--)
    s.feed.push({
      id: `z${i}`,
      day: ago(60),
      type: "decision",
      title: r.pick(["A question", `Annual pay review ${dateOf(s).getFullYear() - r.int(0, 1)}`]),
      text: "",
      choices: Array.from({ length: r.int(1, 3) }, () => ({ label: "Yes", action: r.pick(acts)() as never })),
      done: maybe(0.1, true),
    });
}

/** the day job, offers from rivals, holidays, freelancers and interns, and the days some of them happen on */
export function scrambleStaff(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 49_979_687 + 5);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const on = () => maybe(0.6, true);
  const until = (ok: (d: Date) => boolean) => {
    while (!ok(dateOf(s))) s.day++;
  };
  s.day += r.int(0, 400);
  if (r.chance(0.7)) {
    if (step === 13 || step === 14) until((d) => d.getMonth() === 0 && d.getDate() === 15);
    if (step === 15) while (s.day % 30 !== 21) s.day++;
    if (step === 21) until((d) => (r.chance(0.01) ? d.getDay() === 3 : d.getMonth() === 0 && d.getDate() === 1));
  }
  const day = s.day,
    y = dateOf(s).getFullYear(),
    ago = (n: number) => day - r.int(0, n);
  s.delegate = { ...s.delegate, payreview: on(), vacation: r.chance(0.5), employment: on(), retention: on() };
  s.review = maybe(0.5, { y: y - r.int(0, 2), budget: 3, day: maybe(0.7, ago(500)) });
  s.top100 = maybe(0.4, y - r.int(0, 1));
  s.saleCoAt = maybe(0.6, day + r.int(-1, 1));
  s.saleCo = maybe(0.5, { price: 9e6, by: "A larger rival", until: day + r.int(-1, 1) });
  s.lastPost = maybe(0.3, r.int(1, 90) * 1e5);
  s.cap = maybe(0.7, [{ n: "You", pct: r.range(20, 100), color: "#000" }]);
  s.vacNudged = maybe(0.5, true);
  s.meSeat = r.pick([undefined, null, "exec", "eng", "people", "coo", "product"]);
  s.myRoles = r.pick([undefined, [], [{ day: 1, title: "CEO" }], [{ day: 1, title: "Founder & CTO" }]]);
  s.regDay = r.pick([null, day, ago(900)]);
  s.eres = maybe(0.6, { applied: 1, ready: day + r.int(-1, 1), told: maybe(0.3, true) });
  if (s.company && r.chance(0.6)) {
    s.company.cc = "EE";
    s.company.regDay = day - r.pick([365, 730, 100]);
  }
  for (const x of s.rivals ?? []) {
    if (r.chance(0.3)) x.founder = undefined;
    else if (x.founder) x.founder.cc = r.pick(CITIES).cc;
    x.users = r.pick([200, 40_000, 9e6]);
    x.hist = maybe(0.6, [
      [day - 500, 100],
      [ago(364), r.int(100, 9e6)],
    ]);
  }
  // a job elsewhere, now and then with the last day set
  const client = r.pick(Object.keys(s.clients)) ?? "Nordic Bank";
  s.employment =
    maybe(0.8, {
      client,
      salary: r.int(10, 80) * 100,
      since: ago(900),
      sideShare: 0.2,
      raiseAt: day + r.int(-1, 1),
      reviews: maybe(0.5, 2),
      accrued: r.pick([0, r.range(0, 3_000)]),
      leaving: maybe(0.7, day + r.int(-1, 1)),
    }) ?? null;
  s.jobOffer = maybe(0.6, { id: "o1", client, ctype: "Bank", salary: 2_000, expires: day + r.int(-2, 1), sideShare: 0.2 }) ?? null;
  s.cv = (maybe(0.8, [{ company: client, ctype: "Bank", from: 1, to: r.pick([null, 5]), roles: [{ day: 1, title: "Developer" }] }]) ??
    []) as typeof s.cv;
  s.paccts = maybe(0.7, [{ id: "p1", bank: "b", cc: "ES", bal: 10, tx: [] }]);
  s.route = maybe(0.7, { pay: r.pick(["p1", "gone"]) });
  // sometimes most of a team is away at once, and sometimes the company is one of the largest in the world
  const away = r.chance(0.3);
  if (r.chance(0.3)) for (const m of s.monthly) m.rev = r.range(1e7, 9e9);
  for (const p of s.people) {
    p.vacUsed = maybe(0.9, r.int(0, 20));
    p.vac = maybe(away ? 0.6 : 0.2, { from: ago(5), to: day + r.int(-1, away ? 60 : 30), days: 5 });
    p.vacReq = maybe(0.2, { from: day + r.int(-1, 20), days: 5 });
    if (p.founder) continue;
    p.eng = r.pick([undefined, "employee", "freelance", "contractor", "eor"] as const);
    p.until = maybe(0.5, day + r.pick([30, 7, 12]));
    p.hired = ago(4_500);
    p.poach = maybe(0.15, { sal: Math.round(p.salary * r.range(1, 1.5)), by: "Nubetec", until: day + r.int(-1, 5) });
    if (p.internUntil != null || r.chance(0.05)) {
      p.internUntil = day + r.int(-3, 1);
      p.internAsk = maybe(0.5, ago(20));
      p.potential = maybe(0.7, r.range(0.5, 2.5));
    }
    if (r.chance(0.6)) p.notice = undefined;
    // pay near the market, so every part of the range is used
    if (r.chance(0.7)) p.salary = Math.round((marketRole(s, payWhere(s, p), p.role, p.level) * r.range(0.7, 1.4)) / 50) * 50;
  }
  for (const k of ["vacation", "payReview", "poach"])
    if (r.chance(0.5))
      s.feed.push({
        id: `y${k}`,
        day: ago(20),
        type: "decision",
        title: "A question",
        text: "",
        choices: [{ label: "Yes", action: { t: k, id: r.pick(s.people).id } as never }],
      });
}

/** Client work: offers, jobs and invoices at every stage, the rules for them, former staff, and people in Russia. */
export function scrambleClients(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 67_867_967 + 9);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const sample = <T>(all: readonly T[], n: number): T[] => {
    const left = all.slice();
    return Array.from({ length: Math.min(n, left.length) }, () => left.splice(r.int(0, left.length - 1), 1)[0]);
  };
  if (step === 22 && r.chance(0.7)) s.day += 7 - (s.day % 7);
  if ((step === 26 && r.chance(0.8)) || (step === 30 && r.chance(0.5))) while (dateOf(s).getDate() !== 1) s.day++;
  if (step === 28 && r.chance(0.8)) {
    const month = r.pick([2, 9]);
    while (dateOf(s).getFullYear() < 2022) s.day += 300;
    while (dateOf(s).getFullYear() > 2022) s.day -= 300;
    while (dateOf(s).getMonth() < month) s.day++;
    while (dateOf(s).getMonth() > month) s.day--;
    s.day += (month === 2 ? 24 : 1) - dateOf(s).getDate();
  }
  if (step === 31 || step === 32) {
    if (r.chance(0.85)) while (s.day % 7 !== r.pick([1, 4])) s.day++;
  }
  const day = s.day,
    ago = (n: number) => day - r.int(0, n);
  s.seed = r.int(0, 1e6);
  if (r.chance(0.7)) s.company ??= { form: "sl", name: "Co", founded: 1, regDay: 1 } as unknown as GameState["company"];
  if (r.chance(0.8)) s.employment = null;
  if (r.chance(0.6)) s.jobOffer = null;
  s.cash = r.pick([10, 5e4, 5e6]);
  s.bank = r.chance(0.5);
  s.referral = r.chance(0.3);
  s.itAcc = maybe(0.3, 100) as typeof s.itAcc;
  s.diia = maybe(0.5, 100) as typeof s.diia;
  s.today.finance = r.pick([0, 0.5, 3]);
  s.sched = { ...s.sched, days: r.pick(["wk", "six", "all"] as const) };
  if (step === 22 && r.chance(0.5)) {
    s.people = s.people.filter((p) => p.founder);
    s.people[0].sk = s.people[0].sk.map(() => r.int(5, 100)) as (typeof s.people)[number]["sk"];
  }
  // many small jobs at once: a client's job offer is rare
  if (step === 22 && s.people.length === 1)
    for (let i = 0; i < 30; i++) s.contracts.push({ ...structuredClone(r.pick(s.contracts)), id: `n${i}` });
  const kinds: TaskKind[] = ["Backend", "Frontend", "Design", "QA", "Ops", "Mobile", "Bugfix", "Refactor"];
  const types = ["law firm", "bank", "bakery", "startup"];
  const names = ["Banca Litoral", "Forn Puig", "bank", "Nordic Bank", "Ñandú & Co", "Tienda Sol"];
  const clauses = () => maybe(0.5, { late: maybe(0.5, true), keep: maybe(0.5, true) });
  const now = (kind: string) => ({ by: "p1", byName: "Ana Ruiz", byRole: "CFO", auto: true, kind });
  for (const name of names) {
    if (r.chance(0.2)) {
      delete s.clients[name];
      continue;
    }
    s.clients[name] = {
      name,
      type: r.pick(types),
      big: r.chance(0.4),
      gigs: r.int(0, 6),
      paid: r.int(0, 9_000),
      days: r.int(0, 90),
      onTime: 1,
      late: 1,
      latePay: 0,
      sat: r.int(0, 100),
      since: ago(400),
      last: ago(90),
      lastOffer: ago(90),
      asked: ago(90),
      courted: -1,
      unpaid: maybe(0.3, r.int(0, 2)),
      dunning: maybe(
        0.5,
        Array.from({ length: r.pick([1, 3, 120]) }, (_, i) => ({
          id: `d${i}`,
          day: ago(60),
          invId: `i${i % 9}`,
          ...now(r.pick(["letter", "court", "agency"])),
        })) as never,
      ),
    };
  }
  // jobs: some done, some about to be, some far too late
  for (const c of s.contracts) {
    c.client = r.pick(names);
    s.clients[c.client] ??= { ...s.clients[Object.keys(s.clients)[0]], name: c.client, sat: 80, gigs: 3 };
    c.kind = r.pick(["gig", "project"]);
    c.title = r.pick(["A website", `Shop of ${c.client}`]);
    c.big = maybe(0.7, r.chance(0.5));
    c.tech = r.pick([null, "PHP", "Java"]);
    c.pay = r.pick([400, 2_500, 40_000]);
    c.dep = r.pick([0, 0.5]);
    c.paidDep = Math.round(c.pay * c.dep);
    c.net = r.pick([0, 15, 60]);
    c.cl = clauses();
    c.dl = r.int(1, 60);
    c.start = day - r.pick([c.dl + 1, c.dl + 12, r.int(1, 120), 4]);
    c.auto = maybe(0.3, true);
    c.sub = maybe(0.2, "s1");
    c.lateWarned = maybe(0.2, 5);
    c.pace = maybe(0.6, r.range(0, 5));
    c.paceN = maybe(0.8, r.int(0, 6));
    c.doneY = maybe(0.7, 0);
    if (step === 22 && r.chance(0.5))
      for (const t of c.tasks) Object.assign(t, { done: t.total, who: sample(s.people, 3).map((p) => p.id) });
    if (r.chance(0.4))
      for (const p of s.people.slice(0, 5))
        p.activities = [...p.activities, { target: { kind: "contract", id: c.id }, label: "Work", share: 0.5 } as never];
  }
  if (step === 22)
    s.gigHist = Array.from({ length: r.pick([0, 599, 600]) }, () => ({ title: "Old", client: "X", pay: 1, late: false, day: 1, team: "" }));
  s.receivables = Array.from({ length: r.int(0, 25) }, (_, i) => {
    const due = day + r.pick([-1, 0, 3, -r.int(1, 200)]),
      stage = maybe(0.4, r.pick(["letter", "court", "agency"] as const));
    return {
      id: `i${i}`,
      client: r.pick(names),
      title: "A website",
      amt: r.pick([50, 900, 2_500, 30_000]),
      issued: due - 30,
      due,
      pays: r.chance(0.3) ? day : day + r.int(1, 30),
      bad: r.chance(0.3),
      note: r.pick(["A website", ""]),
      reminded: maybe(0.3, ago(20)),
      cl: clauses(),
      stage,
      resolve: stage && maybe(0.7, day + r.int(-1, 2)),
      win: stage && r.chance(0.5),
      extra: stage && r.pick([undefined, 0, 45]),
      sub: maybe(0.2, "s1"),
    };
  });
  s.collections = maybe(0.8, {
    enabled: maybe(0.8, r.chance(0.9)),
    remindAfter: maybe(0.8, r.int(0, 20)),
    demandAfter: maybe(0.8, r.pick([0, 3, 14])),
    escalateAfter: maybe(0.8, r.pick([0, 10, 40])),
    escalateTo: r.pick([undefined, "court", "agency"]),
    minAmount: maybe(0.7, r.pick([0, 100, 1_000])),
    writeOffAfter: maybe(0.7, r.pick([0, 20, 100])),
  });
  // the teams that sell, and what they are offered
  const others = s.people.filter((p) => !p.founder);
  for (const [role, n] of [
    ["sales", 3],
    ["accountant", 2],
    ["lawyer", 1],
  ] as const)
    if (r.chance(0.7) && ROLES.some((x) => x.id === role))
      for (const p of sample(others, r.int(1, n))) Object.assign(p, { role, skills: undefined });
  const sub = s.subs![0];
  Object.assign(sub, {
    kind: r.pick(["outsourcing", "outsourcing", "staffing"]),
    cc: maybe(0.6, r.pick(CITIES).cc),
    city: maybe(0.6, r.pick(CITIES).id),
    since: ago(900),
    auto: maybe(0.3, false),
    md: maybe(0.5, r.pick(s.people).id),
    acct: maybe(0.6, r.range(-1e4, 1e5)),
    earnedRev: maybe(0.6, 9_000),
    revLog: maybe(0.6, [
      { d: day - 900, amt: 5 },
      { d: day - 300, amt: 700 },
    ]),
    costLog: maybe(0.6, [
      { d: day - 500, amt: 5, heads: 1 },
      { d: day - 30, amt: 4_000, heads: 2 },
    ]),
  });
  for (const t of s.teams) {
    t.sub = maybe(0.35, "s1");
    t.focus = maybe(0.6, "clients" as const);
    t.jobShare = maybe(0.5, r.range(0.1, 0.9));
    if (r.chance(0.5))
      t.alloc = t.alloc.filter((a) => a.target.kind !== "contract").map((a) => ({ ...a, share: r.chance(0.3) ? 0 : a.share }));
  }
  s.autoClients = maybe(0.85, {
    on: r.chance(0.95),
    minDay: r.pick([0, 50]),
    maxJobs: r.int(0, 6),
    neg: maybe(0.3, { price: true, time: r.chance(0.5), pay: true }),
  });
  s.clientPolicy = maybe(0.6, {
    maxJobs: maybe(0.5, r.int(0, 9)),
    maxShare: maybe(0.5, r.range(0.2, 1.1)),
    minDay: maybe(0.5, r.pick([0, 90, 300])),
    minDays: maybe(0.3, 2),
    maxDays: maybe(0.3, r.pick([0, 60])),
    risk: maybe(0.7, r.pick(["strict", "balanced", "bold"] as const)),
    neg: maybe(0.4, { price: maybe(0.7, true), time: maybe(0.7, r.chance(0.6)), pay: maybe(0.7, r.chance(0.8)) }),
    teams: maybe(0.3, [r.pick(s.teams)?.id ?? "gone", "gone"]),
    spread: maybe(0.5, r.pick(["fill", "even"] as const)),
  });
  s.offers = Array.from({ length: r.int(0, 14) }, (_, i) => {
    const d = r.pick([2, 5, 12, 40]),
      pay = Math.round((d * dayRate(dateOf(s).getFullYear()) * r.range(0.5, 2.5)) / 10) * 10,
      mix = sample(kinds, r.int(1, 3));
    return {
      id: `o${i}`,
      key: "k",
      client: r.pick([...names, "Someone New"]),
      ctype: r.pick(types),
      big: r.chance(0.3),
      kind: r.pick(["gig", "project"] as const),
      title: "A website",
      desc: "",
      d,
      need: r.int(0, 60),
      tech: r.pick([null, "PHP", "Linux", "Java"]),
      mix: Object.fromEntries(mix.map((k) => [k, Math.round(100 / mix.length) / 100])),
      pay,
      res: pay * r.range(0.95, 1.5),
      patience: r.range(0, 1),
      exp: day + r.int(1, 9),
      dl: Math.ceil(d * r.range(0.3, 4)),
      dep: r.pick([0, 0, 0.25, 0.5]),
      net: r.pick([0, 15, 60]),
      rep: 1,
      arr: day,
      replies: [],
      neg: { p: maybe(0.2, true), t: maybe(0.2, true), d: maybe(0.2, true), n: maybe(0.2, true) },
      skip: maybe(0.1, true),
      cl: clauses(),
    } as unknown as GameState["offers"][number];
  });
  s.termSheet = maybe(0.7, { k: "seed", l: "Seed", by: "Ventura Capital", inv: 1, pre: 2, expires: day + r.int(-1, 1), countered: false });
  // people who left, and people in Russia
  s.exits = others.slice(0, 60).map((p, i) => ({
    d: ago(r.pick([200, 1_600])),
    id: r.chance(0.2) ? p.id : `x${i}`,
    name: p.name,
    role: p.role,
    level: p.level,
    days: 300,
    kind: r.pick(["resigned", "poached", "contract ended", "let go", "probation"] as const),
    to: maybe(0.5, "Nubetec"),
    reasons: maybe(0.6, [{ k: r.pick(["Low pay", "Morale"]), v: r.pick([10, 40]) }]),
    pay: 0,
    morale: r.int(10, 100),
    snap: maybe(0.9, structuredClone(p)),
    back: maybe(0.1, day),
  })) as typeof s.exits;
  if (step === 31 || step === 32) {
    const ccs = [
      "ES",
      "DE",
      "FR",
      "PL",
      "RO",
      "HR",
      "BG",
      "UA",
      "IN",
      "BR",
      "US",
      "GB",
      "CH",
      "NO",
      "IE",
      "CZ",
      "LV",
      "RU",
      "AL",
      "NL",
      "DK",
    ];
    const cc = () => r.pick(ccs);
    s.rep = r.pick([0, 40, 100]);
    s.bank = r.chance(0.9);
    if (r.chance(0.85)) s.employment = null;
    if (s.company) s.company = { ...s.company, form: r.chance(0.95) ? "llc" : "sole" };
    for (const o of s.offices) {
      if (r.chance(0.6)) o.city = r.pick(CITIES).id;
      if (r.chance(0.6)) o.desks = r.int(0, s.people.length * 2);
      o.renoUntil = maybe(0.2, day + 9);
      o.sublet = r.chance(0.2) ? { who: "Tenant", desks: r.int(1, 3), rent: 500, until: day + 90, whole: maybe(0.4, true) } : undefined;
    }
    s.delegate = { ...s.delegate, hiring: r.chance(0.6), employment: r.chance(0.6) };
    s.hiringPrefs = maybe(0.5, { prefer: maybe(0.4, [cc(), "x"]), avoid: maybe(0.6, [cc(), cc()]) }) as typeof s.hiringPrefs;
    s.jobClauses = maybe(0.5, { nc: r.pick([0, 6, 12]), ip: r.chance(0.5), conf: r.chance(0.5) });
    s.eorAcc = maybe(0.5, { meridian: { since: 1, plan: r.pick(["annual", "monthly"] as const) } }) as typeof s.eorAcc;
    s.entities = maybe(
      0.6,
      [cc(), cc(), cc()].map((c) => ({ cc: c, kind: "sub" as const, opened: 1, ready: day + r.pick([-5, 5]) })),
    );
    const roles = [
      "backend",
      "frontend",
      "fullstack",
      "mobile",
      "ops",
      "sre",
      "qa",
      "designer",
      "support",
      "pm",
      "dba",
      "security",
      "recruiter",
      "coo",
      "sales",
      "lawyer",
    ] as const;
    const langs = Object.keys(TECH);
    // what each role's own people can do, so a post often finds somebody who fits
    const app = (id: string) => {
      const techs = sample(langs, r.int(0, 3));
      return {
        id,
        name: `${r.pick(["Ana", "Tom", "Olga", "Piotr"])} ${id}`,
        cc: cc(),
        sk: [0, 1, 2, 3].map(() => r.int(5, 99)) as (typeof s.people)[number]["sk"],
        techs,
        tp: maybe(0.7, Object.fromEntries(techs.map((t) => [t, r.int(10, 95)]))),
        ask: r.int(5, 60) * 50,
        iv: r.chance(0.4),
        signal: maybe(0.4, 1.1),
        potential: maybe(0.3, 1.2),
        trait: r.pick(["Ambitious", "Eager", "Calm"]),
        lead: maybe(0.8, r.int(1, 95)),
        cmp: maybe(0.8, r.range(0.85, 1.3)),
        counter: maybe(0.2, r.int(10, 60) * 50),
        flagged: maybe(0.2, true),
        pref: maybe(0.8, r.pick(["onsite", "hybrid", "remote"] as const)),
        sex: maybe(0.7, "f" as const),
      };
    };
    const mode = () => r.pick(["onsite", "hybrid", "remote"] as const);
    const bosses = s.people.filter((p) => !p.founder);
    s.jobs = Array.from({ length: r.int(1, 6) }, (_, i) => {
      const mgr = maybe(0.2, true),
        remote = mode();
      return {
        id: `j${i}`,
        role: r.pick(roles),
        lvl: mgr ? r.int(3, 7) : r.int(0, 5),
        mgr,
        sal: r.int(20, 160) * 50,
        remote,
        lang: r.chance(0.5) ? r.pick(langs) : "",
        chan: r.pick(["board", "community", "recruiter", "inhouse"]),
        team: r.chance(0.9) ? r.pick(s.teams).id : "gone",
        office: maybe(0.5, r.chance(0.9) && s.offices.length ? r.pick(s.offices).id : "gone"),
        from: maybe(0.3, cc()),
        count: maybe(0.4, r.int(2, 4)),
        posted: ago(60),
        rec: maybe(0.2, r.pick(s.people).id),
        apps: Array.from({ length: r.int(0, 8) }, (_, k) => app(`a${i}x${k}`)),
        brief: maybe(0.75, {
          minSk: r.int(5, 70),
          maxSal: r.int(30, 200) * 50,
          day: ago(90),
          modes: maybe(0.7, [
            remote,
            ...sample(
              (["onsite", "hybrid", "remote"] as const).filter((m) => m !== remote),
              r.int(0, 2),
            ),
          ]),
          by: maybe(0.4, bosses.length ? r.pick(bosses).id : "gone"),
          told: maybe(0.2, true),
          held: maybe(0.2, true),
        }),
      };
    }) as typeof s.jobs;
    const lines = Object.fromEntries(s.teams.filter(() => r.chance(0.5)).map((t) => [`team:${t.id}`, r.pick([0, 1e5, 1e7])]));
    s.budget = maybe(0.6, { y: dateOf(s).getFullYear(), lines, day: 1 }) as typeof s.budget;
    for (const t of s.teams)
      if (r.chance(0.5))
        Object.assign(t, {
          name: r.pick(["Product 2", "Zed support 3", "Zed squad", "Finance", "Mine 4", "Support"]),
          userNamed: maybe(0.2, true),
        });
    if (step === 32) {
      const n = r.pick([0, 0, 2, 6]);
      s.inbound = Array.from({ length: n }, (_, i) => ({
        ...app(`w${i}`),
        role: r.pick(roles),
        intern: false,
        exp: day + r.pick([-1, 9]),
        arr: 1,
        note: "",
      }));
    }
  }
  if (step === 29 || step === 30) {
    s.today = { ...s.today, bizdev: r.pick([0, 1, 6]), brand: r.pick([0, 2]) };
    s.prospectUntil = day + r.pick([-1, 5]);
    s.offers = s.offers.slice(0, r.int(0, 4));
    if (r.chance(0.6)) for (const o of s.offices) o.city = r.pick(CITIES).id;
  }
  if (step === 30) {
    const roles = ["backend", "frontend", "fullstack", "designer", "ops", "qa", "mobile"] as const;
    const crew = s.teams.filter((t) => t.sub === "s1").flatMap((t) => t.members);
    for (const p of s.people)
      if (crew.includes(p.id) && !p.founder)
        Object.assign(p, { role: r.pick(roles), skills: undefined, notice: undefined, service: maybe(0.03, 5) });
    const terms = () => ({
      client: r.pick(names),
      ctype: "bank",
      big: r.chance(0.3),
      role: r.pick(roles),
      need: r.int(15, 90),
      rate: r.int(80, 700),
      term: r.pick([3, 6, 9, 12]),
    });
    const deal = (id: string) => {
      const people = r.chance(0.8) ? sample(crew, r.int(0, 3)) : ["gone"];
      return {
        id,
        ...terms(),
        seats: people.length + r.int(0, 2),
        start: ago(300),
        end: day + r.pick([-1, 0, 40, 200]),
        people,
        sat: r.int(0, 100),
        days: r.int(0, 60),
        billed: 0,
        empty: maybe(0.4, day - r.pick([3, 30])),
        renewals: maybe(0.4, 1),
      };
    };
    Object.assign(sub, {
      kind: "outsourcing",
      stance: maybe(0.6, r.pick(["value", "market", "premium"] as const)),
      rep: maybe(0.6, r.int(0, 100)),
      sales: maybe(0.5, r.range(0, 5)),
      deals: maybe(
        0.9,
        Array.from({ length: r.int(0, 5) }, (_, i) => deal(`g${i}`)),
      ),
      requests: maybe(
        0.8,
        Array.from({ length: r.int(0, 5) }, (_, i) => ({ id: `q${i}`, ...terms(), seats: r.int(1, 4), arr: day, exp: day + r.int(0, 9) })),
      ),
      util: maybe(0.7, { b: 3.5, c: r.pick([0, 9]), log: Array.from({ length: r.pick([1, 24]) }, () => ({ d: 1, b: 1, c: 2 })) }),
      staffLog: maybe(0.5, [
        { d: day - 900, amt: 1 },
        { d: day - 30, amt: 2 },
      ]),
    });
    for (const p of s.people)
      if (r.chance(0.2)) p.activities = p.activities.map((a) => ({ ...a, detail: { ...a.detail, kind: "bizdev" } as never }));
  }
  if (step === 26) s.inbound = s.inbound.slice(0, r.pick([0, 3, 7]));
  if (step === 28)
    for (const p of others) {
      p.mode = "remote";
      p.cc = r.pick(["RU", "RU", "ES"]);
      p.sex = r.pick([undefined, "m", "f"]);
      p.service = maybe(0.05, ago(90));
    }
}
