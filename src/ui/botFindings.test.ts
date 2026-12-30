// Things the random-play bot found in an 80-year game (#151–#155): engine → action → state → what the UI reads.
import { act, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { veteran } from "../engine/state";
import { createProduct } from "../engine/products";

import { registerNow } from "../engine/incorporation";
import { fundamental, listCompany, lossDrag, offerRoom } from "../engine/market";
import { outsideControl } from "../engine/board";
import { saleValue, sunsetTick } from "../engine/sunset";
import { Markets } from "./screens/Markets";
import { Finance } from "./screens/Finance";
import { makeOfferTo } from "../engine/hiring";
import { reliabilityDay } from "../engine/reliability";

function listed() {
  const s = veteran(newGame(5, "mad"));
  s.savings += 5000;
  registerNow(s, "Acme", "corp");
  s.cash = 10_000_000;
  s.savings = 100_000;
  s.cap = [
    { n: "You", pct: 85, color: "#fff" },
    { n: "Public shareholders", pct: 15, color: "#5ad49a" },
  ];
  listCompany(s, 2e8, "ES");
  return s;
}

describe("bot findings", () => {
  it("[#151] a listed company can't re-register as a sole trader or a limited company", () => {
    const s = listed();
    for (const form of ["sole", "llc"] as const) {
      const msg = act(s, { t: "register", name: "Acme", form } as never);
      expect(msg).toMatch(/listed company has to stay a corporation/);
      expect(s.company?.form).toBe("corp");
      expect(s.incorp).toBeUndefined();
    }
  });
  it("[#152] offerings stop at 20% more shares in 12 months, and the screen shows what's left", () => {
    const s = listed(),
      shares0 = s.stock!.shares;
    let raised = 0;
    for (let i = 0; i < 20; i++) {
      const room = offerRoom(s).cash;
      if (room < 1) break;
      const cash = s.cash;
      act(s, { t: "offering", amt: room });
      raised += s.cash - cash;
    }
    expect(s.stock!.shares / shares0).toBeLessThanOrEqual(1.2 + 1e-9);
    expect(raised).toBeGreaterThan(0);
    expect(act(s, { t: "offering", amt: 1_000_000 })).toMatch(/full prospectus/);
    s.day += 366;
    expect(offerRoom(s).cash).toBeGreaterThan(0);
    expect(renderToStaticMarkup(createElement(Markets, { s }))).toContain("under 20% more shares a year");
  });
  it("[#152] the market prices in future losses, and a bigger offering pushes the price further down", () => {
    const s = listed();
    const before = fundamental(s);
    s.monthly = Array.from(
      { length: 12 },
      (_, i) => ({ label: `M${i}`, rev: 10_000, cost: 1_000_000, books: { rev: {}, exp: {}, capex: 0, fin: 0, days: 30 } }) as never,
    );
    expect(lossDrag(s)).toBeCloseTo(990_000 * 12 * 3.79, -5);
    expect(fundamental(s)).toBeLessThan(before);
    const p0 = s.stock!.price,
      room = offerRoom(s).cash;
    act(s, { t: "offering", amt: room });
    // 5% discount, then 0.3 × the share of new shares (up to 20%): below 0.95 of the old price
    expect(s.stock!.price).toBeLessThan(p0 * 0.95 * 0.96);
  });
  it("a candidate who named a counter doesn't accept the same lower offer on a later try", () => {
    const s = veteran(newGame(5, "mad"));
    s.savings += 2000;
    registerNow(s, "Acme", "llc");
    s.cash = 100_000;
    act(s, { t: "bank" });
    act(s, { t: "cowork" });
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 2000, remote: "hybrid", lang: "en", chan: "board", team: s.teams[0].id } as never);
    const j = s.jobs[0];
    for (let i = 0; i < 60 && !j.apps.length; i++) tick(s);
    const a = j.apps[0];
    expect(a).toBeDefined();
    a.counter = Math.round(a.ask * 1.3);
    const low = Math.round(a.ask * 1.05);
    for (let i = 0; i < 20; i++) expect(makeOfferTo(s, j.id, a.id, low)).toMatch(/already turned that down/);
    expect(s.people.some((p) => p.name === a.name)).toBe(false);
  });
  it("[#184] Finance's 'Owed to you' counts every open invoice, like Client work", () => {
    const s = veteran(newGame(5, "mad"));
    s.savings += 2000;
    registerNow(s, "Acme", "llc");
    s.receivables.push(
      { id: "a", client: "X", title: "A", amt: 814, issued: 0, due: 30, pays: 60, bad: false, note: "" },
      { id: "b", client: "Y", title: "B", amt: 671, issued: 0, due: 30, pays: 60, bad: true, note: "" },
    );
    const html = renderToStaticMarkup(createElement(Finance, { s, go: () => {}, dispatch: () => {} } as never));
    expect(html).toContain("1,485");
  });
  it("an outage message counts the same users as the incident history", () => {
    const s = veteran(newGame(5, "mad"));
    s.savings += 2000;
    registerNow(s, "Acme", "llc");
    const p = createProduct(s, {
      name: "Site",
      cat: "website",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: [],
    });
    p.stage = "live";
    p.users = 40_000;
    for (let i = 0; i < 4000 && !p.incidents?.length; i++) {
      s.day++;
      p.users = 40_000;
      reliabilityDay(s, p);
    }
    const inc = p.incidents![0],
      msg = JSON.stringify(s.feed.filter((f) => f.day === inc.d));
    expect(msg).toContain(inc.users.toLocaleString("en"));
  });
  it("a game sold once is valued on what it earned in the last year, not on €1 a user", () => {
    const s = veteran(newGame(5, "mad"));
    s.savings += 2000;
    registerNow(s, "Acme", "llc");
    const p = createProduct(s, {
      name: "Quest",
      cat: "game",
      model: "once",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Levels"],
    });
    p.stage = "live";
    p.users = 27_000;
    p.mrr = 0;
    s.monthly = Array.from(
      { length: 12 },
      () => ({ rev: 27_000, cost: 5000, books: { rev: { "Licence sales|Quest": 27_000 }, exp: {} } }) as never,
    );
    expect(saleValue(s, p)).toBeGreaterThan(300_000);
  });
  it("[#153] coworking desks can't be sublet, and a tenant never pays more than the going rate", () => {
    const s = veteran(newGame(5, "mad"));
    registerNow(s, "Acme", "llc");
    const cw = s.offices.find((o) => o.kind !== "office");
    if (cw) expect(act(s, { t: "sublet", office: cw.id, who: "X", desks: 1, rent: 99_999, months: 12 } as never)).toMatch(/Coworking/);
    s.offices.push({
      id: "ofb",
      city: "mad",
      kind: "office",
      name: "Big",
      m2: 400,
      desks: 40,
      cond: 70,
      own: false,
      rent: 6000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    } as never);
    act(s, { t: "sublet", office: "ofb", who: "X", desks: 4, rent: 99_999, months: 12 } as never);
    const o = s.offices.find((x) => x.id === "ofb")!;
    expect(o.sublet).toBeDefined();
    expect(o.sublet!.rent).toBeLessThan(99_999);
    expect(o.sublet!.rent).toBeLessThanOrEqual(4 * 1000);
  });
  it("[#154] a product worth nothing gets no €0 offer", () => {
    const s = veteran(newGame(5, "mad"));
    s.savings += 2000;
    registerNow(s, "Acme", "llc");
    const p = createProduct(s, {
      name: "Ledger",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    });
    p.stage = "live";
    p.users = 50;
    p.paying = 0;
    p.mrr = 0;
    s.day = 100;
    p.sale = s.day;
    sunsetTick(s);
    expect(s.feed.some((f) => /Offer for/.test(f.title) && f.choices)).toBe(false);
    expect(s.feed.some((f) => /No buyer/.test(f.title))).toBe(true);
  });
  it("[#155] listing brings a board where the shareholders' directors hold the majority", () => {
    const s = listed();
    expect(s.board).toBeDefined();
    expect(outsideControl(s.board!)).toBe(true);
    expect(s.board!.seats.filter((x) => x.k === "independent").length * 2).toBeGreaterThanOrEqual(s.board!.seats.length);
  });
});
