// [#277] Target company products: explicit records, seller claims vs due-diligence truth, merge preservation.
import { act, mergeSub } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState } from "./index";
import { registerNow } from "./incorporation";
import { dealsMonth, type Deal } from "./acquisitions";
import { seedWorld } from "./ranking";
import { dealItems, makeTargetProducts, targetRisks, productFromTarget } from "./dealProducts";
import { CATS } from "./data/categories";
import { year } from "./core";
import { citiesIn } from "./data/offices";

function setup(seed = 277) {
  const s = newGame(seed, "mad", "Buyer", 2012);
  s.savings += 2000;
  registerNow(s, "Buyer", "llc");
  s.cash = 50_000_000;
  act(s, { t: "bank" });
  seedWorld(s);
  s.world!.deals = [];
  dealsMonth(s);
  return s;
}
function dealWith(s: GameState, products = 3): Deal {
  const d = s.world!.deals!.find((x) => x.products === products && !x.firm) ?? s.world!.deals![0];
  return d;
}

describe("[#277] target company products and due diligence", () => {
  it("models explicit target products deterministically with claimed and verified metrics", () => {
    const s = setup();
    const d = dealWith(s);
    expect(d.items).toBeTruthy();
    expect(d.items!.length).toBe(d.products);
    for (const t of d.items!) {
      expect(CATS[t.cat].from).toBeLessThanOrEqual(year(s));
      expect(t.actual.users).toBeGreaterThan(0);
      expect(t.actual.mrr).toBeGreaterThanOrEqual(0);
      expect(t.actual.revenue).toBeGreaterThan(0);
      expect(t.actual.rating).toBeGreaterThanOrEqual(1);
      expect(t.actual.rating).toBeLessThanOrEqual(5);
      expect(t.actual.uptime).toBeGreaterThan(0.9);
      expect(t.claimed.users).toBeGreaterThanOrEqual(t.actual.users);
      expect(t.claimed.bugs).toBeLessThanOrEqual(t.actual.bugs);
      expect(t.claimed.churn).toBeLessThanOrEqual(t.actual.churn);
      expect(t.weeks).toHaveLength(12);
      expect(t.claimedWeeks).toHaveLength(12);
      expect(t.weeks.at(-1)!.users).toBe(t.actual.users);
      expect(t.weeks.at(-1)!.mrr).toBe(t.actual.mrr);
      expect(t.claimedWeeks.at(-1)!.users).toBe(t.claimed.users);
      expect(t.features.some((f) => f.status === "done")).toBe(true);
      expect(t.features.some((f) => f.status === "todo")).toBe(true);
      expect(t.history.some((h) => h.kind === "launch")).toBe(true);
      expect(t.features.filter((f) => f.status === "done")).toHaveLength(t.actual.featuresDone);
      expect(t.features.filter((f) => f.status === "todo")).toHaveLength(t.actual.backlog);
    }
    // deterministic for the same deal
    const again = makeTargetProducts(s, d);
    expect(again).toEqual(d.items);
    // old deals with no items get a deterministic fallback of the right length
    const old = { ...d, items: undefined } as Deal;
    const fallback = dealItems(s, old);
    expect(fallback).toHaveLength(d.products);
    expect(dealItems(s, old)).toEqual(fallback);
  });

  it("due diligence reveals verified product numbers and risks without changing the records", () => {
    const s = setup(278);
    const d = dealWith(s);
    const before = JSON.stringify(d.items);
    expect(d.dd).not.toBe(true);
    expect(d.lo).not.toBe(d.hi);
    expect(act(s, { t: "dueDiligence", id: d.id })).toBe("");
    expect(d.dd).toBe(true);
    expect(d.lo).toBe(d.margin);
    expect(d.hi).toBe(d.margin);
    expect(JSON.stringify(d.items)).toBe(before);
    // risks derive from the verified picture
    const t = d.items![0];
    const risky = {
      ...t,
      headcount: 1,
      actual: { ...t.actual, bugs: 18, debt: 40, uptime: 0.97, security: 30, churn: CATS[t.cat].churn * 3, rating: 2.4, growth: -0.2 },
    };
    expect(targetRisks(s, risky)).toEqual(
      expect.arrayContaining(["highChurn", "buggy", "techDebt", "unstable", "weakSecurity", "lowRating", "shrinking"]),
    );
  });

  it("buying and merging in preserves the target products' names, figures, features, stack and history", () => {
    const s = setup(279);
    const d = dealWith(s, 3);
    const items = d.items!;
    const ownBefore = s.products.length;
    s.cash = d.price + 10_000;
    expect(act(s, { t: "buyCompany", id: d.id, merge: true })).toBe("");
    expect(s.products.length).toBe(ownBefore + items.length);
    for (const t of items) {
      const p = s.products.find((x) => x.name === t.name)!;
      expect(p).toBeTruthy();
      expect(p.cat).toBe(t.cat);
      expect(p.model).toBe(t.model);
      expect(p.price).toBe(t.actual.price);
      expect(p.users).toBe(t.actual.users);
      expect(p.paying).toBe(t.actual.paying);
      expect(p.mrr).toBe(t.actual.mrr);
      expect(p.rating).toBe(t.actual.rating);
      expect(p.bugs).toBe(t.actual.bugs);
      expect(p.debt).toBe(t.actual.debt);
      expect(p.stack).toEqual(t.stack);
      expect(p.acquired).toBe(s.day);
      expect(p.stage).toBe(t.stage);
      expect(p.features.map((f) => [f.name, f.status])).toEqual(t.features.map((f) => [f.name, f.status]));
      expect(p.hist).toHaveLength(t.weeks.length);
      expect(p.hist.at(-1)!.users).toBe(t.actual.users);
      expect(p.hist.at(-1)!.mrr).toBe(t.actual.mrr);
      expect(p.changelog).toEqual(t.history);
    }
  });

  it("[#384] opens a merged company's office in its own city, which a deal names", () => {
    const s = setup(280);
    const d = dealWith(s, 2);
    const cities = citiesIn(d.cc);
    const there = cities.at(-1)!;
    expect(cities[0].id).not.toBe(there.id);
    d.city = there.l;
    s.cash = d.price + 10_000;
    expect(act(s, { t: "buyCompany", id: d.id })).toBe("");
    expect(act(s, { t: "mergeSub", id: s.subs!.at(-1)!.id })).toBe("");
    expect(s.offices.at(-1)!.city).toBe(there.id);
  });

  it("keeps product records on a subsidiary and merges them later; old subsidiaries still work", () => {
    const s = setup(280);
    const d = dealWith(s, 2);
    const items = d.items!;
    s.cash = d.price + 10_000;
    expect(act(s, { t: "buyCompany", id: d.id })).toBe("");
    const sub = s.subs!.at(-1)!;
    expect(sub.items).toEqual(items);
    expect(act(s, { t: "mergeSub", id: sub.id })).toBe("");
    for (const t of items) expect(s.products.find((p) => p.name === t.name)?.users).toBe(t.actual.users);
    // old subsidiary with no stored items falls back to deterministic target products
    const s2 = setup(281);
    const fakeSub = {
      id: "sub-old",
      name: "Oldco",
      cc: "ES",
      what: "a booking app",
      rev: 240_000,
      margin: 0.2,
      heads: 4,
      products: 2,
      since: s2.day,
      paid: 100_000,
      g: 0.1,
      earned: 0,
      city: "bcn",
    };
    s2.subs = [fakeSub];
    expect(mergeSub(s2, "sub-old")).toBe("");
    expect(s2.products.some((p) => p.name === "Oldco Core")).toBe(true);
    expect(s2.products.some((p) => p.name === "Oldco Pro")).toBe(true);
  });

  it("purchase helper exposes the same records when called directly (UI path)", () => {
    const s = setup(282);
    const d = dealWith(s, 1);
    const t = d.items![0];
    const p = productFromTarget(s, t);
    expect(p.name).toBe(t.name);
    expect(p.users).toBe(t.actual.users);
    expect(p.mrr).toBe(t.actual.mrr);
    expect(p.acquired).toBe(s.day);
  });
});
