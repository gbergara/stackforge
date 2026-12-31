// [#123] Rivals and world companies have a home country (gravity draw) and offices abroad (hierarchical entry).
import { act, newGame, registerNow, seedRivals, seedWorld } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { rivalsIn } from "../engine/rivals";
import { rivalOffices } from "../engine/founders";
import { ranking } from "../engine/ranking";
import { MarketView } from "./screens/MarketView";

describe("[#123] home countries and offices abroad", () => {
  it("bigger companies reach further, nearest and biggest markets first", () => {
    const s = newGame(115, "mad", undefined, 2015);
    seedRivals(s, "saas");
    const rv = rivalsIn(s, "saas")[0];
    rv.founder = { name: "Ana Ruiz", cc: "ES", style: "reactor" };
    Object.assign(rv, { model: "sub", price: 20 }); // €12 a user a year
    const offices = (users: number) => {
      rv.users = users;
      rv.hist = [];
      return rivalOffices(s, rv);
    };
    expect(offices(1.7e5)).toEqual(["ES"]);
    const mid = offices(8e6),
      big = offices(1.7e9);
    expect(mid.length).toBeGreaterThan(2);
    expect(big.length).toBeGreaterThan(60);
    expect(big.slice(0, mid.length)).toEqual(mid);
    expect(mid).toContain("FR");
  });

  it("the world ranking lists offices, and the Market screen shows a rival's", () => {
    const s = newGame(115, undefined, undefined, 1998);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    s.cash = 900000;
    act(s, { t: "bank" });
    act(s, { t: "cowork" });
    act(s, { t: "buyUsed", id: "beige" });
    act(s, {
      t: "newProduct",
      name: "Ledgerly",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    } as never);
    const p = s.products[0];
    p.stage = "live";
    p.users = 500;
    seedRivals(s, "saas");
    seedWorld(s);
    const rows = ranking(s);
    expect(rows.every((r) => Array.isArray(r.offices))).toBe(true);
    expect(rows.some((r) => (r.offices?.length ?? 0) > 5)).toBe(true);
    expect(rows.find((r) => r.me)?.offices).toEqual(["ES"]);
    const rv = rivalsIn(s, "saas")[0];
    rv.founder = { name: "Ana Ruiz", cc: "ES", style: "reactor" };
    rv.users = 5e7;
    rv.hist = [];
    expect(rivalOffices(s, rv).length).toBeGreaterThan(1);
    const html = renderToStaticMarkup(createElement(MarketView, { s, p }));
    expect(html).toContain("offices in");
    expect(html).toContain("Offices in");
  });
});
