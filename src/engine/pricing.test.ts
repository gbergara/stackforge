// [#77] A price nobody can pay brings no revenue: neither self-serve customers nor enterprise deals.
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { registerNow } from "./incorporation";
import { newGame, deserialize, serialize } from "./index";
import { makePerson } from "./hiring";
import { canPay, createProduct, dealPace, launch, maxPrice, priceEffect, refPrice, salesQuota, seatMarket } from "./products";

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function setup(seed: number) {
  const s = newGame(seed, "bcn", undefined, 1999);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
  const p = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
  act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: p.id }, share: 1 }] });
  for (const f of p.features) if (f.origin === "mvp") f.status = "done";
  p.tasks = null;
  p.stage = "beta";
  launch(s, p);
  p.users = 3000;
  p.paying = 150;
  for (const role of ["sales", "sales", "support"] as const) {
    const x = makePerson(s, { name: `${role} ${s.people.length}`, cc: "ES", sk: [40, 40, 40, 80], techs: [], trait: "Calm" }, role, 2500);
    x.hired = s.day - 200;
    x.office = s.offices[0].id;
    s.people.push(x);
    s.teams[0].members.push(x.id);
  }
  return { s, p };
}
function year(price: number, seed = 77) {
  const { s, p } = setup(seed);
  act(s, { t: "price", id: p.id, price });
  const cash0 = s.cash;
  for (let i = 0; i < 365; i++) tick(s);
  return { s, p, deals: p.deals, revenue: p.revenue, mrr: p.mrr, cash: s.cash - cash0 };
}

describe("[#77] prices have a market", () => {
  it("almost nobody pays a price far above every budget; a premium still sells", () => {
    const { p } = setup(1);
    const ref = refPrice(p);
    for (const [k, lo, hi] of [
      [1, 0.99, 1.01],
      [3, 0.3, 0.7],
      [10, 0.03, 0.12],
      [100, 0, 1e-4],
    ] as const) {
      p.price = ref * k;
      expect(canPay(p), `${k}×`).toBeGreaterThanOrEqual(lo);
      expect(canPay(p), `${k}×`).toBeLessThanOrEqual(hi);
    }
    p.price = ref * 1000;
    expect(priceEffect(p) * p.price).toBeLessThan(ref); // revenue per user collapses
  });
  it("the engine refuses non-finite prices and caps absurd ones", () => {
    const { s, p } = setup(2),
      was = p.price;
    // JSON has no such number: the kernel refuses the action, and the price stays
    expect(() => act(s, { t: "price", id: p.id, price: NaN })).toThrow("game.badAction");
    expect(p.price).toBe(was);
    expect(() => act(s, { t: "price", id: p.id, price: Infinity })).toThrow("game.badAction");
    expect(p.price).toBe(was);
    act(s, { t: "price", id: p.id, price: 5e7 });
    expect(p.price).toBe(maxPrice(p));
  });
  it("normal, premium and extreme prices under the same seed: extreme earns less, closes no deals, and can't buy the ranking", () => {
    const normal = year(28.5),
      premium = year(60),
      extreme = year(5e7);
    expect(normal.deals).toBeGreaterThan(0);
    expect(extreme.deals).toBe(0);
    expect(extreme.revenue).toBeLessThan(normal.revenue);
    expect(premium.revenue).toBeLessThan(normal.revenue * 3);
    expect(extreme.mrr).toBeLessThan(normal.mrr * 2);
    if (extreme.s.world?.best) expect(extreme.s.world.best).toBeGreaterThan(1); // never world #1
  });
  it("an old save with a runaway price loads with a valid price and sane enterprise MRR", () => {
    const { s, p } = setup(3);
    const raw = JSON.parse(serialize(s));
    raw.products[0].price = 5e7;
    raw.products[0].bonusMrr = 1e9;
    raw.products[0].paying = 150;
    const t = deserialize(JSON.stringify(raw)),
      q = t.products[0];
    expect(q.price).toBe(maxPrice(q));
    expect(q.bonusMrr).toBeLessThanOrEqual(q.users * refPrice(q) * 25);
    expect(q.paying * q.price).toBeLessThan(150 * refPrice(q)); // what's left earns less than the old base at a normal price
    expect(q.name).toBe(p.name);
    expect(() => {
      for (let i = 0; i < 5; i++) tick(t);
    }).not.toThrow();
  });
});

describe("[#360] business deals have a limit", () => {
  it("dearer contracts are fewer: a year of deals is worth one quota, whatever the price", () => {
    const { s, p } = setup(3);
    p.users = 0;
    const sold = (price: number) => {
      p.price = price;
      return 24 * dealPace(s, p) * 25 * price * 0.8 * 12;
    };
    expect(sold(200)).toBeCloseTo(salesQuota(s), 0);
    expect(sold(400)).toBeCloseTo(salesQuota(s), 0);
    p.price = 5;
    expect(dealPace(s, p)).toBe(1); // small deals: two a month, as always
  });
  it("your products share one market: a second one there finds fewer buyers, one for another industry doesn't", () => {
    const { s, p } = setup(3);
    p.industry = "utilities";
    p.users = 0;
    const fresh = dealPace(s, p);
    p.users = seatMarket(s, p).size / 2;
    const twin = createProduct(s, {
      name: "Twin",
      cat: "saas",
      model: "sub",
      stack: STACK,
      features: ["Invoicing"],
      industry: "utilities",
    });
    const other = createProduct(s, { name: "Other", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], industry: "retail" });
    expect(seatMarket(s, twin).left).toBeCloseTo(0.5, 5);
    expect(dealPace(s, p)).toBeCloseTo(fresh / 2, 5);
    expect(seatMarket(s, other).left).toBe(1);
    p.users *= 3;
    expect(dealPace(s, twin)).toBe(0);
  });
});
