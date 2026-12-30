// [#311] CFO-led subsidiary portfolio review: recommendations and why, from the existing acquisition models.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { MERGE_MAX, subValue, trimPlan, type Sub } from "./acquisitions";
import { subsidiaryAdvice, subsidiaryReview, suggestedTrim } from "./subsidiaryReview";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 311) {
  const s = newGame(seed, "mad", "ReviewCo", 2012);
  s.savings += 2000;
  registerNow(s, "ReviewCo", "llc");
  s.cash = 2_000_000;
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}, name = `P${s.people.length} ${role}`) {
  const p = makePerson(
    s,
    { name, cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    4000,
  );
  Object.assign(p, { hired: s.day - 200, eng: "employee", ...extra });
  s.people.push(p);
  return p;
}
function sub(s: GameState, id: string, extra: Partial<Sub> = {}): Sub {
  const x: Sub = {
    id,
    name: id,
    cc: "ES",
    what: "a software company",
    rev: 300_000,
    margin: 0.2,
    heads: 10,
    products: 2,
    since: s.day - 500,
    paid: 100_000,
    g: 0.05,
    ...extra,
  };
  (s.subs ??= []).push(x);
  return x;
}

describe("[#311] subsidiary portfolio review", () => {
  it("needs a finance advisor and at least one subsidiary", () => {
    const s = setup();
    sub(s, "NoAdvice");
    expect(subsidiaryReview(s)).toBeNull();
    s.subs = [];
    hire(s, "accountant", { track: "mgr", level: 7, lead: 90 }, "Cfo Person");
    expect(subsidiaryReview(s)).toBeNull();
  });

  it("recommends sell, trim, merge and keep from real numbers", () => {
    const s = setup();
    const cfo = hire(s, "accountant", { track: "mgr", level: 7, lead: 90 }, "Cfo Person");
    const legal = hire(s, "lawyer", { track: "mgr", level: 7, lead: 80 }, "Law Person");
    const coo = hire(s, "coo", { track: "mgr", level: 7, lead: 80 }, "Co Person");
    const sell = sub(s, "SellCo", { rev: 100_000, margin: -0.05, g: -0.05, heads: 5 });
    const trim = sub(s, "TrimCo", { rev: 300_000, margin: 0.03, g: 0.1, heads: 10 });
    sub(s, "MergeCo", { rev: 300_000, margin: 0.2, g: 0.05, heads: 10 });
    sub(s, "KeepCo", { rev: 500_000, margin: 0.25, g: 0.2, heads: 10 });
    sub(s, "BigCo", { rev: 2_000_000, margin: 0.2, g: 0.1, heads: MERGE_MAX + 20 });
    const review = subsidiaryReview(s)!;
    expect(review.advisor.id).toBe(cfo.id);
    expect(review.seat).toBe("CFO");
    expect(review.confidence).toBe("confident");
    expect(review.legal?.id).toBe(legal.id);
    expect(review.coo?.id).toBe(coo.id);
    const by = Object.fromEntries(review.items.map((x) => [x.sub.id, x]));
    expect(by.SellCo.action).toBe("sell");
    expect(by.TrimCo.action).toBe("trim");
    expect(by.MergeCo.action).toBe("merge");
    expect(by.KeepCo.action).toBe("keep");
    expect(by.BigCo.action).toBe("keep");
    expect(by.BigCo.canMerge).toBe(false);
    expect(review.items.map((x) => x.sub.id)).toEqual(["SellCo", "TrimCo", "MergeCo", "KeepCo", "BigCo"]);
    expect(by.SellCo.sellPrice).toBe(Math.round((subValue(s, sell) * 0.9) / 1000) * 1000);
    expect(by.SellCo.monthlyProfit).toBeLessThan(0);
    const trimPlan1 = suggestedTrim(s, trim);
    expect(trimPlan1.n).toBe(2);
    expect(trimPlan1.margin).toBeGreaterThanOrEqual(0.05);
    expect(by.TrimCo.sub.id).toBe(trim.id);
  });

  it("applies the first-year integration penalty and falls back to the finance team", () => {
    const s = setup(312);
    const acc = hire(s, "accountant", { level: 1, lead: 50 }, "Acc Person");
    const young = sub(s, "YoungCo", { margin: 0.08, g: 0.05, heads: 10, since: s.day - 100 });
    const review = subsidiaryReview(s)!;
    expect(review.advisor.id).toBe(acc.id);
    expect(review.seat).toBe("Finance team");
    const a = subsidiaryAdvice(s, young);
    expect(a.young).toBe(true);
    expect(a.effectiveMargin).toBeCloseTo(0.02, 5);
    expect(a.action).toBe("trim");
  });

  it("[#334] one suggested trim clears the thin-margin recommendation even with the first-year penalty", () => {
    const s = setup(334);
    hire(s, "accountant", { track: "mgr", level: 7, lead: 90 }, "Cfo Person");
    const x = sub(s, "EndlessCo", {
      rev: 3_590_709,
      margin: -0.0224,
      heads: 39,
      g: 0.04,
      since: s.day - 182,
    });
    expect(subsidiaryAdvice(s, x).action).toBe("trim");
    const plan = suggestedTrim(s, x);
    expect(plan.n).toBeGreaterThan(1);
    if (plan.n > 1) expect(trimPlan(s, x, plan.n - 1).margin - 0.06).toBeLessThan(0.05);
    expect(plan.margin - 0.06).toBeGreaterThanOrEqual(0.05);
    act(s, { t: "trimSub", id: x.id, n: plan.n });
    expect(subsidiaryAdvice(s, x).action).not.toBe("trim");
  });
});
