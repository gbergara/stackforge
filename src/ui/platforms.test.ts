// [#28] Platform shifts: a web-only consumer product loses reach as people move to phones; a phone client wins it back.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { devicesAt, platformReach } from "../engine/platforms";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { tick } from "../engine/tick";
import { MarketView } from "./screens/MarketView";

const web = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };

describe("[#28] platform shifts", () => {
  it("device shares follow StatCounter: phones pass desktop in 2017", () => {
    expect(devicesAt(2005).mobile).toBe(0);
    expect(devicesAt(2010.5).mobile).toBeLessThan(0.05);
    expect(devicesAt(2017).mobile).toBeGreaterThan(0.5);
    const d = devicesAt(2024);
    expect(d.desktop + d.mobile).toBeCloseTo(1, 6);
  });

  it("a web-only community reaches less each year; React Native restores it; business software is unaffected", () => {
    const early = platformReach({ cat: "community", stack: web as never }, 2006).reach,
      late = platformReach({ cat: "community", stack: web as never }, 2020).reach;
    expect(early).toBeCloseTo(1, 2);
    expect(late).toBeLessThan(0.6);
    const rn = platformReach({ cat: "community", stack: { ...web, client: "rn" } as never }, 2020).reach;
    expect(rn).toBeGreaterThan(0.95);
    const ios = platformReach({ cat: "community", stack: { ...web, frontend: "none", client: "ios" } as never }, 2020).reach;
    expect(ios).toBeLessThan(0.3);
    expect(platformReach({ cat: "saas", stack: web as never }, 2020).reach).toBe(1);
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
