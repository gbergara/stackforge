// [#28] Platform shifts: a web-only consumer product loses reach as people move to phones; a phone client wins it back.
import { act, createProduct, newGame, registerNow, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { product } from "../engine/products";

import { MarketView } from "./screens/MarketView";

const web = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };

describe("[#28] platform shifts", () => {
  /** where people are in July of a year, and how many of them a product built this way reaches */
  const devices = (y: number, cat: "community" | "saas" = "community", stack: object = web) => {
    const s = newGame(3, undefined, undefined, 1998);
    const p = createProduct(s, { name: "Chatter", cat, model: "ads", stack, features: ["Profiles"] } as never);
    s.start = `${y}-07-02T12:00:00`;
    return product(s, p).devices;
  };
  it("device shares follow StatCounter: phones pass desktop in 2017", () => {
    expect(devices(2005)!.mobile).toBe(0);
    expect(devices(2010)!.mobile).toBeLessThan(0.05);
    expect(devices(2017)!.mobile).toBeGreaterThan(0.5);
    const d = devices(2024)!;
    expect(d.desktop + d.mobile).toBeCloseTo(1, 6);
  });

  it("a web-only community reaches less each year; React Native restores it; business software is unaffected", () => {
    expect(devices(2006)!.reach).toBeCloseTo(1, 2);
    expect(devices(2020)!.reach).toBeLessThan(0.6);
    expect(devices(2020, "community", { ...web, client: "rn" })!.reach).toBeGreaterThan(0.95);
    expect(devices(2020, "community", { ...web, frontend: "none", client: "ios" })!.reach).toBeLessThan(0.3);
    expect(devices(2020, "saas")).toBeNull();
  });

  it("the product's growth uses it, it warns once, and the Market screen shows the device line", () => {
    const s = newGame(3, undefined, undefined, 1998);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    s.cash = 900000;
    act(s, { t: "bank" });
    act(s, { t: "cowork" });
    act(s, { t: "buyUsed", id: "beige" });
    act(s, { t: "newProduct", name: "Chatter", cat: "community", model: "ads", stack: web, features: ["Profiles"] } as never);
    const p = s.products[0];
    expect(p).toBeTruthy();
    p.stage = "live";
    p.users = 1000;
    s.day += 365 * 18; // 2016
    tick(s);
    expect(p.reachWarned).toBeTruthy();
    const warned = p.reachWarned;
    tick(s);
    expect(p.reachWarned).toBe(warned);
    const html = renderToStaticMarkup(createElement(MarketView, { s, p }));
    expect(html).toContain("phones and tablets");
    expect(html).toContain("only through the browser");
  });
});
