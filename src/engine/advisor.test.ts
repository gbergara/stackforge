// [#335] Deterministic company advisor: portfolio ceilings, one-off roll-off, resource allocation and no-network advice.
import { describe, expect, it } from "vitest";
import { advisorReport } from "./advisor";
import { act } from "./actions";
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
    expect(ids).toContain("no-marketing");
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
});
