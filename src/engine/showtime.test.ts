// [#414] Launch night: what you choose on stage, how the audience feels, and what it leaves in the company.
import { act, createProduct, launch, makePerson, newGame, registerNow, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { nightChoices } from "../ui/LaunchNight";
import { deserialize, serialize } from "./index";
import { nightPlan } from "./showtime";
import { product } from "./products";
import type { Action } from "./actions";
import type { GameState, Product } from "./types";

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function setup(seed: number, bugs = 0) {
  const s = newGame(seed, "bcn", undefined, 1999);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900_000;
  s.rep = 40;
  act(s, { t: "bank" });
  const p = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing", "Reports"] });
  act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: p.id }, share: 1 }] });
  for (const f of p.features) if (f.origin === "mvp") f.status = "done";
  p.tasks = null;
  p.stage = "beta";
  p.users = 500;
  p.bugs = bugs;
  const x = makePerson(s, { name: "Ana Ruiz", cc: "ES", sk: [60, 40, 40, 40], techs: [], trait: "Calm" }, "backend", 2500);
  x.hired = s.day - 200;
  s.people.push(x);
  s.teams[0].members.push(x.id);
  return { s, p, ana: x };
}
const headline = (p: Product) => p.features.find((f) => f.status === "done")!.name;
const begin = (s: GameState, p: Product, over: Partial<Action & { t: "night" }> = {}) =>
  act(s, { t: "night", id: p.id, venue: "theatre", feature: headline(p), demo: "live", ...over } as Action);
const step = (s: GameState, p: Product, k: string) => act(s, { t: "nightStep", id: p.id, k });
/** the first seed whose live demo goes as asked */
const night = (works: boolean, again?: boolean) => {
  for (let seed = 1; seed < 60; seed++) {
    const g = setup(seed, works ? 0 : 20);
    begin(g.s, g.p);
    if (g.p.night!.works === works && (again == null || g.p.night!.again === again)) return g;
  }
  throw new Error("no such night");
};

describe("[#414] launch night", () => {
  it("plans with the real product: its finished features, its bugs, the market's price and who would come", () => {
    const { s, p } = setup(1),
      a = nightPlan(s, p)!;
    expect(a.why).toBeNull();
    expect(a.places.map((x) => x.k)).toEqual(["club", "theatre", "arena"]);
    expect(a.headlines.every((h) => p.features.some((f) => f.name === h.name && f.status === "done"))).toBe(true);
    expect(a.usual).toBeCloseTo(product(s, p).price.usual, 1);
    for (const x of a.places) expect(x.comes).toBeLessThanOrEqual(x.seats);
    p.bugs = 15;
    expect(nightPlan(s, p)!.odds).toBeLessThan(a.odds - 0.2);
    s.cash = 100;
    expect(nightPlan(s, p)!.places.every((x) => x.why)).toBe(true);
    expect(begin(s, p)).toContain("Needs");
    expect(p.night).toBeUndefined();
  });
  it("a good night: the hall is paid once, the product goes live with the sign-ups, and word of it fades in a month", () => {
    const { s, p } = night(true),
      cash = s.cash;
    expect(p.stage).toBe("beta");
    begin(s, p); // a second time changes nothing
    expect(s.cash).toBe(cash);
    step(s, p, "story");
    expect(p.night!.marks.map((m) => m.k)).toEqual(["walk", "story", "feature", "works", "price"]);
    const users = p.users;
    step(s, p, "buy");
    const n = p.night!;
    expect(n.at).toBe("done");
    expect(p.stage).toBe("live");
    expect(p.launchDay).toBe(s.day);
    expect(n.score).toBe(Math.round((n.peak + n.mood) / 2));
    expect(n.signups!).toBeGreaterThan(20);
    expect(p.users).toBe(Math.round(users * 1.3) + n.signups!);
    expect(n.boost!).toBeGreaterThan(0);
    expect(s.feed.some((f) => f.title.includes("The launch night of Ledger"))).toBe(true);
    expect(step(s, p, "more")).toBe("");
  });
  it("a crash hurts, a joke and a restart can save it, and a team that saw it crash feels it", () => {
    const saved = night(false, true),
      lost = night(false, false);
    for (const { s, p } of [saved, lost]) {
      step(s, p, "numbers");
      expect(p.night!.at).toBe("crash");
      expect(p.stage).toBe("beta");
    }
    const was = lost.ana.morale;
    step(saved.s, saved.p, "joke");
    step(lost.s, lost.p, "blame");
    step(saved.s, saved.p, "buy");
    step(lost.s, lost.p, "buy");
    expect(saved.p.night!.score!).toBeGreaterThan(lost.p.night!.score! + 20);
    expect(lost.ana.morale).toBe(was - 2);
  });
  it("skipping gives a plain night, worse than playing it well, and thanking the team lifts it", () => {
    const a = night(true),
      b = night(true),
      was = b.ana.morale;
    step(a.s, a.p, "skip");
    step(b.s, b.p, "story");
    step(b.s, b.p, "team");
    expect(a.p.night!.at).toBe("done");
    expect(a.p.stage).toBe("live");
    // nothing to win and nothing much to lose: 60 is a night that changes nothing
    expect(a.p.night!.score!).toBeLessThan(60);
    expect(b.p.night!.score!).toBeGreaterThan(65);
    expect(b.ana.morale).toBe(Math.min(100, was + 3));
  });
  it("a saved game comes back in the middle of the show with the same demo ahead, and a night left halfway ends by itself", () => {
    const { s, p } = night(false, true),
      back = deserialize(serialize(s)),
      q = back.products.find((x) => x.id === p.id)!;
    expect(q.night).toEqual(p.night);
    step(s, p, "story");
    step(back, q, "story");
    expect(q.night!.at).toBe("crash");
    expect(q.night).toEqual(p.night);
    tick(back);
    expect(q.night!.at).toBe("done");
    expect(q.stage).toBe("live");
  });
  it("a promise nobody keeps raises what users expect; two new features keep it", () => {
    const { s, p } = night(true);
    step(s, p, "story");
    step(s, p, "more");
    const expected = () => product(s, p).expected;
    const at = (day: number) => {
      p.night!.day = s.day - day;
      touch(s);
      return expected();
    };
    const fresh = at(10);
    expect(at(120)).toBeCloseTo(fresh + 1.5, 5);
    for (const f of p.features.slice(0, 2)) Object.assign(f, { status: "done", shipped: s.day });
    while (p.features.filter((f) => f.shipped === s.day).length < 2)
      p.features.push({ ...p.features[0], id: `n${p.features.length}`, name: `New ${p.features.length}`, shipped: s.day });
    expect(at(120)).toBeCloseTo(fresh, 5);
  });
  it("shows every choice the rules know, and no team to thank when you work alone", () => {
    const n = { rival: "Vexon" };
    const keys = (at: "open" | "crash" | "close", alone = false) => nightChoices(at, n, 0.5, alone).map((c) => c.k);
    for (const at of ["open", "crash", "close"] as const)
      for (const k of keys(at)) {
        const { s, p } = night(at !== "crash");
        p.night!.rival = n.rival;
        if (at !== "open") step(s, p, "story");
        expect(p.night!.at).toBe(at);
        step(s, p, k);
        expect(p.night!.marks.map((m) => m.k)).toContain(k);
      }
    expect(keys("close", true)).not.toContain("team");
    expect(nightChoices("open", {}, 0.5, false).map((c) => c.k)).toEqual(["story", "numbers"]);
  });
  it("launching quietly is what it was: no hall, no night", () => {
    const { s, p } = setup(3),
      cash = s.cash;
    launch(s, p);
    expect(p.stage).toBe("live");
    expect(p.night).toBeUndefined();
    expect(p.users).toBe(650);
    expect(s.cash).toBe(cash);
  });
});
const touch = (s: GameState) => void (s.cash += 0.01);
