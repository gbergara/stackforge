// [#313] B2B sales advice distinguishes having no salespeople from having salespeople who are not on the product.
import { afterEach, describe, expect, it } from "vitest";
import { insights } from "./insights";
import { newGame, type GameState } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import { setLang } from "../i18n/core";

function setup(seed = 313): { s: GameState; name: string } {
  const s = newGame(seed, "mad", "SalesCo", 2012);
  s.savings += 2000;
  registerNow(s, "SalesCo", "llc");
  s.cash = 500_000;
  const p = createProduct(s, {
    name: "TuEnergia",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "live";
  p.users = 500;
  p.gtm.sales = 0;
  return { s, name: p.name };
}
const salesTip = (s: GameState) => insights(s).find((i) => i.level === "tip" && i.title.includes("TuEnergia") && i.go === "team");

describe("[#313] B2B sales insight", () => {
  afterEach(() => setLang("en"));
  it("suggests hiring a salesperson when nobody sells", () => {
    const { s, name } = setup();
    const tip = salesTip(s)!;
    expect(tip.title).toBe(`${name} sells to businesses, but nobody sells it`);
    expect(tip.text).toContain("Hire a salesperson (account executive).");
    expect(tip.text).not.toContain("Allocate");
  });

  it("asks to allocate existing salespeople instead of hiring another", () => {
    const { s, name } = setup(314);
    s.people.push(makePerson(s, { name: "Sara Seller", cc: "ES", sk: [20, 20, 20, 80], techs: ["Excel"], trait: "Calm" }, "sales", 3000));
    const tip = salesTip(s)!;
    expect(tip.title).toBe(`${name} sells to businesses, but none of your salespeople work on it`);
    expect(tip.text).toContain("Allocate your salespeople to it.");
    expect(tip.text).not.toContain("Hire");
  });

  it("has the same advice in Spanish", () => {
    const { s } = setup(315);
    s.people.push(makePerson(s, { name: "Sara Seller", cc: "ES", sk: [20, 20, 20, 80], techs: ["Excel"], trait: "Calm" }, "sales", 3000));
    setLang("es");
    const tip = salesTip(s)!;
    expect(tip.title).toContain("ninguno de tus comerciales");
    expect(tip.text).toContain("Asigna tus comerciales a ello.");
  });
});
