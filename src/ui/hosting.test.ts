// [#99][#228] Hosting and distribution bills follow the kind of product and the year; desktop apps don't pay for web servers.
import { act, accrueDay } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { veteran } from "../engine/state";
import { hostingNow, hostingOf } from "../engine/ledger";
import { createProduct, productDay } from "../engine/products";
import { channelOf, hostBill, isOfflineProduct, mediaCost, needsAppServers, productAnnualRevenue } from "../engine/hosting";
import { migrationOptions } from "../engine/migration";
import { HostPicker, Tech } from "./screens/Products";

const site = (s: ReturnType<typeof newGame>, host: string) => {
  const p = createProduct(s, {
    name: "Site",
    cat: "website",
    model: "ads",
    features: ["Articles"],
    stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host },
  });
  p.stage = "live";
  p.users = 300;
  return p;
};
const desktop = (s: ReturnType<typeof newGame>, opts: { backend?: string; features?: string[]; model?: "once" | "sub" } = {}) => {
  const p = createProduct(s, {
    name: "Write",
    cat: "desktop",
    model: opts.model ?? "once",
    features: opts.features ?? ["File formats"],
    stack: {
      backend: opts.backend ?? "php",
      frontend: "none",
      client: "win32",
      db: opts.backend === "none" ? "sqlite" : "oracle",
      host: "shared",
    },
  });
  p.stage = "live";
  p.users = 2000;
  return p;
};
const CATS_SAFE: Record<"website" | "shop" | "community" | "saas", string> = {
  website: "Articles",
  shop: "Product catalogue",
  community: "Profiles",
  saas: "Dashboards",
};
describe("[#99] hosting bills", () => {
  it("in 1997 an office server needs a leased line; shared hosting is cheap", () => {
    const s = newGame(31, "mad", undefined, 1997);
    const p = site(s, "closet");
    expect(hostingOf(p, s)).toBeGreaterThan(200);
    expect(hostingNow(s)).toBe(hostingOf(p, s));
    expect(hostBill(p, 1997, "shared").total).toBeLessThan(40);
    // after ADSL the office server gets cheap
    expect(hostBill(p, 2003, "closet").total).toBeLessThan(80);
  });
  it("cloud bills grow with traffic; Oracle adds its licence", () => {
    const big = {
      stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host: "cloud" },
      users: 50000,
      cat: "website",
    } as never;
    expect(hostBill(big, 2024).total).toBeGreaterThan(hostBill({ ...(big as object), users: 300 } as never, 2024).total * 5);
    const ora = {
      stack: { backend: "php", frontend: "none", client: "none", db: "oracle", host: "vps" },
      users: 300,
      cat: "website",
    } as never;
    expect(hostBill(ora, 2010).licence).toBeGreaterThan(200);
  });
  it("the picker lists the options open that year with their bills, including shared hosting in 1997", () => {
    const s = newGame(32, "mad", undefined, 1997);
    const p = site(s, "closet");
    const opts = migrationOptions(s, p, "host");
    expect(opts.map((o) => o.v)).toContain("shared");
    expect(opts.map((o) => o.v)).not.toContain("vps");
    const html = renderToStaticMarkup(createElement(HostPicker, { s, p, opts, to: "", setTo: () => {} }));
    expect(html).toContain("Shared web hosting");
    expect(html).toContain(`€${hostBill(p, 1997, "shared").total}`);
  });
});

describe("[#228] specs and costs by kind of product", () => {
  it("desktop software runs on the customer's device: no app servers or licences, only distribution", () => {
    const s = newGame(41, "mad", undefined, 1997);
    const p = desktop(s);
    const b = hostBill(p, 1997);
    expect(isOfflineProduct(p)).toBe(true);
    expect(b.mode).toBe("distribution");
    expect(b.servers).toBe(0);
    expect(b.licence).toBe(0);
    expect(b.total).toBeGreaterThan(0);
    expect(b.total).toBeLessThan(60);
    const web = hostBill({ ...p, cat: "website" }, 1997);
    expect(web.mode).toBe("hosted");
    expect(b.total).toBeLessThan(web.total / 5);
    expect(hostingOf(p, s)).toBe(hostBill(p, 1997).total);
  });

  it("a cloud feature on desktop brings a backend and its hosting with it", () => {
    const s = newGame(42, "mad", undefined, 2005);
    const p = desktop(s);
    p.users = 2000;
    p.features.push({ id: "cloud", name: "Cloud sync", status: "done", origin: "request", votes: 5 });
    expect(needsAppServers(p)).toBe(true);
    const b = hostBill(p, 2005);
    expect(b.mode).toBe("hosted");
    expect(b.servers).toBeGreaterThan(0);
    expect(b.licence).toBeGreaterThan(200); // Oracle on the server
    expect(b.total).toBeGreaterThan(hostBill(desktop(s), 2005).total);
  });

  it("1990s desktop and game copies pay physical media and a retail margin; later sales go direct", () => {
    const stack = { backend: "php", frontend: "none", client: "win32", db: "mysql", host: "shared" };
    const d95 = channelOf({ cat: "desktop", model: "once", stack }, 1995);
    expect(d95.boxedShare).toBe(1);
    expect(d95.feeRate).toBeCloseTo(0.35, 5);
    expect(d95.mediaPerCopy).toBeGreaterThan(2.5);
    const d15 = channelOf({ cat: "desktop", model: "once", stack }, 2015);
    expect(d15.boxedShare).toBe(0);
    expect(d15.feeRate).toBe(0);
    expect(d15.mediaPerCopy).toBe(0);
    const g95 = channelOf({ cat: "game", model: "once", stack }, 1995);
    const g24 = channelOf({ cat: "game", model: "once", stack }, 2024);
    expect(g95.boxedShare).toBe(1);
    expect(g95.mediaPerCopy).toBeGreaterThan(2.5);
    expect(g24.boxedShare).toBe(0);
    expect(g24.platformRate).toBe(0.3);
    expect(g24.feeRate).toBeCloseTo(0.3, 5);
    expect(mediaCost({ cat: "desktop", model: "once", stack }, 1995, 10)).toBeGreaterThan(20);
  });

  it("a desktop licence sale books media and retail fees in the engine's books", () => {
    const s = newGame(43, "mad", undefined, 1995);
    const p = desktop(s, { backend: "none" });
    for (let i = 0; i < 12; i++) productDay(s, p);
    expect(s.books.rev["Licence sales|Write"]).toBeGreaterThan(0);
    expect(s.books.exp["Products|Physical media and retail boxes"]).toBeGreaterThan(0);
    expect(s.books.exp["Products|Store and platform fees"]).toBeGreaterThan(0);
  });

  it("mobile apps pay the app store fee and only host a backend when the stack has one", () => {
    const s = newGame(44, "mad", undefined, 2015);
    const off = createProduct(s, {
      name: "Chat",
      cat: "mobile",
      model: "sub",
      features: ["Onboarding"],
      stack: { backend: "none", frontend: "none", client: "ios", db: "sqlite", host: "shared" },
    });
    off.stage = "live";
    off.users = 10000;
    off.paying = 500;
    off.mrr = 4500;
    expect(isOfflineProduct(off)).toBe(true);
    expect(hostBill(off, 2015).mode).toBe("none");
    expect(hostingOf(off, s)).toBe(0);
    expect(channelOf(off, 2015, productAnnualRevenue(s, off))).toMatchObject({ appStore: true, platformRate: 0.3, feeRate: 0.3 });
    expect(channelOf(off, 2021, 500_000).platformRate).toBe(0.15);
    expect(channelOf(off, 2021, 2_000_000).platformRate).toBe(0.3);
    accrueDay(s);
    expect(s.books.exp["Products|Store and platform fees"]).toBeGreaterThan(40);
    const withBackend = createProduct(s, {
      name: "Sync",
      cat: "mobile",
      model: "sub",
      features: ["Onboarding"],
      stack: { backend: "php", frontend: "none", client: "ios", db: "mysql", host: "cloud" },
    });
    withBackend.stage = "live";
    withBackend.users = 10000;
    expect(hostBill(withBackend, 2015).mode).toBe("hosted");
    expect(hostingOf(withBackend, s)).toBeGreaterThan(0);
    const ads = createProduct(s, {
      name: "Free",
      cat: "mobile",
      model: "ads",
      features: ["Onboarding"],
      stack: { backend: "none", frontend: "none", client: "android", db: "sqlite", host: "shared" },
    });
    expect(channelOf(ads, 2024, 0).feeRate).toBe(0);
  });

  it("games only pay for servers when online; boxed retail becomes a 30% digital platform cut", () => {
    const s = newGame(45, "mad", undefined, 2010);
    const stack = { backend: "php", frontend: "none", client: "win32", db: "mysql", host: "cloud" };
    const offline = createProduct(s, { name: "Quest", cat: "game", model: "once", features: ["Core gameplay"], stack });
    offline.stage = "live";
    offline.users = 5000;
    expect(hostBill(offline, 2010).mode).toBe("distribution");
    expect(hostBill(offline, 2010).servers).toBe(0);
    expect(hostBill(offline, 2010).licence).toBe(0);
    const online = createProduct(s, { name: "Arena", cat: "game", model: "once", features: ["Core gameplay"], stack });
    online.stage = "live";
    online.users = 5000;
    online.features.push({ id: "mp", name: "Multiplayer", status: "done", origin: "request", votes: 8 });
    const b = hostBill(online, 2010);
    expect(b.mode).toBe("hosted");
    expect(b.servers).toBeGreaterThan(0);
    expect(b.total).toBeGreaterThan(hostBill(offline, 2010).total);
    const mobileGame = { cat: "game", model: "once", stack: { ...stack, client: "ios" } } as const;
    expect(channelOf(mobileGame, 2024, 100)).toMatchObject({ appStore: true, platformRate: 0.15 });
  });

  it("APIs and AI pay per request and inference; websites, shops, communities and SaaS stay hosted", () => {
    const s = newGame(46, "mad", undefined, 2024);
    const stack = { backend: "fastapi", frontend: "none", client: "none", db: "postgres", host: "cloud" };
    const api = createProduct(s, { name: "Feed", cat: "api", model: "sub", features: ["REST API"], stack });
    api.stage = "live";
    api.users = 1000;
    const ba = hostBill(api, 2024);
    expect(ba.mode).toBe("hosted");
    expect(ba.requests).toBeGreaterThan(0);
    expect(ba.extra).toBeGreaterThanOrEqual(ba.requests);
    const ai = createProduct(s, { name: "Ask", cat: "ai", model: "sub", features: ["Chat"], stack });
    ai.stage = "live";
    ai.users = 1000;
    const bi = hostBill(ai, 2024);
    expect(bi.ai).toBeGreaterThan(0);
    expect(bi.requests).toBeGreaterThan(0);
    expect(bi.extra).toBeGreaterThan(bi.ai);
    for (const cat of ["website", "shop", "community", "saas"] as const) {
      const p = createProduct(s, { name: `P${cat}`, cat, model: cat === "saas" ? "sub" : "ads", features: [CATS_SAFE[cat]], stack });
      p.stage = "live";
      p.users = 500;
      expect(hostBill(p, 2024).mode).toBe("hosted");
      expect(hostBill(p, 2024).total).toBeGreaterThan(0);
    }
  });

  it("old-style records without model or features still load and price", () => {
    const p = {
      cat: "desktop",
      users: 500,
      stack: { backend: "php", frontend: "none", client: "win32", db: "oracle", host: "shared" },
    } as never;
    expect(hostBill(p, 1997).mode).toBe("distribution");
    expect(hostBill(p, 1997).licence).toBe(0);
  });

  it("the Tech panel shows the right lines: no app servers for desktop, app store fee for mobile", () => {
    const s = veteran(newGame(47, "mad", undefined, 1997));
    act(s, {
      t: "newProduct",
      name: "Write",
      cat: "desktop",
      model: "once",
      stack: { backend: "none", frontend: "none", client: "win32", db: "sqlite", host: "shared" },
      features: ["File formats"],
      team: "t0",
    } as never);
    const desk = s.products[0];
    desk.stage = "live";
    desk.users = 500;
    expect(desk.stack.backend).toBe("none");
    expect(hostingOf(desk, s)).toBeLessThan(60);
    const html = renderToStaticMarkup(createElement(Tech, { s, p: desk }));
    expect(html).toContain("Hosting and distribution");
    expect(html).toContain("No app servers: it runs on the customer");
    expect(html).toContain("Download and update site");
    expect(html).toContain("Boxed retail:");
    expect(html).toContain("One-off licence: no recurring server cost per user.");
    expect(
      renderToStaticMarkup(createElement(HostPicker, { s, p: desk, opts: migrationOptions(s, desk, "host"), to: "", setTo: () => {} })),
    ).toContain("Runs on the customer");

    const s2 = newGame(48, "mad", undefined, 2015);
    const mob = createProduct(s2, {
      name: "Chat",
      cat: "mobile",
      model: "sub",
      features: ["Onboarding"],
      stack: { backend: "none", frontend: "none", client: "ios", db: "sqlite", host: "shared" },
    });
    mob.stage = "live";
    mob.users = 1000;
    mob.mrr = 500;
    const mhtml = renderToStaticMarkup(createElement(Tech, { s: s2, p: mob }));
    expect(mhtml).toContain("No servers: it runs on the customer");
    expect(mhtml).toContain("App store fee (30%)");
    expect(mhtml).toContain("Store fees on current revenue");
    expect(
      renderToStaticMarkup(createElement(HostPicker, { s: s2, p: mob, opts: migrationOptions(s2, mob, "host"), to: "", setTo: () => {} })),
    ).toContain("Distributed by app stores");
  });
});
