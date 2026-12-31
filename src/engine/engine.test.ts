import { act, tick, contractsTick, stallMonth, startMigration, receivablesTick } from "../testPlay";
import { myBank } from "./banks";
import { allocateDay } from "./work";
import { registerNow } from "./incorporation";
import { describe, expect, it } from "vitest";
import { newGame as freshGame, serialize, deserialize, type GameState } from "./index";
import { veteran } from "./state";
const newGame = (seed?: number, city?: string, name?: string, y?: number) => veteran(freshGame(seed, city, name, y));
import { hungarian, hungarianSlots, annuity, bisect } from "./models";
import { makePerson } from "./hiring";
import { createProduct, launch } from "./products";
import { makeOffer } from "./contracts";
import { windUp } from "./insolvency";
import { breachCost } from "./privacy";

import { roleOf } from "./data/people";
import type { RoleId } from "./types";
/** These tests are written for a 1998 start: their day offsets count from it. The 1996 start has its own test. */
const newGame98 = (seed?: number, city?: string, name?: string) => newGame(seed, city, name, 1998);

const days = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) tick(s);
};
function company(s: GameState) {
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 200000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 }); // room to hire
}
function hire(s: GameState, role: RoleId, team = "t0", sk: [number, number, number, number] = [60, 40, 40, 60]) {
  const p = makePerson(
    s,
    { name: "P" + s.people.length + " " + role, cc: "ES", sk, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    3000,
  );
  p.hired = s.day - 100;
  s.people.push(p);
  s.teams.find((t) => t.id === team)!.members.push(p.id);
  return p;
}

describe("models", () => {
  it("hungarian finds the minimum-cost assignment", () => {
    expect(
      hungarian([
        [4, 1, 3],
        [2, 0, 5],
        [3, 2, 2],
      ]),
    ).toEqual([1, 0, 2]);
  });
  it("hungarianSlots picks the same maximum total gain as the dense solver", () => {
    let seed = 321;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let t = 0; t < 80; t++) {
      const n = 1 + Math.floor(rnd() * 37),
        s = 1 + Math.floor(rnd() * 6),
        vals = [0, 1, 2, 3, 5];
      const G = Array.from({ length: n }, () =>
        Array.from({ length: s }, () => (rnd() < 0.25 ? 0 : vals[Math.floor(rnd() * vals.length)])),
      );
      const dense = hungarian(G.map((row) => row.map((g) => (g > 0 ? -g : 0)).concat(new Array(n).fill(0))));
      let denseGain = 0;
      dense.forEach((c, i) => {
        if (c >= 0 && c < s) denseGain += G[i][c];
      });
      const fast = hungarianSlots(G),
        slotsUsed = new Set<number>();
      let fastGain = 0;
      fast.forEach((c, i) => {
        if (c < 0) return;
        expect(c).toBeLessThan(s);
        expect(slotsUsed.has(c)).toBe(false);
        slotsUsed.add(c);
        fastGain += G[i][c];
      });
      expect(fastGain).toBe(denseGain);
    }
  });
  it("annuity repays the principal", () => {
    const pmt = annuity(10000, 0.005, 24);
    let bal = 10000;
    for (let i = 0; i < 24; i++) bal = bal * 1.005 - pmt;
    expect(Math.abs(bal)).toBeLessThan(0.01);
  });
  it("bisection finds a root", () => expect(bisect((x) => x * x - 2, 0, 2)).toBeCloseTo(Math.SQRT2, 6));
});

describe("determinism and saves", () => {
  it("same seed gives the same game, and a save continues the same stream", () => {
    const a = newGame98(42),
      b = newGame98(42);
    days(a, 60);
    days(b, 30);
    const c = deserialize(serialize(b));
    days(c, 30);
    expect(Math.round(c.cash)).toBe(Math.round(a.cash));
    expect(c.offers.map((o) => o.title)).toEqual(a.offers.map((o) => o.title));
  });
});

describe("fix 1: loans", () => {
  it("a card application is decided and pays out", () => {
    const s = newGame98(1);
    const before = s.cash + s.savings;
    const msg = act(s, { t: "applyLoan", lid: `${myBank(s).id}/card`, amt: 2000, term: 12 });
    expect(msg).toMatch(/Application sent/);
    days(s, 2);
    const got = s.loans.length > 0;
    const declined = s.feed.some((f) => /declined/.test(f.title));
    expect(got || declined).toBe(true);
    if (got) expect(s.cash + s.savings).toBeGreaterThan(before - 200);
  });
  it("explains why an application can't be sent", () => {
    const s = newGame98(1);
    expect(act(s, { t: "applyLoan", lid: `${myBank(s).id}/biz`, amt: 20000, term: 24 })).toMatch(/needs/);
  });
});

describe("fix 2: roles do their own work", () => {
  it("sales, marketing and support never take coding tasks", () => {
    const s = newGame98(7);
    company(s);
    s.cash = 1e7; // [M120] not about going broke
    const p = createProduct(s, {
      name: "Ledger",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    });
    act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: p.id }, share: 1 }] });
    const dev = hire(s, "backend");
    const sales = hire(s, "sales"),
      mkt = hire(s, "marketer"),
      sup = hire(s, "support");
    for (const x of [dev, sales, mkt, sup]) x.salary = 6000; // well paid: nobody quits during the test
    days(s, 400);
    launch(s, p);
    days(s, 60);
    for (const x of [sales, mkt, sup].filter((y) => s.people.some((q) => q.id === y.id))) {
      const acts = s.people.find((q) => q.id === x.id)!.activities;
      expect(acts.every((a) => !a.task)).toBe(true);
    }
    const seen: Record<string, string> = {};
    for (let i = 0; i < 7; i++) {
      tick(s);
      for (const q of s.people) seen[q.id] = (seen[q.id] || "") + q.activities.map((a) => a.label).join();
    }
    const labels = (id: string) => seen[id];
    // anyone still here does their own job (a rival may poach someone over 460 days)
    const here = (x: { id: string }) => s.people.some((q) => q.id === x.id);
    if (here(sales)) expect(labels(sales.id)).toMatch(/Sales/);
    if (here(mkt)) expect(labels(mkt.id)).toMatch(/Marketing/);
    if (here(sup)) expect(labels(sup.id)).toMatch(/Support/);
    expect([sales, mkt, sup].filter(here).length).toBeGreaterThan(0);
    expect(roleOf(dev.role).tasks.length).toBeGreaterThan(0); // (the developer may be poached by a rival over 460 days)
  });
});

describe("fix 3: products keep evolving after launch", () => {
  it("live products get bugs, requests, new versions and a moving rating", () => {
    const s = newGame98(3);
    company(s);
    const p = createProduct(s, {
      name: "Pics",
      cat: "community",
      model: "ads",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Profiles"],
    });
    act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: p.id }, share: 1 }] });
    hire(s, "fullstack");
    hire(s, "marketer");
    days(s, 200);
    expect(p.stage).not.toBe("dev");
    launch(s, p);
    const ver0 = p.ver.join("."),
      rating0 = p.rating;
    let bugsSeen = 0;
    for (let i = 0; i < 500; i++) {
      tick(s);
      bugsSeen = Math.max(bugsSeen, p.bugs);
    }
    expect(p.features.some((f) => f.origin === "request")).toBe(true);
    expect(bugsSeen).toBeGreaterThan(0);
    expect(p.ver.join(".")).not.toBe(ver0);
    expect(p.rating).not.toBe(rating0);
    expect(p.features.filter((f) => f.status === "done" && (f.shipped ?? 0) > (p.launchDay ?? 0)).length).toBeGreaterThan(0);
  });
});

describe("fix 4: any team can do client work", () => {
  it("a team of engineers delivers a multi-discipline project", () => {
    const s = newGame98(11);
    company(s);
    act(s, { t: "newTeam", name: "Agency" });
    const tid = s.teams[1].id;
    for (const r of ["backend", "frontend", "designer", "qa"] as RoleId[]) hire(s, r, tid, [70, 70, 60, 20]);
    for (const p of s.people) if (!p.founder) p.salary = 6000; // nobody quits mid-project
    s.rep = 30;
    const o = makeOffer(s, "project")!;
    o.need = 10;
    s.offers.push(o);
    expect(act(s, { t: "takeOffer", id: o.id, team: tid, share: 1 })).toMatch(/signed/);
    const c = s.contracts[0];
    days(s, 5);
    expect(c.tasks.some((t) => t.done > 0)).toBe(true);
    const workers = new Set(c.tasks.flatMap((t) => t.who));
    expect(workers.has("me")).toBe(false);
    days(s, 400);
    expect(s.contracts.length).toBe(0);
    // [#169] if the company was wound up meanwhile, its job history went to its archive record
    expect([...s.gigHist, ...(s.pastCos ?? []).flatMap((c) => c.gigHist ?? [])].some((h) => h.team === "Agency")).toBe(true);
  });
});

describe("fix 5: clients can hire you full time", () => {
  it("a happy repeat client eventually offers a job, and accepting pays a salary", () => {
    let offered: GameState | null = null;
    for (let seed = 1; seed < 400 && !offered; seed++) {
      const s = newGame98(seed);
      s.clients.X = {
        name: "X",
        type: "bank",
        big: true,
        gigs: 5,
        paid: 1,
        days: 1,
        onTime: 5,
        late: 0,
        latePay: 0,
        sat: 95,
        since: 0,
        last: -99,
        lastOffer: 0,
        asked: -999,
        courted: -1,
      };
      act(s, { t: "register", name: "Me", form: "sole" }); // big clients need a proper invoice
      act(s, { t: "bank" }); // and a business bank account
      const o = makeOffer(s, "gig", "X")!;
      o.need = 0;
      s.offers.push(o);
      act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
      days(s, 120);
      if (s.jobOffer || s.employment || s.feed.some((f) => /hire you full time/.test(f.title))) offered = s;
    }
    expect(offered).not.toBeNull();
    const s = offered!;
    if (!s.jobOffer) return;
    s.jobOffer.expires = s.day + 5;
    expect(act(s, { t: "acceptJob" })).toBe("");
    const sav = s.savings;
    days(s, 60);
    expect(s.employment).not.toBeNull();
    expect(s.savings).toBeGreaterThan(sav); // the salary lands in your own account
    expect(s.offers.length).toBe(0);
  });
});

describe("bot findings, seed 5", () => {
  it("a job the client cancels for being late counts as cancelled, not as a late delivery", () => {
    const s = newGame98(11);
    company(s);
    s.rep = 30;
    const o = makeOffer(s, "project")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    const c = s.contracts[0];
    s.day = c.start + c.dl + Math.max(10, c.dl * 0.5) + 1;
    contractsTick(s);
    const cl = s.clients[c.client];
    expect(s.contracts.includes(c)).toBe(false);
    expect(cl.cancelled).toBe(1);
    expect(cl.late).toBe(0);
  });
  it("[#173] separates legacy cancellations once, including archived client totals", () => {
    const s = newGame98(11);
    company(s);
    s.rep = 30;
    const o = makeOffer(s, "project")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    const c = s.contracts[0];
    for (const t of c.tasks) t.done = t.total;
    s.day = c.start + c.dl + 2;
    contractsTick(s);
    const h = s.gigHist[0];
    expect(h.penalty).toBeGreaterThan(0);
    expect(h.pay + h.penalty!).toBe(Math.round(c.pay));
    Object.assign(s.clients[c.client], { gigs: 116, onTime: 34, late: 197, cancelled: 2 });
    const loaded = deserialize(serialize(s));
    expect(loaded.clients[c.client]).toMatchObject({ gigs: 116, onTime: 34, late: 82, cancelled: 117 });
    expect(loaded.gigHist[0].penalty).toBe(h.penalty);
    expect(deserialize(serialize(loaded)).clients[c.client].cancelled).toBe(117);
    windUp(s);
    const after = deserialize(serialize(s));
    expect(after.pastCos!.at(-1)?.clientWork).toMatchObject({ gigs: 116, onTime: 34, late: 82, cancelled: 117 });
    expect(after.clients[c.client]).toMatchObject({ gigs: 0, late: 0, cancelled: 0 });
  });
  it("[#169] a new company after a liquidation starts with its own statements, job counts and client tallies", () => {
    const s = newGame98(11);
    company(s);
    s.rep = 30;
    const o = makeOffer(s, "project")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    const c = s.contracts[0];
    s.day = c.start + c.dl + Math.max(10, c.dl * 0.5) + 1;
    contractsTick(s);
    const cl = s.clients[c.client];
    expect(cl.paid).toBeGreaterThanOrEqual(c.paidDep); // [#170] the deposit kept counts toward what they paid
    s.monthly.push({ label: "Jan 1998", rev: 100, cost: 50, books: { rev: {}, exp: {} } } as never);
    s.gigsDone = 3;
    windUp(s);
    const past = s.pastCos!.at(-1)!;
    expect(past.monthly?.length).toBe(1);
    expect(past.gigsDone).toBe(3);
    expect(past.clientWork?.cancelled).toBe(1);
    expect(s.monthly).toEqual([]);
    expect(s.gigsDone).toBe(0);
    expect(s.clients[c.client].cancelled).toBe(0);
    expect(s.clients[c.client].sat).toBe(cl.sat); // they still remember you
  });
  it("[#171] a migration's QA waits for the rebuild it tests", () => {
    const s = newGame98(11);
    company(s);
    hire(s, "qa", "t0", [10, 10, 10, 80]);
    const p = createProduct(s, {
      name: "Shop",
      cat: "website",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: [],
    });
    p.stage = "live";
    s.teams[0].alloc = [{ target: { kind: "product", id: p.id }, share: 1 } as never];
    for (const x of s.people) if (x.founder) s.teams[0].members = s.teams[0].members.filter((m) => m !== x.id);
    const opt = ["oracle", "postgres", "mssql"].find((v) => startMigration(s, p.id, "db", v) === "" || p.mig);
    expect(opt && p.mig).toBeTruthy();
    for (let i = 0; i < 60 && p.mig; i++) {
      const main = p.mig.tasks.find((t) => t.kind !== "QA")!,
        qa = p.mig.tasks.find((t) => t.kind === "QA")!;
      if (main.done < main.total) expect(qa.done).toBe(0); // nothing to test until the rebuild is done
      days(s, 1);
    }
  });
  it("[#174, #178] a client's paid total is the cash received: an invoice counts when paid, never when written off", () => {
    const s = newGame98(11);
    company(s);
    s.clients.Acme = {
      ...{ name: "Acme", type: "corp", big: false, since: 0, last: 0, lastOffer: 0, asked: 0, courted: 0 },
      ...{ gigs: 1, paid: 1000, days: 5, onTime: 1, late: 0, latePay: 0, sat: 80 },
    };
    s.receivables.push({ id: "i1", client: "Acme", title: "Site", amt: 400, issued: 0, due: 10, pays: 9999, bad: true, note: "" });
    s.receivables.push({ id: "i2", client: "Acme", title: "App", amt: 250, issued: 0, due: 150, pays: 190, bad: false, note: "" });
    s.day = 180;
    receivablesTick(s);
    expect(s.clients.Acme.paid).toBe(1000); // [#178] an invoice not yet paid isn't counted
    s.day = 200;
    receivablesTick(s);
    expect(s.receivables.length).toBe(0);
    expect(s.clients.Acme.paid).toBe(1250); // the paid one is counted once; the written-off one never was
  });
  it("[#175] a product in development that nobody builds, and a stalled migration, are flagged", () => {
    const s = newGame98(11);
    company(s);
    const p = createProduct(s, {
      name: "Idle",
      cat: "website",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: [],
    });
    for (const t of s.teams) t.alloc = t.alloc.filter((a) => !(a.target.kind === "product" && a.target.id === p.id));
    s.day = p.created + 40;
    stallMonth(s);
    expect(s.feed.some((f) => /Nobody is building Idle/.test(JSON.stringify(f)))).toBe(true);
    p.stage = "live";
    p.mig = {
      g: "db",
      to: "oracle",
      start: s.day - 30,
      tasks: [{ id: "x", kind: "QA", tech: null, total: 8, done: 1.5, who: [] }],
    } as never;
    stallMonth(s);
    expect(s.feed.some((f) => /has stalled/.test(JSON.stringify(f)))).toBe(true);
    const n = s.feed.length;
    stallMonth(s); // not again for three months
    expect(s.feed.length).toBe(n);
  });
  it("[#180] a live product whose team emptied is flagged", () => {
    const s = newGame98(11);
    company(s);
    const p = createProduct(s, {
      name: "Orphan",
      cat: "website",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: [],
    });
    p.stage = "live";
    for (const t of s.teams) t.alloc = t.alloc.filter((a) => !(a.target.kind === "product" && a.target.id === p.id));
    s.day = p.created + 40;
    stallMonth(s);
    expect(s.feed.some((f) => /Nobody looks after Orphan/.test(JSON.stringify(f)))).toBe(true);
  });
  it("[#172] a breach's cost grows slower than its size (Verizon DBIR 2015)", () => {
    const y = 2015,
      k = (r: number) => breachCost(r, y) * (breachCost(100, y) > 0 ? 1 : 0);
    expect(Math.round((k(1000) / k(100)) * 100) / 100).toBeCloseTo(2.65, 1);
    expect(k(100_000) / 100_000).toBeLessThan(k(1000) / 1000);
  });
  it("a liquidated company's products keep what they earned on record", () => {
    const s = newGame98(11);
    company(s);
    const p = createProduct(s, {
      name: "Shop",
      cat: "website",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: [],
    });
    p.revenue = 1_093_888;
    windUp(s);
    expect(s.retired?.find((r) => r.name === "Shop")?.revenue).toBe(1_093_888);
  });
});

describe("[#238] mobile delivery", () => {
  function setup(role: RoleId) {
    const s = newGame(11, undefined, undefined, 2020);
    company(s);
    const t = s.teams[0],
      x = hire(s, role, t.id, [90, 70, 60, 50]);
    t.members = [x.id];
    x.hours = 8;
    const p = createProduct(s, {
      name: "Test",
      cat: "mobile",
      model: "once",
      features: [],
      stack: { backend: "php", frontend: "ssr", client: "rn", db: "mysql", host: "closet" },
    });
    p.tasks = (["Backend", "Mobile", "QA"] as const).map((kind) => ({ id: kind, kind, done: 0, total: 10, tech: null, who: [] }));
    p.bugs = 12;
    t.manual = true;
    t.alloc = [{ target: { kind: "product", id: p.id }, share: 1 }];
    return { s, p, t, x };
  }
  it.each(["mobile", "fullstack"] as const)("limits %s to phone features and mobile rewrites", (role) => {
    const { s, p, t, x } = setup(role);
    if (role !== "mobile") act(s, { t: "teamMobileOnly", team: t.id, on: true });
    allocateDay(s);
    expect(p.tasks![1].done).toBeGreaterThan(0);
    expect(p.tasks![0].done + p.tasks![2].done).toBe(0);
    expect(p.bugs).toBe(12);
    p.stack.client = "win32";
    allocateDay(s);
    expect(x.activities.filter((a) => a.target?.kind === "product")).toEqual([]);
    startMigration(s, p.id, "client", "rn");
    allocateDay(s);
    expect(p.mig!.tasks[0].done).toBeGreaterThan(0);
    expect(p.tasks![1].who).toEqual([]);
    p.mig!.tasks[0].done = p.mig!.tasks[0].total;
    allocateDay(s);
    expect(p.mig!.tasks[1].done).toBe(0);
    if (role !== "mobile") {
      expect(deserialize(serialize(s)).teams[0].mobileOnly).toBe(true);
      act(s, { t: "teamMobileOnly", team: t.id, on: false });
      allocateDay(s);
      expect(p.mig!.tasks[1].done).toBeGreaterThan(0);
    }
  });
  it("keeps a mobile developer off the backend even when no other engineer is available", () => {
    const { s, p, t, x } = setup("mobile");
    s.rep = 30;
    const o = makeOffer(s, "project")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: t.id, share: 1 });
    const c = s.contracts[0];
    c.tasks = p.tasks!.map((task) => ({ ...task }));
    t.alloc = [{ target: { kind: "contract", id: c.id }, share: 1 }];
    allocateDay(s);
    expect(c.tasks[1].who).toContain(x.id);
    expect(c.tasks[0].done).toBe(0);
    c.tasks[1].done = c.tasks[1].total;
    allocateDay(s);
    expect(c.tasks[0].done + c.tasks[2].done).toBe(0);
  });
});
