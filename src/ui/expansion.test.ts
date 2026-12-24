// [#123] Rivals and world companies have a home country (gravity draw) and offices abroad (hierarchical entry).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { seedRivals, rivalsIn } from "../engine/rivals";
import { distKm, officesOf, originFor } from "../engine/expansion";
import { rivalOffices } from "../engine/founders";
import { ranking, seedWorld } from "../engine/ranking";
import { GEO } from "../engine/data/geo";
import { MarketView } from "./screens/MarketView";

describe("[#123] home countries and offices abroad", () => {
  it("distances and the gravity draw of origins are sensible", () => {
    expect(distKm("ES", "FR")).toBeGreaterThan(950);
    expect(distKm("ES", "FR")).toBeLessThan(1150);
    const n: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const c = originFor("ES", 2010, (i + 0.5) / 1000);
      expect(GEO[c]).toBeTruthy();
      n[c] = (n[c] ?? 0) + 1;
    }
    const top = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
    expect(top).toBe("ES");
    expect(n.ES / 1000).toBeLessThan(0.5);
    expect((n.FR ?? 0) + (n.DE ?? 0) + (n.GB ?? 0)).toBeGreaterThan(100);
  });

  it("bigger companies reach further, nearest and biggest markets first", () => {
    expect(officesOf("ES", 2e6, 2015)).toEqual(["ES"]);
    const mid = officesOf("ES", 1e8, 2015),
      big = officesOf("ES", 2e10, 2015);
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
