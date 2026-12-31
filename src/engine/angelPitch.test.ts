import { act } from "../testPlay";
import { expect, it } from "vitest";
import { type GameState, newGame } from "./index";
import { plain } from "../i18n/messages";
import { funding } from "./funding";
import { registerNow } from "./incorporation";
import { createProduct } from "./products";

const pitch = (s: GameState) => funding(s).next!.odds;
function setup(seed = 7) {
  const s = newGame(seed);
  s.start = new Date("2000-01-10T12:00:00").toISOString();
  registerNow(s, "Demo", "llc");
  const stack = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
  const product = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack, features: ["Invoicing"] });
  const founder = s.people.find((p) => p.founder)!;
  founder.techs = [];
  return { s, founder, product };
}

it("distinguishes product progress, relevant founder skills and repeat work during the same boom", () => {
  const { s, founder, product } = setup();
  const odds = () => pitch(s).p;
  const prototype = odds();
  expect(plain(pitch(s).hint)).toContain("beta demo");
  product.stage = "beta";
  const demo = odds();
  expect(demo).toBeGreaterThan(prototype);
  act(s, { t: "launch", id: product.id });
  expect(product.stage).toBe("live");
  const live = odds();
  expect(live).toBeGreaterThan(demo);
  founder.techs = ["unrelated"];
  expect(odds()).toBe(live);
  founder.techs = [product.tech.backend!];
  const experienced = odds();
  expect(experienced).toBeGreaterThan(live);
  s.clients.test = {
    name: "Test",
    type: "test",
    big: false,
    gigs: 1,
    paid: 100,
    days: 1,
    onTime: 1,
    late: 0,
    latePay: 0,
    sat: 1,
    since: 0,
    last: 0,
    lastOffer: 0,
    asked: 0,
    courted: 0,
  };
  expect(odds()).toBe(experienced);
  s.clients.test.gigs++;
  expect(odds()).toBeGreaterThan(experienced);
  expect(plain(pitch(s).hint)).toContain("all four");
  s.start = new Date("2002-01-10T12:00:00").toISOString();
  expect(odds()).toBeLessThan(experienced);
});

it("logs the displayed chance and recommends the next milestone on rejection", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { s } = setup(seed);
    const odds = pitch(s);
    const message = act(s, { t: "pitch" });
    if (s.termSheet) continue;
    expect(message).toContain(plain(odds.hint));
    expect(s.pitches?.[0]).toMatchObject({ ok: false, p: Math.round(odds.p * 100) / 100 });
    expect(s.pitchAfter).toBe(s.day + 30);
    act(s, { t: "pitch" });
    expect(s.pitches).toHaveLength(1);
    return;
  }
  throw new Error("Expected at least one rejection");
});
