// [#276] Permanent M&A record, old-save derivation, all-hands report/headline and employee provenance.
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { dealsMonth, type Deal } from "./acquisitions";
import { seedWorld } from "./ranking";
import { acquisitionRationale, acquisitionSource, maDeals, recordMaEvent } from "./maHistory";
import { quarterReport, highlights, quarters } from "./allhands";
import { windUp } from "./insolvency";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 276) {
  const s = newGame(seed, "mad", "Buyer", 2012);
  s.savings += 2000;
  registerNow(s, "Buyer", "llc");
  s.cash = 50_000_000;
  act(s, { t: "bank" });
  seedWorld(s);
  s.world!.deals = [];
  dealsMonth(s);
  s.day = 400;
  return s;
}
function deal(s: GameState): Deal {
  return s.world!.deals!.find((x) => x.products >= 2 && x.heads <= 40 && !x.firm) ?? s.world!.deals![0];
}
function acquireAsSub(s: GameState, d: Deal) {
  expect(act(s, { t: "buyCompany", id: d.id })).toBe("");
  return s.subs!.at(-1)!;
}

describe("[#276] M&A record and acquisition provenance", () => {
  it("records a purchase, its products and rationale, and later its integration on merge", () => {
    const s = setup();
    const d = deal(s);
    const sub = acquireAsSub(s, d);
    let deals = maDeals(s);
    let rec = deals.find((x) => x.key === sub.id)!;
    expect(rec).toBeTruthy();
    expect(rec.targetName).toBe(d.name);
    expect(rec.targetCc).toBe(d.cc);
    expect(rec.targetCity).toBe(d.city);
    expect(rec.founded).toBe(d.founded);
    expect(rec.price).toBe(d.price);
    expect(rec.status).toBe("subsidiary");
    expect(rec.productNames).toEqual(d.items!.map((t) => t.name));
    expect(rec.rationale).toBe(acquisitionRationale(s, d));
    expect(["growth", "market", "turnaround", "products", "expansion"]).toContain(rec.rationale);
    expect(rec.events.map((e) => e.kind)).toEqual(["bought"]);
    expect(act(s, { t: "mergeSub", id: sub.id })).toBe("");
    deals = maDeals(s);
    rec = deals.find((x) => x.key === sub.id)!;
    expect(rec.status).toBe("integrated");
    expect(rec.events.map((e) => e.kind)).toEqual(["bought", "merged"]);
    expect(rec.productIds).toHaveLength(d.products);
    expect(rec.employeeIds).toHaveLength(d.heads);
    expect(rec.teamName).toBe(d.name);
    for (const id of rec.productIds) {
      const p = s.products.find((x) => x.id === id)!;
      expect(p).toBeTruthy();
      expect(p.acqFrom).toBe(d.name);
      expect(p.acquired).toBe(s.day);
    }
    for (const id of rec.employeeIds) {
      const p = s.people.find((x) => x.id === id)!;
      expect(p.acqFrom).toBe(d.name);
      expect(p.acquired).toBe(s.day);
      const src = acquisitionSource(s, p)!;
      expect(src.name).toBe(d.name);
      expect(src.day).toBe(s.day);
    }
  });

  it("records a sale and keeps the product/people history after the company leaves your subsidiaries", () => {
    const s = setup(277);
    const d = deal(s);
    const sub = acquireAsSub(s, d);
    expect(act(s, { t: "sellSub", id: sub.id })).toBe("");
    const rec = maDeals(s).find((x) => x.key === sub.id)!;
    expect(rec.status).toBe("sold");
    expect(rec.events.map((e) => e.kind)).toEqual(["bought", "sold"]);
    expect(rec.price).toBe(d.price);
    expect(rec.productNames).toEqual(d.items!.map((t) => t.name));
    expect((s.subs ?? []).some((x) => x.id === sub.id)).toBe(false);
  });

  it("derives a minimal record from older saves with subsidiaries, acquired products and people", () => {
    const s = setup(278);
    // old save: a current subsidiary with no maHistory and an already-merged product/person with no events
    s.maHistory = undefined;
    const d = deal(s);
    const oldSub = {
      id: "sub-old-276",
      name: "LegacyCo",
      cc: "ES",
      what: "a booking app",
      rev: 180_000,
      margin: 0.2,
      heads: 3,
      products: 1,
      since: 100,
      paid: 90_000,
      g: 0.05,
      earned: 0,
      city: "Valencia",
    };
    s.subs = [oldSub];
    const p = makePerson(s, { name: "Legacy Dev", cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend" as RoleId, 3000);
    Object.assign(p, { acquired: 250, acqFrom: "MergedOld", acqDeal: "old-deal", office: s.hq, mode: "onsite", eng: "employee" });
    s.people.push(p);
    const oldProd = {
      id: "prod-old-276",
      name: "Old Product",
      acquired: 250,
      acqFrom: "MergedOld",
      acqDeal: "old-deal",
      cat: "saas",
      model: "sub",
      price: 10,
      conv: 0.05,
      color: "#fff",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      tech: {},
      stage: "live",
      created: 0,
      ver: [1, 0, 0],
      features: [],
      tasks: null,
      priorities: { features: 0.7, bugs: 0.5, debt: 0.2 },
      autoPick: true,
      users: 100,
      paying: 10,
      mrr: 100,
      revenue: 0,
      bugs: 0,
      latent: 0,
      debt: 0,
      stackQuality: 50,
      rating: 4,
      votes: 0,
      rsum: 0,
      ratingNow: 4,
      uptime: 1,
      outageDays: 0,
      gtm: { marketing: 0, sales: 0, support: 0, ops: 0 },
      fx: { p: 1, conv: 1, churn: 1, deals: 0, backlog: 0 },
      hostBase: 150,
      bugsFixed: 0,
      lastNews: -99,
      deals: 0,
      bonusMrr: 0,
      hist: [],
    };
    s.products.push(oldProd as never);
    const deals = maDeals(s);
    const subRec = deals.find((x) => x.key === "sub-old-276")!;
    expect(subRec).toBeTruthy();
    expect(subRec.status).toBe("subsidiary");
    expect(subRec.targetName).toBe("LegacyCo");
    expect(subRec.productNames).toEqual([]);
    expect(subRec.productCount).toBe(1);
    const mergedRec = deals.find((x) => x.key === "old-deal")!;
    expect(mergedRec).toBeTruthy();
    expect(mergedRec.status).toBe("integrated");
    expect(mergedRec.targetName).toBe("MergedOld");
    expect(mergedRec.productIds).toContain("prod-old-276");
    expect(mergedRec.employeeIds).toContain(p.id);
    expect(acquisitionSource(s, p)?.name).toBe("MergedOld");
    void d;
  });

  it("all-hands report has the acquisition, a headline, celebration content and before/after metrics", () => {
    const s = setup(279);
    const d = deal(s);
    s.cash = d.price + 10_000;
    s.products = [];
    expect(act(s, { t: "buyCompany", id: d.id, merge: true })).toBe("");
    const q = quarters(s)[0];
    const r = quarterReport(s, q)!;
    expect(r.acquisitions).toHaveLength(1);
    const a = r.acquisitions![0];
    expect(a.name).toBe(d.name);
    expect(a.kind).toBe("merged");
    expect(a.products).toEqual(d.items!.map((t) => t.name));
    expect(a.price).toBe(d.price);
    expect(a.heads).toBe(d.heads);
    expect(a.rationale).toBeTruthy();
    const h = highlights(s, r);
    expect(h.some((x) => x.includes(d.name) && /merged|adquir|🤝/.test(x))).toBe(true);
  });

  it("records a closure when the company is wound up and derives very old acquired people by day", () => {
    const s = setup(281);
    const d = deal(s);
    const sub = acquireAsSub(s, d);
    // very old save: acquired person without acqFrom/acqDeal and without any event
    s.maHistory = undefined;
    const old = makePerson(s, { name: "Very Old Hire", cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend" as RoleId, 3000);
    Object.assign(old, { acquired: 123, office: s.hq, mode: "onsite", eng: "employee" });
    s.people.push(old);
    const derived = maDeals(s).find((x) => x.day === 123 && x.employeeIds.includes(old.id))!;
    expect(derived).toBeTruthy();
    expect(derived.status).toBe("integrated");
    expect(acquisitionSource(s, old)?.day).toBe(123);
    void sub;
    // winding up closes every remaining subsidiary in the permanent record
    s.maHistory = [];
    const d2 = deal(s);
    expect(act(s, { t: "buyCompany", id: d2.id })).toBe("");
    const subId = s.subs!.at(-1)!.id;
    expect(windUp(s)).toMatch(/wound up/i);
    const rec = maDeals(s).find((x) => x.key === subId)!;
    expect(rec.status).toBe("closed");
    expect(rec.events.map((e) => e.kind)).toEqual(["bought", "closed"]);
    expect(rec.events[0].buyer).toBe("Buyer");
  });

  it("new acquisitions also work for an all-hands tick and keep as subsidiary state", () => {
    const s = setup(280);
    const d = deal(s);
    s.cash = d.price + 10_000;
    expect(act(s, { t: "buyCompany", id: d.id })).toBe("");
    const r = quarterReport(s, quarters(s)[0])!;
    expect(r.acquisitions?.some((a) => a.name === d.name && a.kind === "bought")).toBe(true);
    expect(highlights(s, r).some((x) => x.includes("acquired") && x.includes(d.name))).toBe(true);
    // ticking a normal game does not throw with the record present
    for (let i = 0; i < 3; i++) tick(s);
    expect(recordMaEvent(s, { kind: "footprint", targetName: "x" }).kind).toBe("footprint");
  });
});
