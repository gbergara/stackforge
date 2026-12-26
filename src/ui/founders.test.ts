// [#26] Rivals with named founders: price wars, bids for your products, lawsuits, poaching; shown on Product → Market.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { seedRivals, rivalsIn } from "../engine/rivals";
import { foundersMonth, suitsTick, poacher, makeFounder, founderOf, priceWarAdvisor, priceWarAdvice } from "../engine/founders";
import { rng } from "../engine/core";
import { makePerson } from "../engine/hiring";
import type { GameState } from "../engine/types";
import { MarketView } from "./screens/MarketView";

function setup(seed = 115) {
  const s = newGame(seed, undefined, undefined, 1998);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "buyUsed", id: "beige" }); // you start without a computer
  const why = act(s, {
    t: "newProduct",
    name: "Ledgerly",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  } as never);
  const p = s.products[0];
  if (!p) throw new Error(String(why));
  p.stage = "live";
  p.users = 500;
  p.revenue = 400000;
  seedRivals(s, "saas");
  return { s, p, rv: rivalsIn(s, "saas")[0] };
}
const lastDecision = (s: GameState) => s.feed.find((f) => f.choices?.length);

describe("[#26] rival founders", () => {
  it("every new rival has a founder; old rivals get one when needed", () => {
    const { s, rv } = setup();
    for (const x of rivalsIn(s, "saas")) expect(x.founder?.name).toBeTruthy();
    rv.founder = undefined;
    expect(founderOf(s, rv).name).toBeTruthy();
    expect(["prospector", "analyzer", "defender", "reactor"]).toContain(makeFounder(s).style);
  });

  it("a defender you've overtaken sues; settling pays the ask and closes the case; the Market screen lists it", () => {
    const { s, p, rv } = setup();
    for (const x of rivalsIn(s, "saas")) x.founder = { name: "A Founder", cc: "ES", style: "reactor" };
    rv.founder = { name: "Marta Gil", cc: "ES", style: "defender" };
    rv.users = 100;
    for (let i = 0; i < 400 && !s.suits?.length; i++, s.day += 30) foundersMonth(s);
    const x = s.suits![0];
    expect(x.rival).toBe(rv.name);
    expect(x.claim).toBeGreaterThanOrEqual(20000);
    expect(x.demand).toBeLessThan(x.claim);
    let html = renderToStaticMarkup(createElement(MarketView, { s, p }));
    expect(html).toContain("Lawsuits");
    expect(html).toContain("Marta Gil");
    expect(html).toContain("Defender");
    const cash = s.cash;
    act(s, { t: "suit", id: x.id, a: "settle" });
    expect(s.cash).toBeCloseTo(cash - x.demand, 0);
    expect(x.outcome).toBe("settled");
    html = renderToStaticMarkup(createElement(MarketView, { s, p }));
    expect(html).toContain("Settled on");
    expect(html).toContain("Settlement paid");
    // a defender sues only once
    foundersMonth(s);
    expect(s.suits!.length).toBe(1);
  });

  it("defending pays the lawyers now and ends in a verdict; silence loses by default", () => {
    const { s, rv } = setup();
    for (const x of rivalsIn(s, "saas")) x.founder = { name: "B", cc: "ES", style: "reactor" };
    rv.founder = { name: "C", cc: "ES", style: "defender" };
    rv.users = 100;
    for (let i = 0; i < 400 && !s.suits?.length; i++, s.day += 30) foundersMonth(s);
    const x = s.suits![0],
      cash = s.cash;
    act(s, { t: "suit", id: x.id, a: "fight" });
    expect(s.cash).toBeCloseTo(cash - x.fees, 0);
    s.day = x.ends!;
    suitsTick(s);
    expect(["won", "lost"]).toContain(x.outcome);
    // a second case left unanswered
    const y = { ...x, id: "su-z", ends: undefined, done: undefined, outcome: undefined, due: s.day };
    s.suits!.push(y);
    const before = s.cash;
    suitsTick(s);
    expect(y.outcome).toBe("default");
    expect(s.cash).toBeLessThan(before);
  });

  it("a bigger prospector bids above the broker's value; a defender's price war offers to match", () => {
    const { s, p, rv } = setup();
    for (const x of rivalsIn(s, "saas")) x.founder = { name: "D", cc: "ES", style: "reactor" };
    rv.founder = { name: "E", cc: "ES", style: "prospector" };
    rv.users = 5000;
    p.mrr = 2000;
    for (let i = 0; i < 400 && p.bid == null; i++, s.day += 30) foundersMonth(s);
    const bid = lastDecision(s)!;
    expect(bid.choices![0].action).toMatchObject({ t: "acceptSale", id: p.id });
    rv.founder = { name: "F", cc: "ES", style: "defender" };
    rv.users = 550;
    p.users = 500;
    p.revenue = 0;
    for (let i = 0; i < 400 && rv.war == null; i++, s.day += 30) foundersMonth(s);
    const war = lastDecision(s)!;
    expect(war.choices![0].action).toMatchObject({ t: "price", id: p.id });
  });

  it("gets price-war advice from the responsible C-level: CMO, then VP of Sales, then CEO", () => {
    const { s, p, rv } = setup(116);
    for (const x of rivalsIn(s, "saas")) x.founder = { name: "D", cc: "ES", style: "reactor" };
    rv.founder = { name: "E", cc: "ES", style: "defender" };
    rv.users = 550;
    p.users = 500;
    p.revenue = 0;
    const hireExec = (role: string, name: string) => {
      const x = makePerson(s, { name, cc: "ES", sk: [60, 60, 60, 80], techs: ["PHP"], trait: "Calm" }, role as never, 5000);
      Object.assign(x, { track: "mgr", level: 5, lead: 90, hired: s.day - 100, office: s.hq, mode: "onsite" });
      s.people.push(x);
      return x;
    };
    const vp = hireExec("sales", "Vera Sales");
    expect(priceWarAdvisor(s)).toMatchObject({ p: vp, seat: "VP of Sales" });
    const cmo = hireExec("marketer", "Carla Marketing");
    expect(priceWarAdvisor(s)).toMatchObject({ p: cmo, seat: "CMO" });
    for (let i = 0; i < 400 && rv.war == null; i++, s.day += 30) foundersMonth(s);
    const war = lastDecision(s)!;
    expect(war.text).toContain("Carla (CMO), reading the market");
    expect(war.text).toMatch(/recommends (matching|holding your price)/);
    expect(war.text).not.toContain("Vera");
    const advice = priceWarAdvice(s, p, rv)!;
    expect(advice).toMatchObject({ who: cmo, seat: "CMO", skill: 85 });
    expect(advice.deltaPct).toBeGreaterThanOrEqual(1);
    expect(advice.matchPrice).toBeGreaterThan(0);
    expect(war.text).toContain(advice.match ? "recommends matching" : "recommends holding your price");
    s.people = s.people.filter((x) => x.id !== cmo.id);
    expect(priceWarAdvisor(s)).toMatchObject({ p: vp, seat: "VP of Sales" });
    s.people = s.people.filter((x) => x.id !== vp.id);
    expect(priceWarAdvisor(s)).toMatchObject({ p: s.people.find((x) => x.founder), seat: "CEO" });
  });

  it("poachers are rivals in your markets", () => {
    const { s } = setup();
    const names = new Set(rivalsIn(s, "saas").map((x) => x.name));
    expect(names.has(poacher(s, rng(s))!.name)).toBe(true);
  });
});
