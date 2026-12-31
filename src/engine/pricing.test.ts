// [#77] A price nobody can pay brings no revenue: neither self-serve customers nor enterprise deals.
import { act, createProduct, launch, makePerson, newGame, productDay, registerNow, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { product, salesQuota } from "./products";
import type { GameState, Product } from "./types";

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
    const { s, p } = setup(1);
    const { usual } = product(s, p).price;
    const buyers = () => product(s, p).price.buyers;
    for (const [k, lo, hi] of [
      [1, 0.99, 1.01],
      [2, 0.2, 0.6],
      [10, 0, 0.02],
      [100, 0, 1e-4],
    ] as const) {
      p.price = usual * k;
      expect(buyers(), `${k}×`).toBeGreaterThanOrEqual(lo);
      expect(buyers(), `${k}×`).toBeLessThanOrEqual(hi);
    }
    p.price = usual * 1000;
    expect(buyers() * p.price).toBeLessThan(usual); // revenue per user collapses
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
    expect(p.price).toBe(product(s, p).price.most);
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
});

/** the chance of a deal tomorrow */
function chance(s: GameState, p: Product) {
  const c = structuredClone(s),
    q = c.products.find((x) => x.id === p.id)!;
  q.fx.deals = 0;
  productDay(c);
  return q.fx.deals * 30; // a day in 30
}

describe("[#360] business deals have a limit", () => {
  it("dearer contracts are fewer: a year of deals is worth one quota, whatever the price", () => {
    const { s, p } = setup(3);
    p.users = 0;
    p.gtm.sales = 1;
    p.price = 5;
    const small = chance(s, p); // small deals: two a month, as always
    p.price = 6;
    expect(chance(s, p)).toBeCloseTo(small, 6);
    const sold = (price: number) => {
      p.price = price;
      return 24 * (chance(s, p) / small) * 25 * price * 0.8 * 12;
    };
    expect(sold(200) / salesQuota(s)).toBeCloseTo(1, 3);
    expect(sold(400) / salesQuota(s)).toBeCloseTo(1, 3);
  });
  it("your products share one market: a second one there finds fewer buyers, one for another industry doesn't", () => {
    const { s, p } = setup(3);
    p.industry = "utilities";
    p.users = 0;
    p.gtm.sales = 1;
    const fresh = chance(s, p);
    p.users = product(s, p).seats.size / 2;
    const twin = createProduct(s, {
      name: "Twin",
      cat: "saas",
      model: "sub",
      stack: STACK,
      features: ["Invoicing"],
      industry: "utilities",
    });
    const other = createProduct(s, { name: "Other", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], industry: "retail" });
    expect(product(s, twin).seats.left).toBeCloseTo(0.5, 5);
    expect(chance(s, p) / fresh).toBeCloseTo(0.5, 1);
    expect(product(s, other).seats.left).toBe(1);
    p.users *= 3;
    expect(product(s, twin).seats.left).toBe(0);
    expect(chance(s, p)).toBe(0);
  });
});
