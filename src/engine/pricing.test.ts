// [#77] A price nobody can pay brings no revenue: neither self-serve customers nor enterprise deals.
import { act, createProduct, launch, makePerson, newGame, productDay, proposals, registerNow, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./index";
import { priceReview, product, salesQuota } from "./products";
import { tx } from "../i18n/core";
import type { GameState, Product, RoleId } from "./types";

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

describe("[#412] the market's price moves", () => {
  const usual = (s: GameState, p: Product) => product(s, p).price.usual;
  it("earns the most at the market price, for businesses and for consumers (#413)", () => {
    const { s, p } = setup(3);
    for (const cat of ["saas", "mobile"] as const) {
      p.cat = cat;
      const at = (k: number) => {
        p.price = usual(s, p) * k;
        return k * product(s, p).price.buyers;
      };
      for (const k of [0.35, 0.5, 0.75, 1.33, 2, 3]) expect(at(k), `${cat} ${k}×`).toBeLessThan(at(1));
      p.price = usual(s, p) / 2;
      expect(product(s, p).price.buyers).toBeGreaterThan(1.2); // cheap still wins customers
    }
  });
  it("follows cheap rivals a bit each month, and starts a new product at today's", () => {
    const { s, p } = setup(4);
    for (let i = 0; i < 31; i++) tick(s); // rivals show up
    expect(s.rivals!.some((x) => x.cat === "saas" && x.gone == null)).toBe(true);
    const was = usual(s, p);
    const cheap = () => {
      for (const x of s.rivals!) if (x.cat === "saas") x.price = 0.4;
    };
    cheap();
    expect(usual(s, p)).toBe(was); // nothing jumps
    const seen = [was];
    for (let i = 0; i < 180; i++) {
      tick(s);
      cheap();
      const now = usual(s, p);
      if (now !== seen.at(-1)) seen.push(now);
    }
    expect(seen.length).toBe(7); // once a month
    expect(seen[1]).toBeGreaterThan(was * 0.85);
    expect(seen.at(-1)).toBeLessThan(was * 0.9);
    const fresh = createProduct(s, { name: "Second", cat: "saas", model: "sub", stack: STACK, features: [] });
    expect(fresh.price).toBeLessThan(product(s, fresh).price.base * 0.95);
  });
  it("an older game keeps its price and its buyers on the first day, and gets there over the months", () => {
    const { s, p } = setup(5);
    p.price = product(s, p).price.base / 2;
    delete p.mkt;
    const before = product(s, p).price;
    expect(before.usual).toBe(before.base);
    while (p.mkt == null) tick(s);
    const after = product(s, p).price;
    expect(after.usual).toBe(before.usual);
    expect(after.buyers).toBeCloseTo(before.buyers, 6);
    for (let i = 0; i < 400; i++) tick(s);
    expect(s.products[0].ease).toBeUndefined();
  });
});

describe("[#412] who answers for prices", () => {
  const chief = (s: GameState, role: RoleId, k: number) => {
    const x = makePerson(s, { name: `${role} ${k}`, cc: "ES", sk: [k, k, k, k], techs: [], trait: "Calm" }, role, 5000);
    Object.assign(x, { hired: s.day - 200, track: "mgr", level: 7, lead: k });
    s.people.push(x);
    return x;
  };
  const review = (s: GameState, p: Product) => priceReview(s).all.find((x) => x.id === p.id)!;
  const mail = (s: GameState) => s.feed.find((f) => tx(f.title).startsWith("Price review"));
  const quarter = (s: GameState) => {
    for (let i = 0; i < 95; i++) tick(s);
  };
  it("you, until there's a CMO, who writes each quarter; saying yes changes the price", () => {
    const { s, p } = setup(6);
    act(s, { t: "price", id: p.id, price: usualHalf(s, p) });
    expect(priceReview(s).seat).toBeNull();
    expect(review(s, p).says).toBe("raise");
    quarter(s);
    expect(mail(s)).toBeUndefined();
    const cmo = chief(s, "marketer", 90);
    expect(priceReview(s)).toMatchObject({ who: cmo.id, seat: "CMO" });
    quarter(s);
    const f = mail(s)!;
    expect(f.choices).toHaveLength(3); // everyone, only new customers, nobody
    const was = s.products[0].price;
    act(s, { t: "resolve", feed: f.id, choice: 0 });
    expect(s.products[0].price).toBeGreaterThan(was);
  });
  it("is worth following: a sharp CMO's price earns more, and then they leave it", () => {
    for (const k of [0.5, 1.8]) {
      const { s, p } = setup(8);
      chief(s, "marketer", 95);
      act(s, { t: "price", id: p.id, price: product(s, p).price.usual * k });
      const r = review(s, p),
        earns = () => s.products[0].price * product(s, p).price.buyers,
        was = earns();
      expect(r.says).toBe(k < 1 ? "raise" : "cut");
      expect(r.takings[1]).toBeGreaterThan(r.takings[0]);
      act(s, { t: "price", id: p.id, price: r.to });
      expect(earns()).toBeGreaterThan(was);
      for (let i = 0; i < 5 && review(s, p).says !== "hold"; i++) act(s, { t: "price", id: p.id, price: review(s, p).to });
      expect(review(s, p).says).toBe("hold");
      expect(s.products[0].price / product(s, p).price.usual).toBeGreaterThan(0.7);
      expect(s.products[0].price / product(s, p).price.usual).toBeLessThan(1.4);
    }
  });
  it("the CFO would charge more and the CPO less", () => {
    const { s, p } = setup(9);
    chief(s, "marketer", 90);
    const cfo = chief(s, "accountant", 90),
      cpo = chief(s, "pm", 90);
    const to = (id: string) => review(s, p).others.find((x) => x.who === id)!.to;
    expect(to(cfo.id)).toBeGreaterThan(to(cpo.id));
  });
});

describe("[#412] raising a price without losing customers, and the goal for it", () => {
  const chief = (s: GameState, role: RoleId) => {
    const x = makePerson(s, { name: `Chief ${role}`, cc: "ES", sk: [90, 90, 90, 90], techs: [], trait: "Calm" }, role, 5000);
    Object.assign(x, { hired: s.day - 200, track: "mgr", level: 7, lead: 90 });
    s.people.push(x);
    return x;
  };
  /** sells at 60% of the market for two months, and then raises it */
  const raised = (keep: boolean) => {
    const { s } = setup(12);
    const p = s.products[0];
    act(s, { t: "price", id: p.id, price: product(s, p).price.usual * 0.6 });
    for (let i = 0; i < 60; i++) tick(s);
    const before = { ...s.products[0] };
    act(s, { t: "price", id: p.id, price: product(s, p).price.usual * 1.2, keep });
    return { s, before };
  };
  it("customers who keep their price stay and pay it; the rest pay the new one", () => {
    const lost = raised(false);
    expect(lost.s.products[0].paying).toBeLessThan(lost.before.paying * 0.8);
    expect(lost.s.products[0].kept).toBeUndefined();
    const { s, before } = raised(true);
    const p = () => s.products[0];
    expect(p().paying).toBe(before.paying);
    expect(p().kept).toEqual({ n: before.paying, price: before.price });
    tick(s);
    expect(p().mrr - p().bonusMrr).toBeGreaterThan((before.mrr - before.bonusMrr) * 0.95); // nobody was scared away
    expect(p().mrr - p().bonusMrr).toBeLessThan((before.mrr - before.bonusMrr) * 1.1); // and they don't pay more
    const n = p().kept!.n;
    for (let i = 0; i < 120; i++) tick(s);
    expect(p().kept!.n).toBeLessThan(n); // they leave as users do
    const old = deserialize(serialize(s)) as GameState;
    expect(old.products[0].kept).toEqual(p().kept);
    const [kept, , leave] = product(s, p()).price.kept!,
      paying = p().paying;
    expect(leave).toBeGreaterThan(0);
    expect(leave).toBeLessThan(kept);
    act(s, { t: "endKept", id: p().id });
    expect(p().kept).toBeUndefined();
    expect(p().paying).toBeCloseTo(paying - leave, 6);
  });
  it("a cut is for everyone, and saving the same price changes nothing", () => {
    const { s } = raised(true);
    const p = () => s.products[0],
      kept = { ...p().kept! };
    act(s, { t: "price", id: p().id, price: p().price });
    expect(p().kept).toEqual(kept);
    act(s, { t: "price", id: p().id, price: kept.price * 0.9 });
    expect(p().kept).toBeUndefined();
  });
  it("a cheap product brings a goal to the meeting, and its step raises the price and the number", () => {
    const { s } = setup(15); // 14: this CMO overlooks it, as chiefs do now and then
    for (let i = 0; i < 40; i++) tick(s);
    const p = () => s.products[0];
    act(s, { t: "price", id: p().id, price: product(s, p()).price.usual * 0.5 });
    const cmo = chief(s, "marketer");
    const o = proposals(s).find((x) => x.kind === "arpu")!;
    expect(o).toMatchObject({ who: cmo.id, seat: "CMO" });
    expect(o.target / o.base).toBeGreaterThan(1.04);
    expect(o.target / o.base).toBeLessThan(1.16);
    const st = o.steps!.find((x) => x.key.startsWith("price:"))!;
    expect(st.act).toMatchObject({ t: "price", id: p().id, price: priceReview(s).all[0].to });
    act(s, st.act!);
    tick(s);
    expect((p().mrr - p().bonusMrr) / p().paying).toBeGreaterThan(o.target);
    expect(proposals(s).some((x) => x.kind === "arpu" && x.target > x.base * 1.16)).toBe(false);
  });
  it("lets the chief make small changes alone, never big ones", () => {
    const { s } = setup(15);
    const p = () => s.products[0];
    chief(s, "marketer");
    act(s, { t: "priceAuto", v: true });
    expect(priceReview(s).auto).toBe(true);
    act(s, { t: "price", id: p().id, price: product(s, p()).price.usual * 0.4 });
    for (let i = 0; i < 95; i++) {
      const was = p().price;
      tick(s);
      expect(Math.abs(p().price / was - 1)).toBeLessThanOrEqual(0.1);
    }
    expect(s.feed.some((f) => tx(f.title).startsWith("Price review"))).toBe(true);
    const f = s.feed.find((x) => tx(x.title).startsWith("Price review"))!;
    expect(f.choices).toHaveLength(3); // change, only for new customers, keep
    act(s, { t: "resolve", feed: f.id, choice: 1 });
    expect(p().kept?.n).toBeGreaterThan(0);
  });
  it("the strategist backs one of them", () => {
    const { s } = setup(16);
    const all = [chief(s, "marketer"), chief(s, "accountant"), chief(s, "pm")].map((x) => x.id);
    expect(priceReview(s).all[0].side).toBeNull();
    const cso = chief(s, "cso");
    const [who, backs] = priceReview(s).all[0].side!;
    expect(who).toBe(cso.id);
    expect(all).toContain(backs);
  });
});
const usualHalf = (s: GameState, p: Product) => product(s, p).price.usual / 2;
