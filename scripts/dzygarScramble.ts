import { proposals, strategyOf, refreshPlans } from "../src/testPlay";
// [#321] Turns a normal game into an unusual but valid one, the same way for the same seed, so the fuzz test
// (scripts/dzygarFuzz.ts) reaches rules an ordinary company rarely does.
import type { GameState } from "../src/engine";
import { AGENCIES } from "../src/engine/agents";
import { dateOf, daysBetween } from "../src/engine/core";
import { CATS, MODELS, type CategoryId } from "../src/engine/data/categories";
import { INDUSTRY, type IndustryId } from "../src/engine/data/industries";
import { GEAR, PERKS } from "../src/engine/data/gear";
import type { Okr, OkrKind } from "../src/engine/exec";
import { ask } from "../src/engine/ask";
import { CANDIDATES } from "../src/engine/data/permits";
import { teamAsks } from "../src/engine/teamPage";
import { feedMsg, type FeedText } from "../src/i18n/messages";
import { workPlace } from "../src/engine/people";
import { probation } from "../src/engine/data/probation";
import { staffRow } from "../src/engine/people";
import { dayRate } from "../src/engine/data/gigs";
import { CARS, HOMES } from "../src/engine/data/life";
import { CITIES } from "../src/engine/data/offices";
import { ROLES, topRole } from "../src/engine/data/people";
import { STACKS, TECH, type StackGroup } from "../src/engine/data/tech";
import { BANKS } from "../src/engine/data/banks";
import { FILING, filingOf } from "../src/engine/data/gestorias";
import { NEWS } from "../src/engine/macro";
import { stocks } from "../src/engine/market";
import { TECHS } from "../src/engine/research";
import { Rng } from "../src/engine/rng";
import type { Property } from "../src/engine/property";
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
    if (r.chance(0.6)) p.role = r.pick(ROLES.filter((x) => x.id !== "founder" && (i < 30 || !topRole(x.id)))).id;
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
      ? [
          {
            id: "o1",
            name: "Platform",
            duty: "build",
            teams: [s.teams[1].id],
            scope: "all",
            manualProducts: r.pick([undefined, true, false]),
            director: r.pick(s.people).id,
          },
        ]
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
    if (r.chance(0.3)) p.kept = { n: p.paying * r.range(0, 1.2), price: p.price * r.range(0.3, 1) };
    if (r.chance(0.7)) p.mkt = r.range(0.5, 1.5);
    if (r.chance(0.2)) p.ease = r.range(0.5, 2);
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
  for (const o of s.orgs ?? []) {
    if (r.chance(0.5)) o.scope = s.products.filter(() => r.chance(0.6)).map((p) => p.id);
    if (r.chance(0.5)) o.manualProducts = r.chance(0.5);
  }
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
    p.hired = r.chance(0.3) ? day - Math.round(probation(workPlace(s, p).cc) * 30.4) + 10 : ago(9_000);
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
    if (r.chance(0.7)) p.salary = Math.round((staffRow(s, p.id).market * r.range(0.7, 1.4)) / 50) * 50;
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
    s.clients[c.client] ??= {
      ...(s.clients[Object.keys(s.clients)[0]] ?? {
        type: "Bank",
        big: false,
        paid: 0,
        days: 0,
        onTime: 0,
        late: 0,
        latePay: 0,
        since: 0,
        last: 0,
        lastOffer: 0,
        asked: 0,
        courted: 0,
      }),
      name: c.client,
      sat: 80,
      gigs: 3,
    };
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
/** the end of the month, rivals, insolvency and working unregistered */
export function scrambleMonth(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 49_979_687 + 11);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const to = (month: number, date: number) => {
    while (dateOf(s).getMonth() !== month || dateOf(s).getDate() !== date) s.day++;
  };
  /** starts the game's random numbers where the first one is that small: rare things happen now */
  const lucky = (below: number) => {
    for (let k = seed * 1_000; ; k++) {
      const x = new Rng(k);
      const start = [...x.s] as GameState["rng"];
      if (x.next() < below) {
        s.rng = start;
        return;
      }
    }
  };
  const staff = s.people.filter((p) => !p.founder);
  if (step === 34) {
    while (dateOf(s).getFullYear() < 2022) s.day += 300;
    s.day += r.int(0, 900);
    for (const p of staff)
      Object.assign(p, { mode: "remote", cc: r.pick(["UA", "UA", "UA", "ES"]), sex: r.pick([undefined, "m", "f"]), service: undefined });
  }
  if (step === 35) {
    if (r.chance(0.6)) to(0, 1);
    else while (dateOf(s).getDate() !== 1) s.day++;
  }
  if (step === 36) {
    if (r.chance(0.4)) to(0, 2);
    else {
      const [day] = r.pick(NEWS.filter(([d]) => d > "1999-02"));
      s.day += Math.round((Date.parse(day) - Date.parse(dateOf(s).toISOString().slice(0, 10))) / 864e5);
      if (s.day < 0) s.day = 400;
    }
  }
  if (step === 40 && r.chance(0.95)) while (dateOf(s).getDate() !== 1) s.day++;
  if (step === 39) s.day += r.pick([0, 0, 4_000, 8_000]);
  const day = s.day,
    y = dateOf(s).getFullYear(),
    ago = (n: number) => day - r.int(0, n);
  const none = step === 33 || step === 42 ? 0.9 : 0.03;
  if (r.chance(none)) s.company = null;
  else
    s.company = {
      name: "Nimbus",
      founded: 1,
      regDay: 1,
      ...s.company,
      form: r.pick(["llc", "llc", "llc", "corp", "sole"]),
    } as GameState["company"];
  if (s.company && r.chance(0.3)) s.company.cc = r.pick(["ES", "EE", "DE", "GB", "US"]);
  s.cash = r.pick([0, 12.5, 4e4, -8_000, -250_000]);
  for (const o of s.offices) if (r.chance(0.5)) o.city = r.pick(CITIES).id;
  s.home = { ...s.home, city: r.pick(CITIES).id };
  s.loans = Array.from({ length: r.int(0, 4) }, (_, i) => ({
    id: `ln${i}`,
    lid: r.pick(["med", "coop", "pers", "card", "online", "gov", "other"]),
    lender: "Banco",
    kind: "Business loan",
    P: 9_000,
    bal: r.pick([0, 850.5, 12_000]),
    apr: 5,
    term: 24,
    left: 9,
    grace: 0,
    pmt: 400,
    start: 1,
    missed: 0,
    guar: maybe(0.5, r.pick(["None", "Personal guarantee", "You are personally liable"])),
  })) as unknown as GameState["loans"];
  if (step === 35) {
    if (r.chance(0.3)) for (const o of s.offices) o.city = r.pick(CITIES.filter((c) => c.cc === "EE" || c.cc === "LV")).id;
    const month = (i: number, extra: number) => {
      const d = new Date(y, dateOf(s).getMonth() - i, 0);
      const label = `${d.toLocaleString("en-US", { month: "short" })} ${d.getFullYear()}`;
      const rev = r.int(0, 60_000),
        cost = r.int(0, 45_000);
      return {
        label,
        rev,
        cost,
        books: { rev: { "Subscriptions|A": rev }, exp: { "Taxes|Corporate tax": extra }, capex: 0, fin: 0, days: 30 },
      };
    };
    s.monthly = Array.from({ length: r.pick([5, 14, 240]) }, (_, i) => month(i + 1, r.pick([0, 700]))).reverse() as GameState["monthly"];
    s.taxLoss = maybe(0.5, r.pick([0, 9_000, 2e6]));
    s.profitYears = maybe(0.6, r.int(0, 3));
    s.books.rev = { ...s.books.rev, "Subscriptions|Zed": 900.25, "Employment|Job": 1_200, "Office|Sublet x": 300, "Office|Other": 1 };
    s.books.exp = {
      ...s.books.exp,
      "Salaries|Team": 9_000,
      "Salaries|Severance": 50,
      "Living costs|Food": 80,
      "Office|Rent": 700,
      "Taxes|Social security (RETA)": 250,
    };
  }
  if (step === 37)
    for (const p of s.products) {
      p.closing = maybe(0.1, day + 9);
      p.idleWarn = maybe(0.4, ago(200));
      p.stage = r.pick(["dev", "live", "live", "beta"]);
      if (r.chance(0.4)) for (const t of s.teams) t.alloc = t.alloc.filter((a) => (a.target as { id?: string }).id !== p.id);
      if (r.chance(0.3))
        for (const t of s.teams)
          if (t.alloc.some((a) => (a.target as { id?: string }).id === p.id)) t.members = t.members.slice(0, r.int(0, 2));
      for (const t of p.tasks ?? []) t.kind = r.pick(KINDS);
      const g = r.pick(["db", "backend", "host"] as const);
      p.mig = maybe(0.7, {
        g,
        to: r.chance(0.9) ? r.pick(STACKS[g]).v : "gone",
        start: ago(200),
        moved: maybe(0.6, ago(60)),
        warned: maybe(0.3, ago(200)),
        tasks: KINDS.map((kind, i) => ({ id: `m${i}`, kind, total: 5, done: r.pick([0, 5]), who: [] })),
      }) as typeof p.mig;
    }
  if (step === 37 && r.chance(0.6)) for (const p of staff) p.sk = p.sk.map(() => r.int(1, 14)) as typeof p.sk;
  if (step === 38 || step === 44) {
    for (const o of s.offices) {
      if (r.chance(0.7)) o.desks = r.int(0, Math.ceil(s.people.length * 1.6));
      o.renoUntil = maybe(0.1, day + 9);
      o.sublet = r.chance(0.15) ? { who: "Tenant", desks: 1, rent: 500, until: day + 90, whole: maybe(0.5, true) } : undefined;
      o.since = ago(300);
    }
    for (const p of staff)
      if (r.chance(0.3)) Object.assign(p, { mode: r.pick(["onsite", "hybrid", "remote", undefined]), city: maybe(0.4, r.pick(CITIES).id) });
  }
  if (step === 38) {
    const f = s.feed[0]?.id;
    s.relocHolds = Array.from({ length: r.int(1, 7) }, (_, i) => ({
      id: `rh${i}`,
      pid: r.chance(0.9) ? r.pick(s.people).id : "gone",
      office: r.chance(0.9) && s.offices.length ? r.pick(s.offices).id : "gone",
      salary: r.int(900, 6_000),
      since: ago(200),
      until: day + r.int(-3, 6),
      permit: false,
      feedId: maybe(0.5, r.chance(0.8) ? f : "gone"),
    }));
  }
  if (step === 39) {
    for (const p of s.products)
      Object.assign(p, {
        users: r.pick([400, 12_000.5, 90_000, 5e6]),
        secAvg: maybe(0.7, r.range(0, 1)),
        stage: r.pick(["live", "live", "dev"]),
      });
    if (r.chance(0.9)) lucky(0.013);
  }
  if (step === 40) {
    s.peopleOpsMonth = maybe(0.1, `${y}-${String(dateOf(s).getMonth() + 1).padStart(2, "0")}`);
    for (const p of staff)
      Object.assign(p, {
        morale: r.int(1, 100),
        salary: Math.round(p.salary * r.range(0.4, 1.6)),
        acquired: maybe(0.2, ago(900)),
        refused: maybe(0.2, ago(300)),
        readySince: maybe(0.3, ago(200)),
        fatigue: r.int(0, 100),
        notice: maybe(0.05, day + 9),
        mode: r.pick([undefined, "onsite", "hybrid", "remote"]),
      });
    if (r.chance(0.3)) for (const p of staff) if (p.role === "recruiter") p.role = "backend";
  }
  if (step === 41 || step === 46) {
    const cats = Object.keys(CATS) as CategoryId[];
    const mine = s.products.map((p) => p.cat);
    const make = (i: number): NonNullable<GameState["rivals"]>[number] => ({
      id: `rx${i}`,
      name: `Rivalia ${i}`,
      cat: r.chance(0.7) && mine.length ? r.pick(mine) : r.pick(cats),
      model: r.pick(["ads", "sub", "once", "freemium"] as const),
      since: ago(900),
      users: r.pick([0, 40, 9_000, 2e6]),
      rating: r.int(15, 48) / 10,
      price: r.int(40, 160) / 100,
      brand: r.int(30, 290) / 100,
      gone: maybe(0.15, ago(1_500)),
      hist: maybe(
        0.7,
        Array.from({ length: r.pick([1, 119, 120]) }, (_, k) => [k, 5] as [number, number]),
      ),
      founder: maybe(0.8, { name: "Ada Byrne", cc: "IE", style: r.pick(["defender", "prospector", "analyzer", "reactor"] as const) }),
      war: maybe(0.3, ago(300)),
      sued: maybe(0.2, ago(300)),
    });
    s.rivals = Array.from({ length: r.pick([2, 9, 30, 95]) }, (_, i) => make(i));
    for (const p of s.products) {
      p.users = r.pick([0, 900, 40_000, 3e6]);
      p.stage = r.pick(["live", "live", "live", "dev"]);
      p.bid = maybe(0.2, ago(500));
      p.sale = maybe(0.1, day + 9);
      p.closing = maybe(0.1, day + 9);
      p.price = r.pick([0, 4.99, 30]);
      if (r.chance(0.5)) p.revenue = r.int(0, 3e6);
    }
    if (r.chance(0.7)) for (const x of s.suits ?? []) x.done = 1;
    if (step === 46) lucky(r.pick([0.019, 0.03, 0.14]));
  }
  if (step === 42) {
    for (const o of s.offices) o.city = r.pick(CITIES).id;
    const cc = r.pick(["ES", "PL", "GB", "FR", "DE", "PT", "UA", "US", "AR", "NL", "IE"]);
    s.home = { ...s.home, city: r.pick(CITIES.filter((c) => c.cc === cc)).id };
    s.informal = {
      yr: r.chance(0.8) ? y : y - 1,
      inc: r.pick([500, 9_000, 80_000]),
      by: { Forn: r.pick([100, 4_000]), "Tienda Sol": 5_500, "online:Zed": r.pick([100, 2_500]) },
      owed: r.pick([0, 0.4, 7.35]),
      untaxed: r.pick([0, 900, 45_000]),
    };
    if (r.chance(0.5)) s.teams[0].name = "Just me";
    s.entities = maybe(0.5, s.entities ?? []);
    if (r.chance(0.85)) lucky(0.0002);
  }
  if (step === 43 || step === 47) {
    const names = ["Alba Soft", "Norte Data", "Lumen"];
    s.subs = [
      ...s.subs!,
      ...names.map(
        (name, i) =>
          ({
            id: `z${i}`,
            name,
            cc: maybe(0.7, "DE"),
            city: maybe(0.5, "ber"),
            what: maybe(0.7, "Billing software"),
            rev: r.pick([0, 90_000, 4e6]),
            margin: r.range(-0.3, 0.4),
            heads: 9,
            products: 1,
            since: ago(700),
            paid: 1e5,
            g: r.range(-0.4, 0.9),
            earned: maybe(0.5, 40),
            lean: maybe(0.4, 0.8),
          }) as Sub,
      ),
    ];
    if (s.world && r.chance(0.5)) s.world.drng = undefined;
    if (r.chance(0.1)) s.world = undefined;
    const own = s.subs[0];
    if (r.chance(0.5)) own.costLog = Array.from({ length: 24 }, (_, i) => ({ d: day - 30 * (24 - i) - 40, amt: 900 + i, heads: 2 }));
  }
  if (step === 44) {
    s.officeAdviceAt = maybe(0.3, ago(200));
    s.officeMarket = Array.from({ length: r.int(0, 9) }, (_, i) => ({
      id: `of${i}`,
      city: r.chance(0.4) && s.offices.length ? r.pick(s.offices).city : r.pick(CITIES).id,
      kind: r.pick(["office", "office", "cowork"]),
      name: `Building ${i}`,
      m2: 90,
      desks: r.pick([0, 6, 20, 90, 400]),
      cond: 80,
      rent: 900,
      price: r.pick([90_000, 90_000, 1_250_000]),
      expires: day + r.int(-1, 9),
    })) as GameState["officeMarket"];
    for (const [role, level] of [
      ["recruiter", 7],
      ["accountant", 7],
    ] as const)
      for (const p of staff.slice(r.int(0, 3), r.int(3, 9)))
        if (r.chance(0.4)) Object.assign(p, { role, skills: undefined, ...(r.chance(0.5) ? { track: "mgr", level } : {}) });
    s.jobs = Array.from({ length: r.int(0, 4) }, (_, i) => ({
      id: `jo${i}`,
      role: "backend",
      lvl: 1,
      sal: 2_000,
      remote: r.pick(["onsite", "hybrid", "remote"]),
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      office: maybe(0.5, s.offices.length ? r.pick(s.offices).id : "gone"),
      count: maybe(0.4, 3),
      posted: day,
      apps: [],
    })) as GameState["jobs"];
    const permit = { cc: "IN", dest: "ES", route: "x", routeName: "x", start: 1, ready: day + 60, refuse: 0, fee: 0, name: "Asha" };
    s.permits = maybe(0.6, [
      { id: "pm1", kind: "move", pid: r.pick(s.people).id, office: s.offices[0]?.id, ...permit },
      {
        id: "pm2",
        kind: "hire",
        hire: {
          src: "job",
          a: { id: "q", name: "Asha", cc: "IN", sk: [9, 9, 9, 9], techs: [], trait: "Calm", ask: 1_000, iv: true },
          role: "backend",
          sal: 1,
          mode: r.pick(["onsite", "hybrid", "remote"]),
          office: maybe(0.5, s.offices[0]?.id),
          team: "t0",
        },
        ...permit,
      },
    ]) as unknown as GameState["permits"];
  }
  if (step === 45 || step === 47) {
    s.insolv = maybe(0.8, { late: r.int(0, 3), deadline: maybe(0.6, r.pick([day - 3, day, day + 20])), since: maybe(0.6, ago(90)) });
    if (r.chance(0.6)) s.cash = r.pick([-300, -90_000.4]);
  }
  if (step === 47) {
    if (r.chance(0.8) && s.insolv) s.insolv.deadline = day;
    s.myRoles = r.pick([
      undefined,
      [],
      [
        { day: 40, title: "CEO" },
        { day: 90, title: "Founder" },
      ],
    ]);
    s.savings = r.pick([0, 5_000]);
    s.pastCos = maybe(0.4, [{ name: "Old", founded: 1, closed: 2, staff: 0, products: 0, debt: 0 }]) as GameState["pastCos"];
    if (r.chance(0.3))
      s.stock = {
        ex: "X",
        ticker: "NMB",
        shares: 1e6,
        price: 3,
        ipoDay: 1,
        ipoPrice: 2,
        lockUntil: 1,
        hist: [],
        div: 0,
        nextEarn: day + 9,
      } as unknown as GameState["stock"];
    s.maHistory = maybe(
      0.5,
      Array.from({ length: r.pick([2, 399]) }, (_, i) => ({ id: `h${i}`, day: 1, kind: "closed" })),
    ) as GameState["maHistory"];
    if (r.chance(0.3)) s.people = s.people.filter((p) => p.founder);
  }
  if (step === 48)
    s.entities = Array.from({ length: r.int(0, 4) }, () => ({
      cc: r.pick(["DE", "EE", "PL", "ZZ"]),
      kind: r.pick(["sub", "hq"]),
      opened: 1,
      ready: r.pick([day, day, day + 1]),
    }));
  if (step === 49) {
    const line = (v: number) => Array.from({ length: r.pick([0, 9, 180]) }, () => v);
    s.hist = { ...s.hist, cash: line(r.pick([5, -5])), mrr: line(3), users: line(4) };
  }
}

/** Tax returns, companies for sale, the stock market, what you own, the month in news, registering, contracts abroad. */
export function scrambleOwned(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 32_452_843 + 5);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const to = (month: number, date: number) => {
    while (dateOf(s).getMonth() !== month - 1 || dateOf(s).getDate() !== date) s.day++;
  };
  const staff = s.people.filter((p) => !p.founder);
  if (step === 50) {
    s.employment = maybe(0.03, s.employment) as GameState["employment"];
    if (!s.company) return;
    s.company.cc = r.pick([...Object.keys(FILING).filter((cc) => cc !== "*"), "UA", "SE", "BR", "ZZ"]);
    s.gestor = r.pick([undefined, "", "small", "firm", "premium", "online"]);
    s.paperUntil = maybe(0.4, s.day + r.int(-9, 9));
    if (r.chance(0.7)) for (const p of staff) if (p.role === "accountant") p.role = "backend";
    if (r.chance(0.7)) for (const t of s.teams) t.duties = t.duties?.filter((d) => d !== "finance");
    const f = filingOf(s.company.cc);
    const due = r.pick([...f.per, s.company.form === "sole" ? f.ySole : f.yCo, f.yCo]);
    to(due[0], due[1]);
    // the start of the numbers that makes a return go wrong
    if (r.chance(0.6)) for (let k = seed; ; k++) if (new Rng(k).next() < 0.012) return void (s.rng = [...new Rng(k).s] as GameState["rng"]);
  }
  if (step === 52) {
    if (r.chance(0.8)) s.mkt = stocks(s).markets;
    else s.mkt = undefined;
    s.day += r.pick([0, 1, 1, 2, 3, 40]);
    if (r.chance(0.1)) to(12, r.int(28, 31));
    for (const h of Object.values(s.mkt?.hist ?? {}))
      while (r.chance(0.2) && h.length < 1_600) h.push(...Array(1_600 - h.length).fill([1, 5]));
    const month = (i: number) => {
      const rev = r.int(0, 90_000);
      return {
        label: `M${i}`,
        rev,
        cost: r.int(0, 90_000),
        books: { rev: {}, exp: { "Taxes|Corporate tax": 90 }, capex: 0, fin: 0, days: 30 },
      };
    };
    s.monthly = Array.from({ length: r.pick([2, 14, 40]) }, (_, i) => month(i)) as unknown as GameState["monthly"];
    s.cap = maybe(0.8, [{ n: "You", pct: r.pick([100, 61.5]), color: "#fff" }]) as GameState["cap"];
    s.stock = maybe(0.8, {
      ex: r.pick(["nasdaq", "ibex", "dax", "ftse", "cac"] as const),
      ticker: "NMB",
      shares: 1e6,
      price: r.pick([0.01, 3.25, 80]),
      ipoDay: 1,
      ipoPrice: 2,
      lockUntil: 1,
      hist: Array.from({ length: r.pick([0, 1_600]) }, () => [1, 2] as [number, number]),
      div: r.pick([0, 0.3, 0.5]),
      nextEarn: s.day + r.int(-3, 1),
      prevQRev: maybe(0.7, r.int(0, 200_000)),
      lastQ: maybe(0.7, { day: 1, rev: r.int(0, 200_000), cons: 5, move: 0, profit: 1 }),
    }) as GameState["stock"];
    if (r.chance(0.5)) s.cash = 9e6;
  }
  const day = s.day,
    ago = (n: number) => day - r.int(0, n);
  const loan = () => ({ bal: r.pick([300, 90_000.5]), rate: 0.045, pay: 700, left: r.pick([1, 2, 90]), months: 180 });
  if (step === 51) {
    if (r.chance(0.05)) s.world = undefined;
    if (s.world) {
      if (r.chance(0.5)) s.world.drng = undefined;
      if (r.chance(0.6)) s.world.deals = undefined;
    }
    if (r.chance(0.6)) s.cash = 9e12;
    for (const m of s.monthly) if (r.chance(0.5)) m.rev = r.int(0, 3e6);
  }
  if (step === 53 || step === 55) {
    if (r.chance(0.4)) while (dateOf(s).getDate() !== 1) s.day++;
    for (const o of s.offices) {
      Object.assign(o, {
        own: r.chance(0.7),
        cond: r.int(10, 100),
        value: r.pick([90_000, 700_000.5]),
        loan: r.chance(0.5) ? loan() : null,
        idio: maybe(0.6, r.pick([0, 0.2, -0.1])),
        paid: maybe(0.5, r.pick([0, 60_000, 700_000])),
        tipDay: maybe(0.3, ago(700)),
        sublet: r.chance(0.5)
          ? { who: "Tenant Ltd", desks: 2, rent: r.pick([500, 9_000]), until: day + 90, whole: maybe(0.6, true) }
          : undefined,
        letting: maybe(0.3, { ask: 900, since: 1 }),
      });
      if (r.chance(0.5)) for (const p of s.people) if (p.office === o.id) p.office = r.pick(s.offices).id;
    }
    // a second office nobody works in
    if (r.chance(0.7))
      s.offices.push({
        ...structuredClone(s.offices[0]),
        id: "spare",
        name: "Spare office",
        own: true,
        paid: maybe(0.7, 60_000),
        tipDay: maybe(0.2, ago(700)),
      });
    for (const p of staff.slice(0, 4)) if (r.chance(0.5)) p.role = "accountant";
    s.props = Array.from({ length: r.int(0, 5) }, (_, i) => ({
      id: `pp${i}`,
      type: r.pick(HOMES.filter((h) => !h.parents)).id,
      area: "Old town",
      value: r.pick([80_000, 240_000]),
      paid: r.pick([0, 70_000, 239_000]),
      since: ago(900),
      loan: r.chance(0.5) ? loan() : null,
      tenant: r.chance(0.6) ? { rent: r.pick([90, 1_400]), until: day + 90, arrears: r.pick([0, 0, 2]), since: ago(300) } : null,
      vacantSince: ago(300),
      city: maybe(
        0.9,
        r.pick(
          ["ES", "PL", "FR", "DE", "IT", "PT", "GB", "NL", "IE", "RO", "US", "SE"].flatMap((cc) =>
            CITIES.filter((c) => c.cc === cc).slice(0, 1),
          ),
        ).id,
      ),
      m2: maybe(0.7, r.int(18, 230)),
      rooms: maybe(0.3, 3),
      baths: maybe(0.3, 2),
      idio: maybe(0.5, 0.04),
      tipDay: maybe(0.2, ago(700)),
    })) as unknown as Property[];
    s.home = {
      ...s.home,
      own: r.chance(0.5),
      loan: r.chance(0.5) ? loan() : null,
      area: maybe(0.6, "Old town"),
      since: ago(900),
    } as GameState["home"];
  }
  if (step === 55) {
    if (r.chance(0.2)) s.propHist = undefined;
    const cf = () => maybe(0.7, { up: 5, reno: 0, run: 1.5, inc: 0, back: 0, from: 1 });
    const rec = (id: string, kind: string, name: string, snap: object) => ({
      id,
      name,
      kind,
      cf: cf(),
      ev: Array.from({ length: r.pick([0, 120]) }, () => ({ d: 1, t: "Listed", v: 5 })),
      vals: Array.from({ length: r.pick([0, 240]) }, () => [1, 5]),
      snap: maybe(0.8, snap),
      closed: maybe(0.1, 5),
    });
    const all: Record<string, unknown> = {};
    for (const o of [...s.offices, { id: "gone", name: "Old place" }])
      if (r.chance(0.8))
        all[`o:${o.id}`] = rec(`o:${o.id}`, "office", `${o.name}, Barcelona`, {
          own: r.chance(0.5),
          cond: r.int(10, 60),
          rent: r.pick([0, 700, 9_000]),
          desks: r.int(1, 9),
          sub: r.pick(["", "Tenant Ltd|500|0", "Someone|900|1"]),
          let: r.pick([0, 900, 950]),
          loan: r.chance(0.5),
        });
    for (const p of [...s.props!, { id: "gone", tenant: null }])
      if (r.chance(0.8))
        all[`p:${p.id}`] = rec(`p:${p.id}`, "rental", "studio flat in Old town", {
          ten: r.pick(["", "90|5"]),
          arr: r.pick([0, 0, 2]),
          loan: r.chance(0.5),
        });
    if (r.chance(0.7))
      all[`h:${s.home.id}:${s.home.since}`] = rec(`h:${s.home.id}:${s.home.since}`, "home", "Your home: Studio flat", {
        loan: r.chance(0.5),
      });
    all["h:room:3"] = rec("h:room:3", "home", "Rented home: Room", { loan: false });
    if (s.propHist) s.propHist = { ...s.propHist, ...all } as GameState["propHist"];
    const pay = (cat: string, amt: number) => {
      for (const name of [...s.offices.map((o) => o.name), "Old place"])
        if (r.chance(0.5)) s.ledger.push({ day: day - r.int(0, 2), cat, amt, note: `Paid: ${name}`, kind: "" });
    };
    for (const c of ["Property purchase", "Deposits", "Renovation"]) pay(`Office|${c}`, -r.int(500, 90_000));
    for (const c of ["Property sale", "Deposits returned"]) pay(`Office|${c}`, r.int(500, 90_000));
    for (const w of ["Bought", "Sold"])
      if (r.chance(0.6)) s.ptx.push({ day, amt: -4_000, note: `${w} studio flat in Old town (€900 mortgage)` });
  }
  if (step === 54) {
    if (r.chance(0.95)) while (dateOf(s).getDate() !== 1) s.day++;
    const near = () => s.day - r.int(0, 45);
    if (r.chance(0.8)) s.pulseMonth = undefined;
    if (r.chance(0.1)) {
      s.products = [];
      s.people = s.people.filter((p) => p.founder);
    }
    for (const p of s.people) {
      if (r.chance(0.15)) p.hired = near() - r.pick([0, 0, 365, 730]);
      if (r.chance(0.2)) p.joinedAs = "Junior Backend developer";
      p.log = [...(p.log ?? [])];
      if (r.chance(0.1)) p.log.push({ d: near(), k: r.pick(["promo", "mgr"]), t: "Promoted to Senior", sal: 2_000 } as never);
    }
    for (const p of s.products) Object.assign(p, { launchDay: maybe(0.5, near()), betaDay: maybe(0.5, near()) });
    s.orgs = maybe(0.6, [
      {
        id: "o1",
        name: "Engineering",
        duty: "build",
        teams: s.teams.slice(0, 2).map((t) => t.id),
        scope: "all",
        manualProducts: r.pick([undefined, true, false]),
      },
    ]) as GameState["orgs"];
    s.rounds = maybe(0.6, [{ k: "seed", l: "Seed", day: near(), inv: 1e5, pre: 4e5, by: "Fund" }]) as GameState["rounds"];
    s.maHistory = maybe(
      0.7,
      ["bought", "merged", "closed"].map((kind, i) => ({
        id: `m${i}`,
        day: near(),
        kind,
        targetName: maybe(0.7, "Lumen"),
        price: maybe(0.7, 9_000),
        heads: maybe(0.7, 4),
        productCount: maybe(0.7, 2),
      })),
    ) as GameState["maHistory"];
    s.qStars = maybe(0.6, {
      "2013 Q4": s.people
        .slice(0, 7)
        .map((p, i) => ({ id: p.id, name: p.name, role: p.role, group: i % 5 ? "Engineering" : "Support", pct: 0.9, peers: 5, why: "" })),
      "2012 Q1": [],
    }) as GameState["qStars"];
    s.gigHist = r.chance(0.7)
      ? (Array.from({ length: r.int(1, 4) }, (_, i) => ({
          title: `J${i}`,
          client: "Forn",
          pay: 900 + i,
          late: r.chance(0.3),
          day: near(),
          team: "t0",
        })) as GameState["gigHist"])
      : [];
    s.stageHistory = maybe(0.5, [
      { day: near(), from: r.int(0, 3), to: r.int(1, 7), heads: 9, rev: 1e6, users: 5, mrr: 5, countries: 1, value: 5, rank: 5 },
    ]) as GameState["stageHistory"];
    s.events = maybe(
      0.6,
      ["allhands", "party", "lunch", "offsite", "hack"].map((k, i) => ({
        id: `e${i}`,
        day: near(),
        k,
        n: 4 + i,
        cost: 5,
        team: maybe(0.4, r.pick([s.teams[0].id, "gone"])),
        lift: maybe(0.3, r.int(-4, 3)),
      })),
    ) as GameState["events"];
    s.vows = maybe(
      0.6,
      ["pay", "step", "tired", "cuts", "quits", "loss", "plan", "next"].map((k, i) => ({
        id: `v${i}`,
        day: near() - 90,
        due: near(),
        k,
        who: maybe(0.5, r.pick([s.people[0].id, "gone"])),
        name: maybe(0.5, "Ana Ruiz"),
        v: r.pick([0, 2, 900]),
        kept: maybe(0.3, r.chance(0.5)),
        end: maybe(0.3, near()),
      })),
    ) as GameState["vows"];
  }
  if (step === 56) {
    if (r.chance(0.7)) s.company = null;
    if (r.chance(0.5)) s.teams[0].name = "Just me";
    s.entities = maybe(0.5, []);
    if (r.chance(0.6)) s.informal = { ...s.informal, owed: r.pick([0, 3.3]), untaxed: r.pick([0, 9_000]) };
    const cc = r.pick(["ES", "EE", "DE", "US", "UA"]);
    const n = r.int(0, 4),
      done = r.int(0, n);
    s.incorp = maybe(0.95, {
      name: "Nimbus",
      form: r.pick(["sole", "llc", "corp"]),
      cc: r.chance(0.9) ? cc : "",
      city: r.pick(CITIES.filter((c) => c.cc === cc)).id,
      start: 1,
      steps: Array.from({ length: n }, (_, i) => ({
        id: `s${i}`,
        l: `Step ${i}`,
        days: r.pick([0, 0, 1, 9]),
        fee: r.pick([0, 120]),
        start: i <= done ? maybe(0.8, day - 5) : undefined,
        done: i < done ? day - 5 : undefined,
      })),
    }) as unknown as GameState["incorp"];
  }
  if (step === 57) {
    s.day += r.pick([0, 0, 5_000]);
    const ccs = ["ES", "DE", "UA", "IN", "PL", "US", "EE", "RU", "IR", "BR"];
    s.entities = maybe(
      0.8,
      ccs.filter(() => r.chance(0.3)).map((cc, i) => ({ cc, kind: i ? "sub" : "hq", opened: 1, ready: r.pick([1, 1, s.day + 9]) })),
    ) as GameState["entities"];
    s.eres = maybe(0.4, { applied: 1, ready: r.pick([1, s.day + 5]) });
    s.cash = r.pick([0, 6_000, 5e6]);
    s.delegate = { ...s.delegate, employment: r.chance(0.6) };
    const ids = ["meridian", "globehire", "borderless", "anywhere", "lowfee"];
    s.eorAcc = maybe(
      0.8,
      Object.fromEntries(
        ids
          .filter(() => r.chance(0.6))
          .map((id) => [id, { since: 1, plan: r.pick(["monthly", "monthly", "annual"]), seats: 3, until: s.day + r.int(-3, 3) }]),
      ),
    ) as GameState["eorAcc"];
    const cc = r.pick(ccs);
    for (const p of staff) {
      p.hired = s.day - r.int(0, 2_500);
      const eng = r.pick([undefined, "employee", "employee", "eor", "eor", "contractor", "freelance"] as const);
      Object.assign(p, {
        eng,
        eor: eng === "eor" ? r.pick(ids) : undefined,
        mode: r.pick(["onsite", "hybrid", "remote", "remote", undefined]),
        cc: r.chance(0.5) ? cc : r.pick(ccs),
        until: eng === "freelance" ? maybe(0.8, s.day + r.pick([-1, 0, 20, 90])) : undefined,
        cman: maybe(0.2, "globehire"),
        role: r.chance(0.04) ? r.pick(["recruiter", "lawyer"]) : p.role,
        skills: undefined,
      });
    }
  }
}

/** The day's accounts, banks, loans and job hunting. */
export function scrambleMoney(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 49_979_687 + 7);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const day1 = () => {
    while (dateOf(s).getDate() !== 1) s.day++;
  };
  s.day += r.pick([0, 0, 1_500, 4_000, 8_000]);
  const day = s.day;
  const place = r.pick(["ES", "ES", "PL", "GB", "UA", "RU", "US", "PT", "IN", "SE", "DE"]);
  if (r.chance(0.7)) s.home = { ...s.home, city: r.pick(CITIES.filter((c) => c.cc === place)).id };
  if (r.chance(0.4)) s.company = null;
  else if (s.company && r.chance(0.5)) s.company.cc = r.pick(["ES", "PL", "GB", "UA", "US", "EE"]);
  const loan = () => ({ bal: 90_000.5, rate: 0.045, pay: r.pick([300, 721.5]), left: 90, months: 180, bank: maybe(0.7, r.pick(BANKS).id) });
  if (step === 58) {
    s.cash = r.pick([0, -500, 3.5, 90_000]);
    s.regDay = r.chance(0.8) ? day - r.int(0, 700) : null;
    s.noPlana = r.chance(0.2);
    s.itAcc = maybe(0.3, 1);
    s.diia = maybe(0.3, 1) as GameState["diia"];
    s.stmtAcc = maybe(0.5, { "sub|x": 1 });
    s.perks = PERKS.filter(() => r.chance(0.3)).map((p) => p.id);
    s.firstRevDay = r.pick([null, 5]);
    s.entities = maybe(
      0.8,
      ["ES", "PL", "US"].map((cc, i) => ({ cc, kind: i ? "sub" : "hq", opened: 1, ready: 1 })),
    ) as GameState["entities"];
    s.assets.push({ cost: 900, day: day - 1_079, life: 1_080 }, { cost: 900, day: day - 1_080, life: 1_080 });
    for (const o of s.offices)
      Object.assign(o, {
        own: r.chance(0.4),
        loan: r.chance(0.5) ? loan() : null,
        sublet: maybe(0.4, { who: "T", desks: 1, rent: 400, until: day + 9 }),
      });
    for (const p of s.products) {
      Object.assign(p, {
        cat: r.pick(["website", "saas", "shop", "community", "mobile", "api", "game", "ai", "desktop"]),
        model: r.pick(["sub", "freemium", "once", "ads"]),
        stage: r.pick(["dev", "beta", "live", "live"]),
        users: r.pick([0, 40, 9_000, 3_000_000]),
        mrr: r.pick([0, 0, 800.5, 200_000]),
      });
      p.stack = {
        ...p.stack,
        host: r.pick(["closet", "shared", "dedicated", "coloc", "vps", "paas", "cloud", "serverless", undefined, "odd"]),
        backend: r.pick(["none", "asp", "dotnet", "php", undefined]),
        db: r.pick(["oracle", "mysql", "none"]),
        client: r.pick(["ios", "win32", undefined]),
      } as typeof p.stack;
      if (r.chance(0.4))
        p.features.push({
          ...p.features[0],
          id: "on",
          name: r.pick(["Cloud sync", "Multiplayer"]),
          status: "done",
        } as (typeof p.features)[number]);
    }
    for (const p of s.people) {
      p.logSal = r.pick([undefined, p.salary, p.salary, p.salary - 100, p.salary + 100]);
      p.service = maybe(0.1, day + 5);
      p.paid = maybe(0.7, 5);
      if (!p.founder)
        Object.assign(p, {
          eng: r.pick([undefined, "employee", "eor", "contractor", "freelance"]),
          eor: r.pick(["globehire", "meridian", undefined]),
          cman: maybe(0.3, "globehire"),
        });
    }
    s.eorAcc = maybe(0.7, {
      globehire: { since: 1, plan: r.pick(["annual", "monthly"]), seats: maybe(0.7, 30), until: day + 9 },
    }) as GameState["eorAcc"];
  }
  if (step === 59 || step === 60 || step === 61) {
    s.pbank = maybe(0.7, r.pick(BANKS).id);
    s.bbank = maybe(0.7, r.pick(BANKS).id);
    s.pbankDay = maybe(0.6, day - r.int(0, 400));
    s.bbankDay = maybe(0.6, day - r.int(0, 400));
    s.bank = r.chance(0.8);
    s.bfin = r.pick([undefined, true, false]);
  }
  if (step === 59) {
    if (r.chance(0.95)) day1();
    s.fxNotice = r.pick([undefined, "ES", place]);
    s.home = { ...s.home, own: r.chance(0.5), loan: r.chance(0.6) ? loan() : null };
    s.props = [0, 1, 2].slice(0, r.int(0, 3)).map((i) => ({
      id: `pp${i}`,
      type: "studio",
      area: "Old town",
      value: 1,
      paid: 1,
      since: 1,
      loan: r.chance(0.7) ? loan() : null,
      tenant: null,
      vacantSince: 1,
      city: maybe(0.8, r.pick(CITIES).id),
    })) as unknown as Property[];
    const ids = ["a1", "a2", "gone"];
    s.paccts = maybe(
      0.8,
      ids.slice(0, r.int(0, 2)).map((id) => ({
        id,
        bank: r.pick(BANKS).id,
        cc: r.pick(["ES", "PL", "GB"]),
        bal: r.pick([0, 900]),
        tx: Array.from({ length: r.pick([0, 200]) }, () => ({ day: 1, amt: 1, note: "x" })),
        acc: maybe(0.7, { "Living costs": -90.123, Tiny: 0.2 }),
      })),
    ) as GameState["paccts"];
    s.route = maybe(0.7, {
      living: maybe(0.7, r.pick(ids)),
      props: maybe(0.7, { pp0: r.pick(ids), pp1: r.pick(ids) }),
    }) as GameState["route"];
    if (r.chance(0.5)) for (const p of s.people.slice(1, 4)) p.role = "accountant";
  }
  const lid = () =>
    r.chance(0.7)
      ? `${r.pick(BANKS).id}/${r.pick(["biz", "pers", "card", "odd"])}`
      : r.pick(["med", "coop", "pers", "card", "online", "gov", "gone"]);
  if (step === 60) {
    s.firstRevDay = r.pick([null, day - 60, day - 100, day - 200, day - 900]);
    s.creditBan = r.pick([0, 0, 0, day + 5]);
    if (r.chance(0.7)) s.cash = 4e6;
    s.loanApps = Array.from({ length: r.int(1, 4) }, (_, i) => ({
      id: `la${i}`,
      lid: r.chance(0.3) && s.pbank ? `${s.pbank}/pers` : lid(),
      amt: r.pick([1_000, 25_000]),
      term: r.pick([12, 60]),
      day: 1,
      decide: day + r.int(-1, 1),
      p: 0.5,
      apr: r.pick([0, 7.25, 19.999]),
    }));
    s.ledger.push({ day: day - 5, cat: "Finance|Interest", amt: -40, note: "x", kind: "" } as GameState["ledger"][number]);
  }
  if (step === 60 || step === 61) {
    if (step === 61 && r.chance(0.5)) s.cash = r.pick([0, 700, 9e6]);
    if (r.chance(0.5)) s.savings = r.pick([0, 800, 90_000]);
    if (!s.company) s.cash = 0;
    s.loans = Array.from({ length: r.int(0, 4) }, (_, i) => ({
      id: `l${i}`,
      lid: lid(),
      lender: "Old name",
      kind: "Personal loan",
      P: 9_000,
      bal: r.pick([0.4, 300, 9_000.25]),
      apr: r.pick([0, 7.25]),
      term: 36,
      left: r.pick([0, 1, 20]),
      grace: r.pick([0, 0, 24]),
      pmt: 290.5,
      start: day - r.int(0, 900),
      missed: r.int(0, 2),
      guar: maybe(0.5, "None"),
    })) as GameState["loans"];
  }
  if (step === 62) {
    const me = s.people.find((p) => p.founder)!;
    while (r.chance(0.85) && s.day % 7 !== 3) s.day++;
    if (r.chance(0.3)) while (s.day % 30 !== 20) s.day++;
    if (r.chance(0.5)) me.sk = [r.int(0, 100), r.int(0, 100), r.int(0, 100), r.int(0, 100)];
    Object.assign(me, { rel: maybe(0.6, r.int(0, 99)), sec: maybe(0.6, r.int(0, 99)), db: maybe(0.6, r.int(0, 99)) });
    const job = r.chance(0.5);
    const track = maybe(0.8, r.int(0, 6)),
      intern = r.pick([undefined, false, true]);
    s.employment = (
      job
        ? {
            client: r.pick(["Forn", "Banca Litoral", "Kubo Labs"]),
            salary: r.pick([900, 1_350, 5_000]),
            since: s.day - r.int(0, 1_500),
            sideShare: 0.2,
            raiseAt: s.day + r.pick([1, 1, 1, 9]),
            lvl: maybe(0.8, r.int(0, 8)),
            role: "Dev",
            reviews: maybe(0.5, 2),
            intern,
            track,
            accrued: 300.5,
          }
        : null
    ) as GameState["employment"];
    s.cv = job ? [{ company: "Forn", ctype: "bakery", from: 1, roles: [{ day: 1, title: "Dev" }], to: maybe(0.2, 5) }] : [];
    const client = (name: string, cc?: string) => ({
      ...(Object.values(s.clients)[0] as GameState["clients"][string] | undefined),
      name,
      type: "bank",
      big: false,
      gigs: r.int(0, 4),
      sat: r.int(40, 100),
      cc,
      city: cc && r.pick(CITIES.filter((c) => c.cc === cc)).id,
    });
    for (const c of [client("Banca Litoral"), client("Sweet Crumbs"), client("Far Away", "US"), client("Elsewhere", "PL"), client("Forn")])
      if (r.chance(0.7))
        s.clients[c.name] = Object.assign(
          { paid: 1, days: 1, onTime: 1, late: 0, latePay: 0, since: 1, last: 1, lastOffer: 1, asked: 0, courted: 0 },
          c,
        ) as GameState["clients"][string];
    if (r.chance(0.3))
      s.props = [
        { id: "pp0", type: "studio", area: "x", value: 1, paid: 1, since: 1, loan: null, tenant: null, vacantSince: 1, city: "mad" },
      ] as unknown as Property[];
    const post = (i: number) => ({
      id: `op${i}`,
      city: maybe(0.7, "mad"),
      company: r.pick(["Forn", "Banca Litoral", "Kubo Labs"]),
      ctype: "bank",
      role: "Dev",
      lvl: 1,
      intern: maybe(0.7, r.chance(0.3)),
      track: maybe(0.8, r.int(0, 6)),
      techs: r.pick([undefined, [], ["PHP", "SQL"], ["Linux"]]),
      salary: 1_400,
      need: r.pick([0, 40, 80]),
      expires: s.day + r.int(-1, 9),
      remote: r.chance(0.5),
    });
    s.jobBoard = Array.from({ length: r.int(0, 6) }, (_, i) => post(i)) as GameState["jobBoard"];
    s.applications = Array.from({ length: r.int(0, 3) }, (_, i) => ({
      id: `ap${i}`,
      opening: post(i),
      decide: s.day + r.int(-1, 1),
    })) as GameState["applications"];
    if (job && r.chance(0.25)) {
      // the start of the numbers that ends in a layoff
      s.applications = [];
      while (s.day % 30 !== 20 || s.day % 7 === 3) s.day++;
      for (let k = seed; ; k++) if (new Rng(k).next() < 0.002) return void (s.rng = [...new Rng(k).s] as GameState["rng"]);
    }
  }
}

/** Staff cuts, offices and the budget. */
export function scrambleCompany(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 15_485_863 + 3);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const until = (ok: () => boolean) => {
    while (!ok()) s.day++;
  };
  if (!s.company && r.chance(0.9)) s.company = { name: "Acme", form: "llc", founded: 1, cc: "ES" } as GameState["company"];
  if (s.company) s.company.form = r.chance(0.9) ? "llc" : "sole";
  s.savings = 5_000;
  s.loans = [];
  for (const p of s.people)
    if (!p.founder) {
      p.service = maybe(0.05, s.day + 9);
      p.notice = maybe(0.05, s.day + 5);
      p.hired = s.day - r.int(5, 2_500);
      if (r.chance(0.12))
        Object.assign(p, {
          role: "accountant",
          track: r.pick(["ic", "mgr"]),
          level: r.int(1, 7),
          sk: [10, 10, r.int(5, 100), r.int(5, 100)],
        });
    }
  const staff = s.people.filter((p) => !p.founder);
  if (r.chance(0.4) && staff[0]) Object.assign(staff[0], { role: r.pick(["ceo", "accountant"]), track: "mgr", level: 8 });
  const month = (d: number, i: number) => {
    const at = new Date(dateOf(s).getFullYear(), dateOf(s).getMonth() - d + i, 1);
    const label = `${at.toLocaleString("en-US", { month: "short" })} ${at.getFullYear()}`;
    const exp: Record<string, number> = {
      "Salaries|Employer social security": 4_000,
      "Office|Rent": r.pick([900, 5_000]),
      "Office|Depreciation (non-cash)": 90,
      "Recruiting|Agency fees": r.pick([0, 300, 6_000]),
      "Training|Courses": r.pick([20, 2_000]),
      "Finance|Bank fees": 30,
      "Salaries|Severance": r.pick([0, 900]),
      "Taxes|VAT": 100,
      "Products|Store and platform fees": 55.5,
      "Salaries|Unassigned": 2_000,
      "Salaries|Leadership": 9_000,
      "Salaries|A team that closed": 10,
      "Infrastructure|Hosting": 412.75,
    };
    for (const t of s.teams) if (r.chance(0.8)) exp[`Salaries|${t.name}`] = r.int(1_000, 30_000);
    if (r.chance(0.2)) delete exp["Salaries|Employer social security"];
    return {
      label,
      rev: 1,
      cost: 1,
      books: {
        rev: { "Client work|x": r.pick([0, 4_000]), "Subscriptions|y": 5, "Subsidiaries|z": 12.5 },
        exp,
        capex: 0,
        fin: 0,
        days: 30,
        capexBy: maybe(0.6, { "Office|Equipment": 1_200, "Office|Renovation": 40, "Office|Deposits": 9 }),
      },
    } as GameState["monthly"][number];
  };
  if (step === 63) {
    if (r.chance(0.8)) until(() => s.day % 30 === 20);
    s.cash = r.pick([0, 20_000, 150_000, 600_000, 2_000_000]);
    s.monthly = Array.from({ length: r.int(0, 4) }, (_, i, n = 4) => month(n, i));
    if (r.chance(0.8)) for (const p of s.products) p.mrr = r.pick([0, 50]);
    for (const p of s.products) p.users = r.pick([10, 90_000]);
    s.layoffAsk = r.pick([undefined, s.day - 89, s.day - 400]);
    s.layoffs = maybe(0.4, [
      { d: s.day - r.pick([80, 300]), n: 3, of: 40, by: { ES: 3 } },
      ...Array.from({ length: r.pick([0, 11]) }, () => ({ d: 5, n: 1, of: 9 })),
    ]);
    if (r.chance(0.4)) {
      s.layoffNotice = {
        ids: s.people.filter(() => r.chance(0.2)).map((p) => p.id),
        care: maybe(0.5, true),
        day: s.day - 30,
        due: s.day + r.pick([0, 0, 0, 1]),
      };
      if (r.chance(0.2)) s.layoffNotice.ids = ["gone"];
    }
    for (const p of staff) p.mode = r.pick(["onsite", "remote", "hybrid", undefined]);
    if (r.chance(0.3)) s.jobs = [];
    if (r.chance(0.4)) {
      // cheap to let go, and four or five months of money left
      for (const p of staff) p.hired = s.day - 20;
      s.layoffNotice = s.layoffAsk = s.layoffs = undefined;
      s.cash = r.range(3.5, 5) * s.people.reduce((a, p) => a + p.salary * 1.3, 0);
      until(() => s.day % 30 === 20);
    }
  }
  if (step === 64) {
    for (const own of [true, false])
      if (s.offices[0])
        s.offices.push({
          ...s.offices[0],
          id: `x${own}`,
          name: `Spare ${own}`,
          city: r.pick(CITIES).id,
          own,
          m2: r.int(80, 900),
          value: 400_000,
          rent: 2_000,
        });
    if (r.chance(0.9)) {
      const want = r.pick([0, 2, 3, 5]);
      until(() => s.day % 7 === want);
    }
    if (r.chance(0.2)) until(() => s.day % 30 === 0);
    if (r.chance(0.2)) s.people = s.people.slice(0, 3);
    if (r.chance(0.3)) s.home = { ...s.home, city: "noi" };
    if (r.chance(0.2)) until(() => dateOf(s).getFullYear() >= 2025);
    s.officeMarket = s.officeMarket.slice(0, r.pick([0, 3, 9]));
    if (r.chance(0.4)) for (const l of s.officeMarket) l.expires = s.day + r.int(-1, 1);
    if (r.chance(0.6)) s.feed = [];
    for (const o of s.offices) {
      if (o.id !== s.hq && r.chance(0.6)) for (const p of s.people) if (p.office === o.id) p.office = s.hq;
      const kind = r.int(0, 3);
      Object.assign(o, {
        label: maybe(0.3, r.pick(["Our place", ""])),
        kind: r.chance(0.85) ? "office" : "cowork",
        desks: r.pick([o.desks, 400]),
        cond: r.pick([10.1, 54.9, 60, 85, 95]),
        own: r.chance(0.5),
        loan: r.chance(0.5) ? { bal: 50_000.5, rate: 0.04, pay: 700, left: 90, months: 180 } : null,
        renoUntil: maybe(0.3, s.day + r.pick([0, 0, 9])),
        sublet: kind
          ? undefined
          : { who: "Ana", desks: 2, rent: 300, until: s.day + r.pick([0, 50]), whole: maybe(0.4, true), flex: maybe(0.5, true) },
        letting: maybe(0.5, { ask: r.pick([500, 900, 3_000]), since: s.day - 40 }),
        idleSince: maybe(0.7, s.day - r.pick([5, 30, 200])),
        idleAsked: maybe(0.4, s.day - r.pick([10, 90])),
      });
    }
    if (r.chance(0.3) && s.offices.length)
      s.feed.unshift({
        id: "zz",
        day: s.day,
        type: "decision",
        title: "x",
        text: "y",
        choices: [{ label: "a", action: { t: "letOffice", id: s.offices[0].id } }],
      } as never);
  }
  if (step === 65) {
    if (r.chance(0.35)) until(() => dateOf(s).getMonth() === 0 && dateOf(s).getDate() === 5);
    else if (r.chance(0.4)) until(() => dateOf(s).getMonth() === 0 && dateOf(s).getDate() === 1);
    else until(() => dateOf(s).getDate() === 1);
    s.delegate.budget = r.chance(0.6);
    s.cash = r.pick([1_000, 9e7]);
    const n = r.int(1, 14);
    s.monthly = Array.from({ length: n }, (_, i) => month(n, i));
    const y = dateOf(s).getFullYear();
    s.review = maybe(0.5, { y, budget: 3, done: r.chance(0.5) });
    Object.assign(s.kit, { pc: maybe(0.4, r.pick(GEAR.filter((g) => g.cat === "pc")).id), desk: maybe(0.2, "gone"), monN: maybe(0.5, 2) });
    const last = Number(s.monthly.at(-1)!.label.slice(-4));
    const lines: Record<string, number> = {};
    for (const k of [
      ...s.teams.map((t) => `team:${t.id}`),
      "leadership",
      "unassigned",
      "Recruiting",
      "Office",
      "Training",
      "Equipment",
      "Other",
      "Finance",
    ])
      if (r.chance(0.9)) lines[k] = r.pick([0, 700, 6_000, 90_000]);
    if (r.chance(0.8))
      s.budget = {
        y: r.pick([last, last, y]),
        lines,
        by: maybe(0.5, "Ana"),
        day: 1,
        method: "x",
        log: maybe(0.6, []),
        rev: maybe(0.2, n),
      } as GameState["budget"];
    if (s.budget?.log && r.chance(0.3))
      s.budget.log = Array.from({ length: 200 }, () => ({ day: 1, k: "Office", from: 1, to: 2, by: "You", why: "x" }));
    if (r.chance(0.3))
      s.budgetHist = Array.from({ length: 20 }, (_, i) => ({ y: 1990 + i, lines: {}, actual: {}, months: 12 })) as GameState["budgetHist"];
    for (const j of s.jobs) j.count = maybe(0.5, r.int(1, 3));
    if (r.chance(0.4)) s.jobs = [];
    if (r.chance(0.4) && s.teams.length > 1) s.teams = s.teams.slice(1);
  }
}

/** Organizations, the companies of the world, your own money and estate agencies. */
export function scrambleWorld(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 179_424_673 + 5);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const to = (ok: () => boolean) => {
    while (!ok()) s.day++;
  };
  const staff = s.people.filter((p) => !p.founder);
  s.company ??= maybe(0.9, { name: "Acme", form: "llc", founded: 1, cc: "ES" }) as GameState["company"];
  if (step === 66) {
    if (r.chance(0.6)) to(() => s.day % 7 === 0);
    for (const p of staff) {
      if (r.chance(0.25)) Object.assign(p, { track: "mgr", level: r.int(4, 8) });
      p.lead = r.int(20, 99);
      p.teamDay = maybe(0.5, s.day - r.pick([20, 90]));
    }
    if (staff[0] && r.chance(0.4)) Object.assign(staff[0], { role: "ceo", track: "mgr", level: 8 });
    const duties = [...DUTIES].sort(() => r.next() - 0.5);
    // more teams, some of them alone, borrowed or empty
    for (let i = s.teams.length; i < 9 && s.teams[0]; i++) s.teams.push({ ...structuredClone(s.teams[0]), id: `tm${i}`, members: [] });
    s.teams.forEach((t, i) => {
      t.members = staff.filter((_, k) => k % s.teams.length === i || (i === 0 && r.chance(0.3))).map((p) => p.id);
      t.name = r.pick(["Team 3", "New team", "squad", "Alpha", "Alpha", "Teamwork"]);
      t.userNamed = maybe(0.15, true);
      t.noOrg = maybe(0.15, true);
      t.sub = maybe(0.1, "x");
      t.duties = maybe(0.8, [r.pick(DUTIES)]);
      t.focus = r.pick([undefined, undefined, "clients"]) as typeof t.focus;
      t.alloc = [
        ...s.products.filter(() => r.chance(0.4)).map((p) => ({ target: { kind: "product", id: p.id }, share: r.pick([0, 0.4, 1]) })),
        ...s.contracts.filter(() => r.chance(0.3)).map((c) => ({ target: { kind: "contract", id: c.id }, share: 0.5, why: "x" })),
        ...(r.chance(0.3) ? [{ target: { kind: "learn" }, share: 0.3 }] : []),
      ] as typeof t.alloc;
    });
    const ids = s.teams.map((t) => t.id);
    s.orgs = maybe(
      0.95,
      duties.slice(0, r.int(1, 4)).map((duty, i, all) => ({
        id: `o${i}`,
        name: `Org ${duty}`,
        duty,
        teams: [...ids.filter((_, k) => k % (all.length + 1) === i), ...(r.chance(0.1) ? ["gone"] : [])],
        scope: r.chance(0.7) ? "all" : s.products.filter(() => r.chance(0.6)).map((p) => p.id),
        manualProducts: r.pick([undefined, true, false]),
        director: r.pick([undefined, "gone", staff.find((p) => p.track === "mgr")?.id, staff[i]?.id]),
        day: r.pick([undefined, s.day - 3, s.day - 8, s.day - 31]),
        sig: "",
        moved: r.pick([undefined, s.day - 5, s.day - 40]),
      })),
    ) as GameState["orgs"];
    for (const c of s.contracts) c.sub = maybe(0.2, "x");
    s.products.forEach((p, i) => {
      p.name = ["Nimbus", "Orbital Platform Suite", "Ñandú 🚀 Payments and Billing", "Kit"][i % 4];
      p.frozen = maybe(0.1, 4);
      p.autoPick = r.chance(0.5);
      p.users = r.pick([10, 4_000, 90_000]);
      p.focus = maybe(0.4, { build: 2, support: 0.5, marketing: r.pick([1, 3]) }) as typeof p.focus;
    });
  }
  if (step === 67) {
    s.day = s.day - (s.day % 30) + r.int(0, 330) * 30;
    if (r.chance(0.2)) to(() => dateOf(s).getMonth() === 0);
    if (r.chance(0.15)) s.world = undefined;
    const scale = r.pick([1e3, 1e5, 1e6, 1e7, 3e8, 5e9]);
    const months = r.pick([0, 5, 13, 40, 60]);
    s.monthly = Array.from({ length: months }, (_, i) => ({
      label: `M${i}`,
      rev: (scale * (i + 5)) / 60,
      cost: 1,
      heads: r.chance(0.95) ? Math.round(5 + (i * i) / 20) + r.int(0, 9) : undefined,
      books: { rev: {}, exp: {}, capex: 0, fin: 0, days: 30 },
    })) as unknown as GameState["monthly"];
    s.cash = r.pick([1_000, 9e6, 4e7, 8e8]);
    for (const [i, o] of s.offices.entries())
      Object.assign(o, { city: CITIES[(seed * 7 + i * 31) % CITIES.length].id, own: r.chance(0.4) });
    for (const p of s.products) p.stage = r.pick(["dev", "live", "live"]);
    const w = s.world;
    if (w?.firms.length) {
      w.stage = r.pick([undefined, 1, 2, 3, 5]);
      w.seen = r.pick([[], [1], [1, 3, 10, 50, 100]]);
      w.rankHist = maybe(0.8, [[1, r.pick([1, 1, 2, 90, 5_000, 90_000])]]) ?? [];
      if (r.chance(0.1)) w.rankHist = Array(480).fill([1, 40]);
      w.at1 = r.pick([0, 330, 1_050, 1_770, 3_570]);
      w.best = r.pick([0, 4, 900]);
      if (r.chance(0.3)) w.entered = [];
      for (const f of w.firms) {
        if (r.chance(0.03)) f.lk = Math.log(415);
        if (r.chance(0.03)) f.gone = s.day - r.pick([30, 200]);
        if (r.chance(0.1)) f.fight = s.day + r.pick([-5, 90]);
        f.hist = maybe(0.9, Array(r.pick([3, 13])).fill(1e6));
      }
      if (r.chance(0.3)) {
        // the giants just ahead of you, or far behind
        const f = r.pick([-9, -14]);
        for (const k of Object.keys(w.mega ?? {})) w.mega![k] = { f };
        for (const x of w.firms) x.lk = Math.log(r.range(100, 380));
      }
      if (r.chance(0.3)) w.rng = undefined;
    }
    for (const x of s.rivals ?? []) x.parent = r.pick([undefined, undefined, "microsys"]);
    if (r.chance(0.8))
      s.rivals = [
        ...(s.rivals ?? []),
        ...s.products.map((p, i) => ({
          ...(s.rivals?.[0] ?? {}),
          id: `rv${i}`,
          name: `R${i}`,
          cat: p.cat,
          users: 900,
          price: 9,
          model: "sub",
          since: 1,
          brand: 1,
          rating: 4,
          hist: [],
        })),
      ] as GameState["rivals"];
  }
  const city = () => r.pick([undefined, ...CITIES.slice(0, 40).map((c) => c.id), r.pick(CITIES).id]);
  const loan = () => ({ bal: r.pick([300, 90_000.5]), rate: 0.045, pay: 700, left: r.pick([1, 2, 90]), months: 180 });
  if (step === 68) {
    if (r.chance(0.6)) to(() => dateOf(s).getDate() === 1);
    else if (r.chance(0.5)) to(() => s.day % 30 === 0);
    s.savings = r.pick([-90_000, -9_000, -2_500.5, -80, 0, 700, 40_000]);
    s.odInt = maybe(0.5, 12.5);
    s.stmtAcc = maybe(0.7, { living: -40.5, pay: 900, od: -3 });
    s.today.drawn = maybe(0.5, 33);
    const id = r.pick(["studio", "flat", "attic", "house", "room", "parents"]);
    s.home = {
      id,
      own: id !== "parents" && id !== "room" && r.chance(0.5),
      value: 150_000,
      since: s.day - r.int(0, 3_000),
      loan: maybe(0.6, loan()),
      city: city(),
      area: "X",
      m2: maybe(0.5, 88),
      f: maybe(0.7, 1.1),
      fr: maybe(0.7, 0.9),
      idio: maybe(0.4, 0.07),
      cyc0: maybe(0.5, 0.8),
    } as GameState["home"];
    s.car = maybe(0.6, { id: r.pick(CARS).id, price: 9_000, day: 1 }) as GameState["car"];
    s.employment = maybe(0.5, {
      client: "Bank",
      salary: 1_900,
      since: 5,
      sideShare: 0.3,
      raiseAt: 9_999,
      accrued: maybe(0.7, 1_200),
    }) as GameState["employment"];
    s.paccts = maybe(
      0.7,
      ["a", "b"].map((k) => ({
        id: k,
        bank: r.pick(BANKS).id,
        cc: "ES",
        bal: r.pick([5, 900, 90_000]),
        tx: Array(r.pick([0, 200])).fill({ day: 1, amt: 2, note: "x" }),
        acc: maybe(0.5, { living: -9.5 }),
      })),
    );
    s.props = maybe(
      0.8,
      Array.from({ length: r.int(1, 4) }, (_, i) => ({
        id: `pr${i}`,
        type: r.pick(HOMES).id,
        area: `Area ${i}`,
        value: r.pick([60_000, 240_000]),
        paid: r.pick([50_000, 300_000]),
        since: s.day - r.int(0, 3_000),
        loan: maybe(0.5, loan()),
        tenant: maybe(0.7, {
          rent: 640,
          until: s.day + r.pick([-40, 0, 20, 900]),
          arrears: r.pick([0, 0, 0, 1, 4]),
          since: s.day - r.pick([10, 400, 1_500]),
          out: r.pick([undefined, undefined, s.day, s.day + 9]),
        }),
        vacantSince: s.day - 40,
        f: maybe(0.8, 1.2),
        fr: maybe(0.8, 1.1),
        city: city(),
        m2: maybe(0.7, 71),
        idio: maybe(0.4, -0.05),
        cyc0: maybe(0.6, 0.9),
        use: r.pick([undefined, "let", "empty", "family"]),
        noRenew: r.pick([undefined, undefined, true]),
      })) as unknown as Property[],
    );
    s.route = maybe(0.7, {
      pay: r.pick([undefined, "a", "gone"]),
      living: r.pick([undefined, "b", "gone"]),
      props: maybe(0.6, { pr0: "a", pr1: "b", pr2: "gone" }),
    }) as GameState["route"];
    s.port = maybe(0.6, { nasdaq: { units: r.pick([0.01, 3]), cost: 900 }, ibex: { units: 1.5, cost: 30_000 } }) as GameState["port"];
    if (r.chance(0.2)) s.mkt = undefined;
    s.pdebt = r.pick([
      undefined,
      { since: s.day - r.pick([3, 40]), step: 0 },
      { since: s.day - r.pick([100, 200]), step: 1 },
      { since: s.day - r.pick([100, 200]), step: 1 },
      {
        since: 5,
        step: 2,
        plan: {
          left: r.pick([100, 9_000]),
          monthly: 150,
          months: r.pick([1, 30]),
          neg: maybe(0.3, s.day - r.pick([5, 40])),
          missed: maybe(0.4, r.int(1, 3)),
        },
      },
    ]) as GameState["pdebt"];
    const pick = r.pick([0, 1, 2]);
    s.family = r.chance(0.6)
      ? ({
          ...(s.family ?? {}),
          partner: maybe(0.7, { name: "Ana B", home: maybe(0.7, 5), since: 1 }),
          kids: Array.from({ length: pick }, (_, i) => ({ name: `K${i}`, born: 1 })),
        } as unknown as GameState["family"])
      : undefined;
    s.homeLook = maybe(0.4, [r.pick(CITIES).id, "bcn", "mad"]);
    if (r.chance(0.4)) for (const l of s.homeMarket ?? []) l.expires = s.day;
    if (r.chance(0.1)) s.homeMarket = undefined;
    s.hist.savings = Array(r.pick([0, 180])).fill(5);
  }
  if (step === 69) {
    const agencies = AGENCIES.map((a) => a.id);
    s.briefs = maybe(
      0.95,
      Array.from({ length: r.pick([1, 3, 34]) }, (_, i) => {
        const at = r.pick([undefined, r.pick(CITIES)]);
        const kind = r.pick(["home", "office"] as const);
        const deal = r.pick(["buy", "rent"] as const);
        return {
          id: `br${i}`,
          ag: r.pick(agencies),
          kind,
          deal,
          cc: at?.cc ?? r.pick(["ES", "FR", "US", "PL"]),
          city: at?.id,
          max: r.pick([undefined, undefined, deal === "buy" ? 400_000 : 900, 5]),
          minSize: r.pick([undefined, 8]),
          minCond: r.pick([undefined, 50]),
          w: r.pick([
            { price: 3, morale: 2, cond: 1, size: 0 },
            { price: 0, morale: 0, cond: 0, size: 0 },
          ]),
          at: s.day - r.pick([4, 400]),
          due: s.day + r.pick([-1, 0, 3]),
          done: maybe(i > 3 ? 0.9 : 0.2, true),
          until: s.day + r.pick([-5, 60]),
        };
      }),
    ) as GameState["briefs"];
  }
}

const GOALS =
  "users bugs rating cover rev mrr runway profit heads rpe morale clientRev gigs enter acquire raise pms tested security legalCov contractors contracts launch features pay desks advisor".split(
    " ",
  ) as OkrKind[];

/** Leaders and directors, a plan half done, and one goal of every kind. */
export function scrambleExec(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 236_887_691 + 3);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  s.company ??= maybe(0.95, { name: "Acme", form: r.pick(["llc", "corp"]), founded: 1, cc: "ES" }) as GameState["company"];
  s.meSeat = r.pick([undefined, null, "exec", "eng", "sales", "people", "coo", "product", "marketing"]);
  const staff = s.people.filter((p) => !p.founder);
  const chiefs = r.pick([0, 1, 3, 9]);
  staff.slice(0, chiefs).forEach((p, i) => {
    const role = r.pick([
      "ceo",
      "coo",
      "cso",
      "backend",
      "marketer",
      "accountant",
      "recruiter",
      "lawyer",
      "sales",
      "pm",
      "security",
      "support",
    ]);
    Object.assign(p, { track: "mgr", level: r.pick([7, 8]), lead: r.int(0, 99) });
    p.role = (i ? role : r.pick(["ceo", "backend", role])) as typeof p.role;
    p.sk = [r.int(5, 99), r.int(5, 99), r.int(5, 99), r.int(5, 99)];
  });
  s.orgs = maybe(
    0.5,
    DUTIES.filter(() => r.chance(0.4)).map((duty, i) => ({
      id: `o${i}`,
      name: `Org ${duty}`,
      duty,
      teams: [],
      scope: "all",
      manualProducts: r.pick([undefined, true, false]),
      director: r.pick([undefined, "gone", staff[chiefs + i]?.id, staff[0]?.id]),
    })),
  ) as GameState["orgs"];
  s.cash = r.pick([-5_000, 3_000, 60_000, 2e6, 4e7]);
  s.gigHist = s.gigHist.slice(0, 5).map((g) => ({ ...g, day: s.day - r.int(0, 120) }));
  for (const p of s.products) {
    p.bugs = r.pick([0, 9, 18, 30, 70]);
    p.mrr = r.pick([0, 500, 9_000, 90_000]);
    p.price = r.pick([1, p.price, 200]);
    p.autoPick = r.chance(0.5);
    p.frozen = maybe(0.15, 4);
    p.gtmAvg = maybe(0.5, { marketing: r.range(0, 3), sales: r.range(0, 2) });
    p.fx.backlog = r.pick([0, 5, 400]);
    const why = () => r.pick([0, 1, 5]);
    p.fx.why = maybe(0.8, {
      gain: 1,
      M: 1,
      share: 0.1,
      hype: 1,
      base: why(),
      support: why(),
      ads: why(),
      rating: why(),
      rivals: why(),
    }) as typeof p.fx.why;
  }
  if (r.chance(0.5)) s.jobs = s.jobs.slice(0, 2);
  for (const j of s.jobs) {
    j.count = maybe(0.5, r.int(1, 3));
    j.posted = s.day - r.pick([1, 60, 300]);
  }
  if (r.chance(0.4)) s.layoffs = undefined;
  if (step === 73 || r.chance(0.3)) while (dateOf(s).getMonth() % 3) s.day++;
  const goals = r.chance(0.6) && s.people.some((p) => p.founder) ? proposals(s, strategyOf(s).kinds[0]) : [];
  const more = GOALS.filter(() => r.chance(goals.length ? 0.1 : 0.25)).map((kind, i) => {
    const deal = r.pick(s.world?.deals ?? []);
    const base = r.pick([0, 5, 60]);
    return {
      id: `z${i}`,
      who: r.pick(s.people)?.id ?? "me",
      seat: "CTO",
      title: r.pick([`Goal ${kind}`, { key: "Enter {{v0}}", params: { v0: "games" } }]),
      why: "because",
      kind,
      pid: maybe(0.8, r.pick(s.products)?.id),
      cat: kind === "raise" ? r.pick(["seed", "angel"]) : r.pick(Object.keys(CATS)),
      base,
      target: base + r.pick([0, 1, 4, 30]) * (["bugs", "pay"].includes(kind) ? -1 : 1),
      dir: ["bugs", "pay"].includes(kind) ? -1 : 1,
      act: kind === "acquire" && deal ? { t: "dueDiligence", id: deal.id } : undefined,
      start: maybe(0.7, s.day - 60),
      revBasis: maybe(0.5, "operating"),
    } as Okr;
  });
  const props = [...goals, ...more].sort(() => r.next() - 0.5);
  s.exec = {
    q: "1998 Q2",
    day: s.day - r.pick([0, 7, 14, 28, 28, 35, 91, 30]),
    props,
    picked: props.filter(() => r.chance(0.5)).map((o) => o.id),
    held: r.chance(0.8),
    hist: [],
    delegate: r.pick([undefined, true, false]),
    strategy: maybe(0.8, { focus: r.pick(["grow", "scale", "survive"]), title: "Grow", why: "", since: 0, kinds: ["users"] }),
  } as NonNullable<GameState["exec"]>;
  if (s.exec.strategy && r.chance(0.3)) s.exec.strategy.misread = feedMsg("Stay on top");
  if (r.chance(0.9)) refreshPlans(s);
  // [#374] a strategist with advice given, followed and judged, some about products and people who are gone
  if (r.chance(0.6)) {
    const boss = r.pick(s.people.filter((p) => !p.founder));
    if (boss && !s.people.some((p) => p.role === "cso") && r.chance(0.8)) Object.assign(boss, { role: "cso", track: "mgr", level: 7 });
    const by = () => r.pick([boss?.id ?? "me", boss?.id ?? "me", "gone"]),
      pid = () => r.pick(s.products)?.id ?? "gone",
      advice = () => r.pick([`pay-debt-${pid()}`, "fund-new-products", "stop-cash-drain", "fix-bugs-gone", "no-such-advice"]),
      problem = () => r.pick([`debt-${pid()}`, "no-new-product", "runway", "bugs-gone", "weak-security"]),
      many = (n: number) => Array.from({ length: r.int(0, n) });
    s.strat = {
      ...s.strat,
      told: many(4).map(() => ({ id: advice(), f: problem(), by: by(), day: s.day - r.int(0, 120), l: "Something to do" })),
      calls: many(45).map(() => {
        const what = r.pick([undefined, "cash", "mrr", "users"]);
        const c = { id: advice(), f: problem(), by: by(), day: s.day - r.int(0, 300), l: "Something done" };
        const range = {
          what,
          pid: maybe(0.6, r.pick([pid(), "gone"])),
          from: 50,
          lo: r.int(-50, 50),
          hi: r.int(50, 9_000),
          end: maybe(0.5, r.int(0, 100)),
        };
        return what ? { ...c, ...range } : c;
      }),
      said: maybe(0.5, "runway"),
    };
  }
  const steps = props.flatMap((o) => o.steps ?? []);
  for (const st of steps) {
    st.done = maybe(0.2, true);
    st.next = maybe(0.1, s.day + 9);
    if (st.key.startsWith("nav:deals") && r.chance(0.5)) st.l = "Look at buying Gone";
  }
  for (const o of props) if (r.chance(0.15)) o.steps = r.pick([undefined, []]);
  if (r.chance(0.2)) for (const o of props) if (r.chance(0.3)) o.end = 1;
  const word = () => [r.pick(["Ana (CTO)", "Leo (COO)"]), r.pick([...steps.map((x) => x.l), "Something else"])] as [string, FeedText];
  s.exec.work = maybe(0.7, {
    done: Array.from({ length: r.int(0, 4) }, word),
    failed: Array.from({ length: r.int(0, 4) }, word),
  });
  const skipped = s.people.filter(() => r.chance(0.5)).map((p) => p.id);
  const past = { q: "1998 Q1", okrs: [], avg: r.pick([0.2, 0.9]), skipped: maybe(0.8, skipped) };
  s.exec.hist = Array.from({ length: r.pick([0, 1, 2, 16]) }, () => structuredClone(past));
  // some of what the plan asks for happens meanwhile
  if (r.chance(0.3)) s.jobs = [];
  if (r.chance(0.3) && s.world?.deals) s.world.deals = s.world.deals.slice(1);
  if (r.chance(0.3)) for (const p of s.products) p.priorities = { ...p.priorities, features: r.next(), bugs: r.next(), debt: r.next() };
  if (r.chance(0.3)) for (const p of s.people.slice(0, 30)) p.salary = Math.round(p.salary * r.range(0.6, 1.3));
  s.exec = JSON.parse(JSON.stringify(s.exec));
}

/** What leads ask for, permits, the board and the all-hands, for the last steps of a day. */
export function scrambleLast(s: GameState, seed: number, step: number) {
  const r = new Rng(seed * 314_606_869 + 5);
  const maybe = <T>(p: number, v: T) => (r.chance(p) ? v : undefined);
  const staff = s.people.filter((p) => !p.founder);
  const name = () => r.pick(["Nube", "Acme Tools", "Lumen", ""]);
  if (step === 74) {
    // the 15th of the leads' month, or the weekday they open posts
    const [every, at] = r.chance(0.7) ? [30, 15] : [7, 3];
    while (s.day % every !== at) s.day++;
    s.company = { name: "Acme", form: "llc", founded: 1, cc: "ES" } as unknown as GameState["company"];
    s.bank = true;
    s.employment = null;
    s.cash = r.pick([20_000, 4e7, 4e7]);
    s.layoffs = maybe(0.2, s.layoffs);
    Object.assign(s.delegate, { headcount: r.chance(0.5), budget: r.chance(0.5), rebalance: r.chance(0.6) });
    s.hiringPrefs = maybe(0.3, { prefer: r.pick([[], ["PT"], ["ES"]]), avoid: r.pick([[], ["ES"]]) });
    if (r.chance(0.6)) s.jobs = [];
    for (const t of s.teams) if (r.chance(0.3)) t.members = [...t.members, ...staff.slice(0, 9).map((p) => p.id)];
    for (const t of s.teams) t.members = [...new Set(t.members)];
    for (const p of staff) {
      if (r.chance(0.3)) Object.assign(p, { track: "mgr", level: r.int(3, 7), lead: r.int(20, 99) });
      p.lastAsk = maybe(0.4, s.day - r.pick([3, 44, 45, 200]));
      if (r.chance(0.3)) p.role = r.pick(["sales", "support", "marketer"]);
    }
    s.budget = maybe(0.7, { y: dateOf(s).getFullYear(), lines: {}, day: 1 }) as GameState["budget"];
    if (s.budget) for (const t of s.teams) if (r.chance(0.7)) s.budget.lines[`team:${t.id}`] = r.pick([0, 9_000, 9e6]);
    const asked = teamAsks(s).slice(0, 2);
    const old = [...asked.map((x) => ({ role: x.role, team: x.team })), { role: "backend", team: "gone" }];
    s.feed = old.map((x, i) => ({
      id: `ask${i}`,
      day: s.day - 3,
      type: "decision",
      title: "asks",
      text: "We need someone.",
      textMsg: maybe(0.5, feedMsg("{{v0}} of {{name}}", { v0: "a", name: "b" })),
      choices: [
        { label: "Approve", action: { t: "approveHeadcount", lvl: 1, ...x } },
        { label: "Not now", action: { t: "noop" } },
      ],
    })) as unknown as GameState["feed"];
  }
  if (step === 75) {
    if (r.chance(0.3)) {
      // the day a country joins the EU
      const joins = CANDIDATES.map(([cc]) => ask<number | null>(s, { q: "accession", cc })).filter(
        (d): d is number => !!d && d < 20_600_000,
      );
      const day = joins.length ? r.pick(joins) : 0;
      const that = new Date(Math.floor(day / 1e4), (Math.floor(day / 100) % 100) - 1, day % 100);
      if (day) s.day += daysBetween(dateOf(s), that);
      while (day && dateOf(s) < that) s.day++;
    }
    const base = () => ({
      cc: r.pick(["IN", "US", "ES"]),
      dest: r.pick(["ES", "DE", "CH", "PL"]),
      route: "x",
      routeName: r.pick(["EU Blue Card", "Work permit"]),
      start: s.day - 90,
      ready: s.day + r.pick([-1, 0, 0, 0, 5]),
      refuse: r.pick([0, 0.2, 0.9]),
      fee: 100,
      name: "Asha Rao",
    });
    const where = () => (s.offices.length ? r.pick(s.offices).id : "gone");
    if (r.chance(0.5)) for (const o of s.offices) o.desks = r.pick([1, o.desks, 900]);
    s.permits = maybe(
      0.95,
      [
        ...["prop", "stay", "stay"].map((kind) => ({ kind, stay: r.pick([undefined, "nomad", "self"]), ...base() })),
        ...[1, 2, 3].map(() => ({
          kind: "move",
          pid: r.pick([...s.people.map((p) => p.id), "gone"]),
          office: where(),
          salary: maybe(0.7, 2_345),
          ...base(),
        })),
        ...["offer", "inbound"].map((src) => ({
          kind: "hire",
          hire: maybe(0.9, {
            src,
            a: {
              id: "q",
              name: "Asha Rao",
              cc: "IN",
              sk: [70, 9, 30, 20],
              techs: ["PHP"],
              trait: "Calm",
              ask: 1_000,
              iv: true,
              intern: maybe(0.3, true),
            },
            role: r.pick(["backend", "sales", "ceo"]),
            sal: 1_900,
            mode: r.pick(["onsite", "hybrid", "remote"]),
            mgr: maybe(0.3, true),
            lvl: r.pick([2, 4]),
            eng: r.pick([undefined, "employee"]),
            office: maybe(0.5, where()),
            team: s.teams[0]?.id ?? "",
          }),
          ...base(),
        })),
      ].map((x, i) => ({ id: `pm${i}`, ...x })),
    ) as unknown as GameState["permits"];
    s.relocHolds = maybe(
      0.4,
      staff.slice(0, 3).map((p, i) => ({ id: `rh${i}`, pid: p.id, office: where(), salary: 1, since: 1, until: s.day + 3, permit: false })),
    );
    s.permitLog = maybe(
      0.4,
      Array.from({ length: 30 }, () => ({ kind: "stay", dest: "PT", routeName: "x", start: 1, ready: 2, ok: true, decided: 2 })),
    ) as GameState["permitLog"];
  }
  if (step === 76 || step === 77) {
    const quarter = step === 77 || r.chance(0.9);
    while (dateOf(s).getDate() !== 1 || (quarter && dateOf(s).getMonth() % 3)) s.day++;
  }
  if (step === 76) {
    const seats = [
      { n: "Me", k: "founder" },
      { n: "Eva", k: "investor", firm: "Seedcamp" },
      { n: "Tom", k: "independent" },
      { n: "Ada", k: "investor", firm: "Accel" },
    ].slice(0, r.int(1, 4));
    s.board = maybe(0.8, {
      seats,
      conf: r.pick([5, 20, 36, 44, 70, 100]),
      target: maybe(0.8, { from: s.day - 91, mrr0: 1, mrr: r.pick([1_000, 50_000, 9e6]) }),
      hist: Array.from({ length: r.pick([0, 3, 12]) }, () => ({ d: 1, mrr: 2, target: 3, conf: 4 })),
      since: s.day - r.pick([100, 800]),
      warned: maybe(0.7, s.day - 91),
      budgetOk: maybe(0.2, dateOf(s).getFullYear()),
    }) as GameState["board"];
    s.rounds = maybe(
      0.7,
      ["angel", "seed", "A", "B"].slice(0, r.int(0, 4)).map((k, i) => ({ k, l: k, day: 9 + i, inv: 1e5, pre: 1e6, by: `Fund ${i}` })),
    ) as GameState["rounds"];
    s.budget = maybe(0.8, {
      y: dateOf(s).getFullYear() - r.pick([0, 0, 0, 1]),
      lines: { "team:t0": r.pick([1_000, 9e5]), tools: 7 },
      day: 1,
    }) as GameState["budget"];
    s.jobClauses = maybe(0.5, { nc: 12, ip: true, conf: true }) as GameState["jobClauses"];
  }
  if (step === 77) {
    const ago = () => s.day - r.int(1, 130);
    const today = dateOf(s, s.day - 1);
    const q = `${today.getFullYear()} Q${Math.floor(today.getMonth() / 3) + 1}`;
    if (r.chance(0.1)) s.people = s.people.filter((p) => p.founder);
    for (const p of s.people) {
      p.workDays = r.pick([5, 60, 200]);
      p.rec = { "Backend work": r.int(0, 400), "Bugs fixed": 7 };
      if (r.chance(0.1)) (p.log ??= []).push({ d: ago(), k: "promo", t: "Promoted to Senior", sal: p.salary });
      const day = ago();
      Object.assign(p, { acquired: undefined, acqFrom: undefined, acqDeal: undefined });
      if (r.chance(0.05)) Object.assign(p, { acquired: day, acqFrom: r.pick([undefined, "Nube"]), acqDeal: r.pick([undefined, "deal1"]) });
    }
    for (const p of s.products) {
      Object.assign(p, {
        acquired: maybe(0.3, ago()),
        acqFrom: r.pick([undefined, "Nube", "Zeta"]),
        acqDeal: r.pick([undefined, "deal1", "deal2"]),
      });
      p.launchDay = maybe(0.4, ago());
      p.hist = [200, 100, 60, 5].map((d) => ({ d: s.day - d, mrr: r.int(0, 9_000), users: 5, rating: 4, bugs: 3 })) as typeof p.hist;
      p.features.forEach((f) => Object.assign(f, r.chance(0.2) ? { status: "done", shipped: ago() } : {}));
    }
    const kinds = ["bought", "merged", "sold", "closed", "footprint"] as const;
    s.maHistory = maybe(
      0.7,
      Array.from({ length: r.int(0, 5) }, (_, i) => ({
        id: `ma${i}`,
        day: ago(),
        kind: r.pick(kinds),
        subId: maybe(0.4, r.pick(["x1", s.subs?.[0]?.id ?? "x2"])),
        targetId: maybe(0.5, r.pick(["deal1", "deal2"])),
        targetName: maybe(0.7, name()),
        what: maybe(0.5, "a payroll tool"),
        price: maybe(0.8, r.int(1, 90) * 10_000),
        heads: maybe(0.5, r.int(1, 40)),
        productIds: maybe(0.5, [s.products[0]?.id ?? "p", "gone"]),
        productNames: maybe(0.4, ["Uno", "Dos", "Uno"]),
        employeeIds: maybe(
          0.4,
          s.people.slice(1, 4).map((p) => p.id),
        ),
      })),
    ) as GameState["maHistory"];
    s.rounds = maybe(0.6, [{ k: "A", l: "Series A", day: ago(), inv: 2e6, pre: 8e6, by: "Accel" }]) as GameState["rounds"];
    s.propHist = Object.fromEntries(
      Array.from({ length: r.int(0, 5) }, (_, i) => [
        `h${i}`,
        {
          id: `h${i}`,
          name: r.pick(["Calle Mayor 3, Madrid", "Hub"]),
          kind: r.pick(["office", "cowork", "home"]),
          city: maybe(0.8, r.pick(CITIES).id),
          ev: [
            { d: ago(), t: r.pick(["Bought for x", "Leased"]) },
            { d: ago(), t: r.pick(["Sold for x", "Left"]) },
          ].slice(0, r.int(0, 2)),
          vals: [],
          closed: maybe(0.4, ago()),
        },
      ]),
    ) as unknown as GameState["propHist"];
    s.entities = maybe(0.5, [{ cc: "PT", kind: "sub", opened: 1, ready: ago() }]) as GameState["entities"];
    if (s.world) s.world.rankHist = [300, 95, 80, 40, 2].map((d) => [s.day - d, r.int(1, 9_000)] as [number, number]).slice(r.int(0, 4));
    s.gigHist = s.gigHist.slice(0, r.int(0, 4)).map((g) => ({ ...g, day: ago(), pay: r.int(1, 9) * 1_000 }));
    s.exits = (s.exits ?? []).slice(0, 8).map((x) => ({ ...x, d: ago(), kind: r.pick(["resigned", "poached", "let go"]) }));
    const heads = r.int(1, 60);
    s.monthly.slice(-5).forEach((m, i, all) => {
      const d = new Date(today.getFullYear(), today.getMonth() - (all.length - 1 - i), 1);
      m.label = `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]} ${d.getFullYear()}`;
      m.heads = maybe(0.9, heads + i);
    });
    if (s.exec) {
      s.exec.hist = maybe(0.5, [{ q, okrs: s.exec.props.map((o) => ({ ...o, score: maybe(0.8, r.next()) })), avg: r.next() }]) ?? [];
      if (r.chance(0.5)) s.exec.q = q;
    }
    s.qStars = maybe(
      0.6,
      Object.fromEntries(Array.from({ length: r.pick([1, 40]) }, (_, i) => [`${1950 + i} Q1`, []])),
    ) as GameState["qStars"];
    if (s.qStars && r.chance(0.1)) s.qStars[q] = [];
  }
}
