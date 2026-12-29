// [#335] Deterministic company advisor: portfolio ceilings, one-off roll-off, resource allocation and no-network advice.
import { runway } from "./runway";
import { describe, expect, it } from "vitest";
import { ADVISOR_AREAS, advisorDone, advisorReport, advisorSeat } from "./advisor";
import { act } from "./actions";
import { teamNeeds } from "./leadership";
import { proposals, planFor, executor, type Okr } from "./exec";
import { newGame } from "./index";
import { registerNow } from "./incorporation";
import { createProduct } from "./products";
import { makePerson } from "./hiring";
import type { MonthClose, Product } from "./types";

function base() {
  const s = newGame(335, "mad", "AdvisorCo", 2013);
  s.savings += 3000;
  registerNow(s, "AdvisorCo", "llc");
  s.cash = 30_000_000;
  s.monthly = [];
  return s;
}
function liveProduct(s: ReturnType<typeof base>, name: string, extra: Partial<Product> = {}): Product {
  const p = createProduct(s, {
    name,
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "shared" },
    features: ["Invoicing"],
    industry: "realestate",
  } as never);
  p.stage = "live";
  p.users = 50_000;
  p.paying = 2_000;
  p.price = 50;
  p.mrr = 100_000;
  p.rating = 4.7;
  p.ratingNow = 4.7;
  p.gtm = { marketing: 0, sales: 1, support: 2, ops: 0.5, sre: 0, sec: 0 };
  p.gtmAvg = { marketing: 0, sales: 1 };
  p.hist = [{ d: s.day, users: 60_000, mrr: 80_000, rating: 4.7, bugs: 0 }];
  Object.assign(p, extra);
  return p;
}
function month(label: string, rev: number, assetSale = 0, mrr = 2_000_000): MonthClose {
  return {
    label,
    rev,
    cost: rev * 0.55,
    books: { rev: assetSale ? { "Asset sales|Sold": assetSale } : {}, exp: {}, capex: 0, fin: 0, days: 30 },
    heads: 50,
    cash: 30_000_000,
    savings: 3000,
    mrr,
    debt: 0,
    day: 0,
  } as MonthClose;
}

describe("[#335] company advisor", () => {
  it("flags one-off revenue, organic stall, industry/ceiling traps, missing marketing and resource imbalance", () => {
    const s = base();
    const p = liveProduct(s, "LockedApp", { gtm: { marketing: 0, sales: 1, support: 20, ops: 0.5, sre: 0, sec: 0 } });
    s.products.push(
      p,
      liveProduct(s, "LockedApp Two", { name: "LockedApp Two" }),
      liveProduct(s, "LockedApp Three", { name: "LockedApp Three" }),
    );
    // A lot of support and build people, almost no growth people.
    const workers = Array.from({ length: 30 }, (_, i) =>
      makePerson(
        s,
        { name: `Worker ${i}`, cc: "ES", sk: [70, 50, 40, 40], techs: ["PHP"], trait: "Calm" },
        i < 5 ? "support" : "fullstack",
        2000,
      ),
    );
    workers.forEach((x) => {
      x.hired = s.day - 200;
      x.eng = "employee";
      s.people.push(x);
    });
    s.teams.push({
      id: "tsupport",
      name: "Huge support",
      color: "#888",
      members: workers.slice(0, 5).map((x) => x.id),
      duties: ["support"],
      alloc: [{ target: { kind: "product", id: p.id }, share: 1 }],
    } as never);
    s.teams.push({
      id: "tbuild",
      name: "Huge build",
      color: "#888",
      members: workers.slice(5).map((x) => x.id),
      duties: ["build"],
      alloc: [{ target: { kind: "product", id: p.id }, share: 1 }],
    } as never);
    s.jobs.push(
      {
        id: "js1",
        role: "support",
        lvl: 1,
        sal: 900,
        remote: "hybrid",
        lang: "",
        chan: "board",
        team: "tsupport",
        posted: s.day - 200,
        apps: [],
      } as never,
      {
        id: "js2",
        role: "support",
        lvl: 1,
        sal: 900,
        remote: "hybrid",
        lang: "",
        chan: "board",
        team: "tsupport",
        posted: s.day - 20,
        apps: [],
      } as never,
      {
        id: "js3",
        role: "backend",
        lvl: 1,
        sal: 1200,
        remote: "hybrid",
        lang: "",
        chan: "board",
        team: "tsupport",
        posted: s.day - 20,
        apps: [],
      } as never,
    );
    Object.assign(s.delegate, { vacation: true, promotions: true, headcount: true, budget: true });
    s.monthly = [
      month("May 2012", 4_000_000),
      month("Jun 2012", 4_000_000),
      month("Jul 2012", 4_000_000),
      month("Aug 2012", 4_000_000),
      month("Sep 2012", 4_000_000),
      month("Oct 2012", 4_000_000),
      month("Nov 2012", 4_100_000, 10_000_000),
      month("Dec 2012", 3_500_000),
      month("Jan 2013", 3_400_000),
      month("Feb 2013", 3_300_000),
      month("Mar 2013", 3_200_000),
      month("Apr 2013", 3_100_000),
    ];
    const r = advisorReport(s);
    const ids = r.findings.map((f) => f.id);
    expect(ids).toContain("one-off-cliff");
    expect(ids).toContain("organic-stall");
    expect(ids).toContain("portfolio-ceiling");
    expect(ids).toContain("industry-locks");
    expect(ids).not.toContain("no-marketing"); // [#351] full markets: marketing would bring nobody
    expect(ids).toContain("support-overcapacity");
    expect(ids).toContain("build-overcapacity");
    expect(ids).toContain("no-new-product");
    expect(r.metrics.oneOffTTM).toBe(10_000_000);
    expect(r.products[0]).toMatchObject({ name: "LockedApp", atCeiling: true, industry: "realestate", marketing: 0 });
    expect(r.chair).toMatchObject({ seat: "Founder", held: false });
    expect(ids).toContain("no-cpo");
    expect(ids).toContain("management-delegation");
    const again = advisorReport(s);
    expect(again.findings.map((f) => [f.id, f.title])).toEqual(r.findings.map((f) => [f.id, f.title]));
    const switchAction = r.actions.find((a) => a.id === `industry-${p.id}`);
    expect(switchAction).toMatchObject({ horizon: "now", act: { t: "industry", industry: "" } });
    expect(act(s, switchAction!.act!)).toBe("");
    expect(s.products.find((x) => x.id === p.id)!.industry).toBeUndefined();
    const closePosts = r.actions.find((a) => a.id === "close-support-posts");
    expect(closePosts?.act).toMatchObject({ t: "closeJobs" });
    expect(act(s, closePosts!.act!)).toContain("Closed 2");
    expect(s.jobs.map((j) => j.id)).toEqual(["js3"]);
  });

  it("gives a clean bill when products have headroom, marketing and manageable support", () => {
    const s = base();
    const p = liveProduct(s, "OpenApp", { users: 500, paying: 20, mrr: 500, industry: undefined });
    p.gtm = { marketing: 2, sales: 2, support: 0.04, ops: 0.2, sre: 0, sec: 0 };
    p.gtmAvg = { marketing: 2, sales: 2 };
    delete p.industry;
    s.products.push(p);
    for (let i = 0; i < 12; i++) s.monthly.push(month(`M${i}`, 1_000_000 + i * 100_000));
    const r = advisorReport(s);
    const ids = r.findings.map((f) => f.id);
    expect(ids).not.toContain("one-off-cliff");
    expect(ids).not.toContain("organic-stall");
    expect(ids).not.toContain("portfolio-ceiling");
    expect(ids).not.toContain("support-overcapacity");
    expect(r.products[0]).toMatchObject({ atCeiling: false });
  });

  it("suggests spinning out or redeploying unprofitable client work", () => {
    const s = base();
    const p = liveProduct(s, "OpenApp", { users: 500, paying: 20, mrr: 500, industry: undefined });
    p.gtm = { marketing: 2, sales: 2, support: 0.5, ops: 0.2, sre: 0, sec: 0 };
    delete p.industry;
    s.products.push(p);
    const workers = Array.from({ length: 6 }, (_, i) => {
      const w = makePerson(s, { name: `Client ${i}`, cc: "ES", sk: [70, 50, 40, 40], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
      w.hired = s.day - 200;
      w.eng = "employee";
      s.people.push(w);
      return w;
    });
    s.teams.push({
      id: "tclients",
      name: "External",
      color: "#888",
      members: workers.map((w) => w.id),
      focus: "clients",
      duties: ["clients"],
      alloc: [],
    } as never);
    for (let i = 0; i < 12; i++) s.monthly.push(month(`M${i}`, 1_000_000 + i * 20_000));
    // only tiny client receipts
    s.monthly[s.monthly.length - 1].books.rev = { "Client work|Invoices": 1000 };
    const r = advisorReport(s);
    expect(r.findings.map((f) => f.id)).toContain("client-work-return");
    expect(r.metrics.clientPeople).toBe(6);
    expect(r.metrics.clientRevenue).toBe(1000);
  });

  it("delegated managers stop asking for overstaffed support and saturated-product builders", () => {
    const s = base();
    const p = liveProduct(s, "Saturated", { rating: 4.8, ratingNow: 4.8 });
    p.gtm = { marketing: 0, sales: 1, support: 20, ops: 0.5, sre: 0, sec: 0 };
    for (let i = 0; i < 5; i++) p.features.push({ ...p.features[0], id: `req${i}`, status: "todo", origin: "request" } as never);
    const mk = (name: string, role: "support" | "backend") =>
      makePerson(s, { name, cc: "ES", sk: [60, 60, 60, 60], techs: ["PHP"], trait: "Calm" }, role, 2500);
    const sup = [mk("Sup One", "support"), mk("Sup Two", "support")],
      dev = mk("Dev One", "backend");
    for (const x of [...sup, dev]) {
      x.hired = s.day - 200;
      x.eng = "employee";
      s.people.push(x);
    }
    const tsup = {
      id: "tsup",
      name: "Support",
      color: "#888",
      members: sup.map((x) => x.id),
      duties: ["support"],
      alloc: [{ target: { kind: "product", id: p.id }, share: 1 }],
    } as never;
    const tdev = {
      id: "tdev",
      name: "Product squad",
      color: "#888",
      members: [dev.id],
      duties: ["build"],
      alloc: [{ target: { kind: "product", id: p.id }, share: 1 }],
    } as never;
    s.teams.push(tsup, tdev);
    expect(teamNeeds(s, tsup).some((n) => n.role === "support")).toBe(false);
    expect(["backend", "fullstack", "designer"].some((r) => teamNeeds(s, tdev).some((n) => n.role === r))).toBe(false);
    // A stale large headcount target must not fill its gap with the current support/build mix.
    const old = {
      id: "hold",
      who: "",
      seat: "Head of People",
      title: "Grow the team to 70 people",
      why: "",
      kind: "heads",
      base: 60,
      target: 75,
      dir: 1,
    } as Okr;
    const jobs = planFor(s, old).filter((st) => st.key.startsWith("jobs:"));
    expect(jobs.some((st) => st.key.startsWith("jobs:support:"))).toBe(false);
    expect(jobs).toHaveLength(0);
  });

  it("the CPO owns the advisor goal and adopting it puts actionable steps in the quarterly plan", () => {
    const s = base();
    const p = liveProduct(s, "CPOApp");
    p.gtm = { marketing: 0, sales: 1, support: 20, ops: 0.5, sre: 0, sec: 0 };
    s.products.push(p);
    const cpo = makePerson(s, { name: "Ada Product", cc: "ES", sk: [70, 80, 70, 90], techs: ["PHP"], trait: "Calm" }, "pm", 7000);
    Object.assign(cpo, { track: "mgr", level: 7, lead: 100, hired: s.day - 200, eng: "employee" });
    s.people.push(cpo);
    expect(advisorReport(s).chair).toMatchObject({ seat: "CPO", name: cpo.name, held: true });
    const advProp = proposals(s).find((o) => o.kind === "advisor");
    expect(advProp).toMatchObject({ seat: "Chief Product Officer", who: cpo.id });
    s.jobs.push({
      id: "js1",
      role: "support",
      lvl: 1,
      sal: 900,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: "t0",
      posted: s.day - 20,
      apps: [],
    } as never);
    s.exec = { q: "2013 Q1", day: s.day, props: [], picked: [], held: true, hist: [] };
    const msg = act(s, { t: "advisorAdopt" });
    expect(msg).toContain("Advisor plan added");
    const goal = s.exec!.props.find((o) => o.kind === "advisor")!;
    expect(goal).toMatchObject({ who: cpo.id, seat: "Chief Product Officer" });
    expect(s.exec!.picked).toContain(goal.id);
    const close = goal.steps!.find((st) => st.key === "advisor:close-support-posts")!;
    expect(executor(s, close)?.id).toBe(cpo.id);
    expect(act(s, { t: "okrStep", okr: goal.id, step: close.id })).toContain("Closed 1");
    expect(s.jobs).toHaveLength(0);
    expect(close.done).toBe(true);
    // Adopting again refreshes instead of duplicating and keeps completed ticks on actions still in the plan.
    const ind = goal.steps!.find((st) => st.key.startsWith("advisor:industry-"))!;
    act(s, { t: "okrMark", okr: goal.id, step: ind.id, v: true });
    act(s, { t: "advisorAdopt" });
    const again = s.exec!.props.filter((o) => o.kind === "advisor");
    expect(again).toHaveLength(1);
    expect(again[0].steps!.find((st) => st.key === ind.key)?.done).toBe(true);
  });

  it("adopting the advisor plan into a full quarter replaces a headcount goal first", () => {
    const s = base();
    s.meSeat = "product";
    liveProduct(s, "PlanApp");
    const picked: Okr[] = [0, 1, 2, 3, 4].map((i) => ({
      id: `d${i}`,
      who: s.people[0].id,
      seat: "CEO",
      title: i === 2 ? "Grow the team to 90 people" : `Goal ${i}`,
      why: "",
      kind: i === 2 ? "heads" : "rev",
      base: 0,
      target: 1,
      dir: 1,
    }));
    s.exec = { q: "2013 Q1", day: s.day, props: picked, picked: picked.map((o) => o.id), held: true, hist: [] };
    const msg = act(s, { t: "advisorAdopt" });
    expect(msg).toContain("Grow the team to 90 people");
    expect(s.exec!.props.some((o) => o.id === "d2")).toBe(false);
    expect(s.exec!.picked).toHaveLength(5);
    expect(s.exec!.props.some((o) => o.kind === "advisor" && s.exec!.picked.includes(o.id))).toBe(true);
  });

  // [#351]
  const ids = (s: ReturnType<typeof base>) => advisorReport(s).findings.map((f) => f.id);
  const lossy = (s: ReturnType<typeof base>, cash: number) => {
    s.cash = cash;
    s.people.forEach((p, i) => (p.salary = i ? 0 : 30_000)); // [#352] costs are today's; client work is the 3-month average
    s.monthly = [1, 2, 3].map((i) => month(`M${i}`, 10_000));
  };
  it("warns about cash before it runs out, and not when the company makes money", () => {
    const s = base();
    lossy(s, 40_000);
    let r = advisorReport(s);
    expect(r.metrics.runway).toBeCloseTo(runway(s), 5);
    expect(r.metrics.runway).toBeGreaterThan(1);
    expect(r.metrics.runway).toBeLessThan(2);
    expect(r.findings[0]).toMatchObject({ id: "runway", severity: "critical", area: "money" });
    expect(r.actions[0]).toMatchObject({ id: "stop-cash-drain", solves: "runway" });
    lossy(s, 250_000);
    expect(advisorReport(s).findings.find((f) => f.id === "runway")?.severity).toBe("warn");
    s.monthly = [1, 2, 3].map((i) => ({
      ...month(`M${i}`, 90_000),
      books: { rev: { "Client work|Invoices": 90_000 }, exp: {}, fin: 0, capex: 0, days: 30 },
    }));
    r = advisorReport(s);
    expect(r.metrics.runway).toBe(Infinity);
    expect(r.findings.some((f) => f.id === "runway")).toBe(false);
  });
  it("an asset sale doesn't hide that the business loses money", () => {
    const s = base();
    lossy(s, 60_000);
    const before = advisorReport(s).metrics.runway;
    s.monthly = [1, 2, 3].map((i) => month(`M${i}`, 505_000, 495_000));
    expect(advisorReport(s).metrics.runway).toBeCloseTo(before, 5);
  });
  it("a founder on the first day isn't told to build a sales department", () => {
    const s = newGame(1, "mad", "", 1996);
    expect(advisorReport(s).actions).toEqual([]);
  });
  it("compares half-years only when both are complete", () => {
    const s = base();
    for (let i = 0; i < 9; i++) s.monthly.push(month(`M${i}`, i < 3 ? 1_000_000 : 100_000));
    expect(ids(s)).not.toContain("organic-stall");
  });
  it("flags missing marketing for a product with room, tech debt and bugs, with a one-click fix that clears them", () => {
    const s = base();
    const p = liveProduct(s, "RoomApp", { users: 500, mrr: 5000, industry: undefined, debt: 80, bugs: 40, ratingNow: 2.8 });
    s.products.push(p);
    const r = advisorReport(s);
    expect(r.findings.map((f) => f.id)).toEqual(expect.arrayContaining(["no-marketing", `debt-${p.id}`, `bugs-${p.id}`]));
    for (const pre of ["pay-debt-", "fix-bugs-"]) {
      const a = r.actions.find((x) => x.id === pre + p.id)!;
      expect(advisorDone(s, a.id)).toBe(false);
      act(s, a.act!);
      expect(advisorDone(s, a.id)).toBe(true);
    }
  });
  it("every action solves a listed finding, isn't done yet, and every finding has an area with an owner entry", () => {
    const s = base();
    s.products.push(liveProduct(s, "A1", { debt: 90 }), liveProduct(s, "A2"), liveProduct(s, "A3", { price: 5 }));
    lossy(s, 40_000);
    const r = advisorReport(s),
      f = new Set(r.findings.map((x) => x.id));
    expect(r.actions.length).toBeGreaterThan(3);
    for (const a of r.actions) {
      expect(f.has(a.solves)).toBe(true);
      expect([a.id, advisorDone(s, a.id)]).toEqual([a.id, false]);
    }
    for (const x of r.findings) expect(ADVISOR_AREAS).toContain(x.area);
  });
  it("steps go to the seat that owns the area, or the CPO when it's empty", () => {
    const s = base();
    expect(advisorSeat(s, "pay-debt-p1")).toBe("product");
    const cto = makePerson(s, { name: "Tess Tech", cc: "ES", sk: [90, 60, 60, 60], techs: ["PHP"], trait: "Calm" }, "backend", 9000);
    Object.assign(cto, { track: "mgr", level: 7, lead: 90, hired: s.day - 200, eng: "employee" });
    s.people.push(cto);
    expect(advisorReport(s).owners.tech?.id).toBe(cto.id);
    expect(advisorSeat(s, "pay-debt-p1")).toBe("eng");
  });
});
