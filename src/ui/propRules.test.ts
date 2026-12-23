// [#110] A home's running costs, rent tax and lease follow the country it stands in.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { ownerCosts, propMonth, leaseYears, type Property } from "../engine/property";
import { propRules } from "../engine/data/propRules";
import { cpi } from "../engine/life";
import { HOMES } from "../engine/data/life";

const m2Of = (t: string) => HOMES.find((h) => h.id === t)!.m2;
import { Homes } from "./screens/Life";

const flat = (city: string): Property =>
  ({
    id: "p1",
    type: "flat",
    area: "x",
    value: 33000,
    paid: 33000,
    since: 0,
    loan: null,
    tenant: { rent: 255, until: 9999, arrears: 0, since: 0 },
    vacantSince: 0,
    city,
    m2: 71,
  }) as never;

describe("[#110] property rules by country", () => {
  it("Spain keeps IBI and its numbers; Poland's property tax is tiny and its rent tax is 8.5% of gross", () => {
    const s = newGame(9, "noi", undefined, 2005);
    // the same as before the change: (€25 + €0.25/m²) × CPI + 0.9% of value a year
    expect(ownerCosts(s, { type: "flat", value: 100000, city: "noi" })).toBe(Math.round((25 + 0.25 * m2Of("flat")) * cpi(s) + 900 / 12));
    expect(propRules("PL").tax(33000, 71, 2005)).toBeLessThan(20);
    expect(propRules("ES").tax(33000, 71, 2005)).toBeCloseTo(132);
    expect(propMonth(s, flat("krk")).tax).toBe(Math.round(255 * 0.085));
    expect(leaseYears(s, { city: "krk" })).toBe(1);
    expect(leaseYears(s, { city: "noi" })).toBe(5);
  });
  it("the card names the costs the country's way", () => {
    const s = newGame(9, "noi", undefined, 2005);
    s.props = [flat("krk")] as never;
    const html = renderToStaticMarkup(createElement(Homes, { s } as never));
    expect(html).toContain("Housing association fees, property tax, upkeep");
    expect(html).not.toContain("Community, IBI, upkeep");
  });
});

describe("[#112] each country's rules, in the game and in Countries", () => {
  it("Italy's flat 21% from 2011, Germany's open-ended leases, the UK tenant's council tax, Dutch box 3", () => {
    expect(propRules("IT").rentTax(1000, 600, 2015)).toBe(210);
    expect(propRules("DE").lease(2010)).toBe(10);
    expect(propRules("GB").tax(200000, 70, 2010)).toBe(0);
    expect(propRules("NL").rentTax(1000, 600, 2010, 120000)).toBeCloseTo(120);
    expect(propRules("FR").prepay(2010, 12, 0.04)).toBeCloseTo(0.02);
    expect(propRules("JP").own).toBe(false);
  });
  it("Countries shows the rules the game uses, and flags approximations", async () => {
    const { OwningThere } = await import("./screens/Countries");
    const s = newGame(9, "noi", undefined, 2015);
    expect(renderToStaticMarkup(createElement(OwningThere, { s, cc: "IT" }))).toContain("Cedolare secca");
    expect(renderToStaticMarkup(createElement(OwningThere, { s, cc: "JP" }))).toContain("Approximate");
  });
  it("a home in Lisbon pays Portugal's 28% on its rent", () => {
    const s = newGame(9, "noi", undefined, 2015);
    const p = { ...flat("lis"), loan: null } as never;
    const m = propMonth(s, p);
    expect(m.tax).toBe(Math.round(Math.max(0, m.rent - m.costs) * 0.28));
  });
});
