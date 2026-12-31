// [#99][#228] Hosting and distribution bills follow the kind of product and the year; desktop apps don't pay for web servers.
import { accrueDay, act, createProduct, newGame, productDay, veteran } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { books } from "../engine/ledger";
import { hosting } from "../engine/hosting";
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
    expect(books(s).hosts[p.id]).toBeGreaterThan(200);
    expect(books(s).hosting).toBe(books(s).hosts[p.id]);
    expect(hosting(s, p, 1997).options.shared).toBeLessThan(40);
    // after ADSL the office server gets cheap
    expect(hosting(s, p, 2003).options.closet).toBeLessThan(80);
  });
  it("cloud bills grow with traffic; Oracle adds its licence", () => {
    const s = newGame(33, "mad", undefined, 2010);
    const big = {
      stack: { backend: "php", frontend: "none", client: "none", db: "postgres", host: "cloud" },
      users: 50000,
      cat: "website",
    } as never;
    expect(hosting(s, big, 2024).bill.total).toBeGreaterThan(hosting(s, { ...(big as object), users: 300 } as never, 2024).bill.total * 5);
    const ora = {
      stack: { backend: "php", frontend: "none", client: "none", db: "oracle", host: "vps" },
      users: 300,
      cat: "website",
    } as never;
    expect(hosting(s, ora, 2010).bill.licence).toBeGreaterThan(200);
  });
  it("the picker lists the options open that year with their bills, including shared hosting in 1997", () => {
    const s = newGame(32, "mad", undefined, 1997);
    const p = site(s, "closet");
    const opts = migrationOptions(s, p, "host");
    expect(opts.map((o) => o.v)).toContain("shared");
    expect(opts.map((o) => o.v)).not.toContain("vps");
    const html = renderToStaticMarkup(createElement(HostPicker, { s, p, opts, to: "", setTo: () => {} }));
    expect(html).toContain("Shared web hosting");
    expect(html).toContain(`€${hosting(s, p, 1997).options.shared}`);
  });
});

describe("[#228] specs and costs by kind of product", () => {
  it("desktop software runs on the customer's device: no app servers or licences, only distribution", () => {
    const s = newGame(41, "mad", undefined, 1997);
    const p = desktop(s);
    const b = hosting(s, p, 1997).bill;
    expect(hosting(s, p).offline).toBe(true);
    expect(b.mode).toBe("distribution");
    expect(b.servers).toBe(0);
    expect(b.licence).toBe(0);
    expect(b.total).toBeGreaterThan(0);
    expect(b.total).toBeLessThan(60);
    const web = hosting(s, { ...p, cat: "website" }, 1997).bill;
    expect(web.mode).toBe("hosted");
    expect(b.total).toBeLessThan(web.total / 5);
    expect(books(s).hosts[p.id]).toBe(hosting(s, p, 1997).bill.total);
  });

  it("a cloud feature on desktop brings a backend and its hosting with it", () => {
    const s = newGame(42, "mad", undefined, 2005);
    const p = desktop(s);
    p.users = 2000;
    p.features.push({ id: "cloud", name: "Cloud sync", status: "done", origin: "request", votes: 5 });
    expect(hosting(s, p).offline).toBe(false);
    const b = hosting(s, p, 2005).bill;
    expect(b.mode).toBe("hosted");
    expect(b.servers).toBeGreaterThan(0);
    expect(b.licence).toBeGreaterThan(200); // Oracle on the server
    expect(b.total).toBeGreaterThan(hosting(s, desktop(s), 2005).bill.total);
  });

  it("1990s desktop and game copies pay physical media and a retail margin; later sales go direct", () => {
    const s = newGame(41, "mad", undefined, 1995);
    const stack = { backend: "php", frontend: "none", client: "win32", db: "mysql", host: "shared" };
    const d95 = hosting(s, { cat: "desktop", model: "once", stack }, 1995).channel;
    expect(d95.boxed).toBe(1);
    expect(d95.fee).toBeCloseTo(0.35, 5);
    expect(d95.media).toBeGreaterThan(2.5);
    const d15 = hosting(s, { cat: "desktop", model: "once", stack }, 2015).channel;
    expect(d15.boxed).toBe(0);
    expect(d15.fee).toBe(0);
    expect(d15.media).toBe(0);
    const g95 = hosting(s, { cat: "game", model: "once", stack }, 1995).channel;
    const g24 = hosting(s, { cat: "game", model: "once", stack }, 2024).channel;
    expect(g95.boxed).toBe(1);
    expect(g95.media).toBeGreaterThan(2.5);
    expect(g24.boxed).toBe(0);
    expect(g24.platform).toBe(0.3);
    expect(g24.fee).toBeCloseTo(0.3, 5);
  });

  it("a desktop licence sale books media and retail fees in the engine's books", () => {
    const s = newGame(43, "mad", undefined, 1995);
    desktop(s, { backend: "none" });
    for (let i = 0; i < 12; i++) productDay(s);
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
    expect(hosting(s, off).offline).toBe(true);
    expect(hosting(s, off, 2015).bill.mode).toBe("none");
    expect(books(s).hosts[off.id]).toBe(0);
    expect(hosting(s, off, 2015).channel).toMatchObject({ appStore: true, platform: 0.3, fee: 0.3 });
    expect(hosting(s, off, 2021, 500_000).channel.platform).toBe(0.15);
    expect(hosting(s, off, 2021, 2_000_000).channel.platform).toBe(0.3);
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
    expect(hosting(s, withBackend, 2015).bill.mode).toBe("hosted");
    expect(books(s).hosts[withBackend.id]).toBeGreaterThan(0);
    const ads = createProduct(s, {
      name: "Free",
      cat: "mobile",
      model: "ads",
      features: ["Onboarding"],
      stack: { backend: "none", frontend: "none", client: "android", db: "sqlite", host: "shared" },
    });
    expect(hosting(s, ads, 2024, 0).channel.fee).toBe(0);
  });

  it("games only pay for servers when online; boxed retail becomes a 30% digital platform cut", () => {
    const s = newGame(45, "mad", undefined, 2010);
    const stack = { backend: "php", frontend: "none", client: "win32", db: "mysql", host: "cloud" };
    const offline = createProduct(s, { name: "Quest", cat: "game", model: "once", features: ["Core gameplay"], stack });
    offline.stage = "live";
    offline.users = 5000;
    expect(hosting(s, offline, 2010).bill.mode).toBe("distribution");
    expect(hosting(s, offline, 2010).bill.servers).toBe(0);
    expect(hosting(s, offline, 2010).bill.licence).toBe(0);
    const online = createProduct(s, { name: "Arena", cat: "game", model: "once", features: ["Core gameplay"], stack });
    online.stage = "live";
    online.users = 5000;
    online.features.push({ id: "mp", name: "Multiplayer", status: "done", origin: "request", votes: 8 });
    const b = hosting(s, online, 2010).bill;
    expect(b.mode).toBe("hosted");
    expect(b.servers).toBeGreaterThan(0);
    expect(b.total).toBeGreaterThan(hosting(s, offline, 2010).bill.total);
    const mobileGame = { cat: "game", model: "once", stack: { ...stack, client: "ios" } } as const;
    expect(hosting(s, mobileGame, 2024, 100).channel).toMatchObject({ appStore: true, platform: 0.15 });
  });

  it("APIs and AI pay per request and inference; websites, shops, communities and SaaS stay hosted", () => {
    const s = newGame(46, "mad", undefined, 2024);
    const stack = { backend: "fastapi", frontend: "none", client: "none", db: "postgres", host: "cloud" };
    const api = createProduct(s, { name: "Feed", cat: "api", model: "sub", features: ["REST API"], stack });
    api.stage = "live";
    api.users = 1000;
    const ba = hosting(s, api, 2024).bill;
    expect(ba.mode).toBe("hosted");
    expect(ba.requests).toBeGreaterThan(0);
    const ai = createProduct(s, { name: "Ask", cat: "ai", model: "sub", features: ["Chat"], stack });
    ai.stage = "live";
    ai.users = 1000;
    const bi = hosting(s, ai, 2024).bill;
    expect(bi.ai).toBeGreaterThan(0);
    expect(bi.requests).toBeGreaterThan(0);
    for (const cat of ["website", "shop", "community", "saas"] as const) {
      const p = createProduct(s, { name: `P${cat}`, cat, model: cat === "saas" ? "sub" : "ads", features: [CATS_SAFE[cat]], stack });
      p.stage = "live";
      p.users = 500;
      expect(hosting(s, p, 2024).bill.mode).toBe("hosted");
      expect(hosting(s, p, 2024).bill.total).toBeGreaterThan(0);
    }
  });

  it("old-style records without model or features still load and price", () => {
    const s = newGame(46, "mad", undefined, 1997);
    const p = {
      cat: "desktop",
      users: 500,
      stack: { backend: "php", frontend: "none", client: "win32", db: "oracle", host: "shared" },
    } as never;
    expect(hosting(s, p, 1997).bill.mode).toBe("distribution");
    expect(hosting(s, p, 1997).bill.licence).toBe(0);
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
    expect(books(s).hosts[desk.id]).toBeLessThan(60);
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
