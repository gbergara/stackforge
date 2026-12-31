import { act, productDay } from "../testPlay";
import { expect, it } from "vitest";
import { newGame } from "./index";
import { eraReadout, industryEra, investorInterest } from "./eras";
import { funding } from "./funding";
import { createProduct } from "./products";

const web = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function at(date: string) {
  const s = newGame(7);
  s.start = new Date(date + "T12:00:00").toISOString();
  return s;
}

it("transmits the dot-com boom and bust to web products and the financial crisis to desktop too", () => {
  const desktop = { ...web, client: "win32" };
  expect(industryEra(at("2000-03-10"), web).adoption).toBeGreaterThan(1);
  expect(industryEra(at("2002-01-01"), web).adoption).toBeLessThan(1);
  expect(industryEra(at("2002-01-01"), desktop).adoption).toBe(1);
  expect(industryEra(at("2009-01-01"), desktop).adoption).toBeLessThan(1);
  expect(funding(at("2001-01-01")).climate).toBeLessThan(funding(at("2000-01-01")).climate);
  expect(funding(at("2008-10-01")).climate).toBeLessThan(funding(at("2007-10-01")).climate);
});

it.each([
  ["2006-08-24", { ...web, host: "cloud" }],
  ["2007-06-29", web],
  ["2008-07-10", { ...web, client: "ios" }],
  ["2022-11-30", { ...web, backend: "fastapi" }],
] as const)("activates platform demand on %s and investor interest only after launch", (date, stack) => {
  const s = at(date);
  s.day = -1;
  expect(industryEra(s, stack).platform).toBe(1);
  s.day = 0;
  const p = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack, features: ["Invoicing"] });
  p.stage = "beta";
  const odds = funding(s).next!.odds.p;
  expect(investorInterest(s)).toBe(1);
  act(s, { t: "launch", id: p.id });
  expect(investorInterest(s)).toBeGreaterThan(1);
  expect(eraReadout(s, stack)).toContain(investorInterest(s).toFixed(2));
  expect(funding(s).next!.odds.p).toBeGreaterThan(odds);
});

it("changes the acquisition breakdown and avoids stacking overlapping platform bonuses", () => {
  function simulate(host: string) {
    const s = at("2010-07-01");
    const p = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack: { ...web, host }, features: ["Invoicing"] });
    p.stage = "live";
    productDay(s);
    return p.fx.why!.gain;
  }
  expect(simulate("cloud")).toBeGreaterThan(simulate("closet"));
  const s = at("2010-07-01"),
    mobile = { ...web, client: "ios" };
  expect(industryEra(s, { ...mobile, host: "cloud" })).toEqual(industryEra(s, mobile));
});
