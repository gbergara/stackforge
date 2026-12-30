// [#277] Target products in deals: claimed vs verified product-detail view, portfolio comparison and acquired UI.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { fmtK, newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { dealsMonth } from "../engine/acquisitions";
import { seedWorld } from "../engine/ranking";
import { createProduct } from "../engine/products";
import { dealItems } from "../engine/dealProducts";
import { setLang } from "../i18n";
import { DealProductDetail, DealProductsList } from "./DealProducts";
import { Acquire } from "./screens/Acquire";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;

function setup(seed = 277) {
  const s = newGame(seed, "mad", "Buyer", 2012);
  s.savings += 2000;
  registerNow(s, "Buyer", "llc");
  s.cash = 50_000_000;
  act(s, { t: "bank" });
  seedWorld(s);
  s.world!.deals = [];
  dealsMonth(s);
  return s;
}
afterEach(() => setLang("en"));

describe("[#277] deal product UI", () => {
  it("lists products with seller claims before due diligence and verified numbers after", () => {
    const s = setup();
    const d = s.world!.deals!.find((x) => x.products >= 2)!;
    const items = dealItems(s, d);
    const before = renderToStaticMarkup(createElement(DealProductsList, { s, d, onOpen: () => {} }));
    expect(before).toContain("Unverified: seller claims");
    expect(before).toContain("View product");
    expect(before).toContain(items[0].name);
    expect(before).toContain("If merged in");
    expect(before).toContain(fmtK(items[0].claimed.mrr));
    expect(before).not.toContain("verified after due diligence");
    d.dd = true;
    const after = renderToStaticMarkup(createElement(DealProductsList, { s, d, onOpen: () => {} }));
    expect(after).toContain("verified after due diligence");
    expect(after).toContain("Verified");
    expect(after).toContain(fmtK(items[0].actual.mrr));
    expect(after).not.toContain("Unverified: seller claims");
  });

  it("opens the product detail with summary, pricing, tech, history and risks hidden/revealed by due diligence", () => {
    const s = setup(278);
    const d = s.world!.deals!.find((x) => x.products >= 2)!;
    const t = dealItems(s, d)[0];
    const own = createProduct(s, {
      name: "My same-category app",
      cat: t.cat,
      model: t.model,
      stack: t.stack,
      features: [],
    });
    own.users = 1234;
    own.mrr = t.model === "once" ? 0 : 4321;
    const claimed = renderToStaticMarkup(createElement(DealProductDetail, { s, d, t }));
    for (const text of [
      t.name,
      "Unverified: seller claims",
      "Claimed numbers",
      "Product summary",
      "Pricing",
      "Tech, quality &amp; reliability",
      "Features and backlog",
      "History and changelog",
      "Compare with your portfolio",
      "Risks hidden until due diligence",
      "Bugs, technical debt, real churn, uptime and security are unverified.",
      fmtK(t.claimed.mrr),
    ])
      expect(claimed, text).toContain(text);
    expect(claimed).toContain(own.name); // own same-category product in comparison
    expect(claimed).toContain("your products in it: 1");
    expect(claimed).not.toContain("Verified risks");
    d.dd = true;
    const verified = renderToStaticMarkup(createElement(DealProductDetail, { s, d, t }));
    for (const text of [
      "Verified after due diligence",
      "Verified numbers",
      "Verified risks",
      "target, verified",
      fmtK(t.actual.mrr),
      fmtK(t.actual.revenue === 0 ? 1 : t.actual.revenue),
    ])
      expect(verified, text).toContain(text);
    expect(verified).not.toContain("Claimed numbers");
  });

  it("integrates into Acquire with due diligence button and translations", () => {
    const s = setup(279);
    const html = renderToStaticMarkup(createElement(Acquire, { s }));
    expect(html).toContain("Unverified: seller claims");
    expect(html).toContain("View product");
    expect(html).toContain("Check the books (due diligence)");
    setLang("es");
    const es = renderToStaticMarkup(createElement(DealProductsList, { s, d: s.world!.deals![0], onOpen: () => {} }));
    expect(es).toContain("Sin verificar: cifras del vendedor");
    expect(es).toContain("Ver producto");
    const t = dealItems(s, s.world!.deals![0])[0];
    const det = renderToStaticMarkup(createElement(DealProductDetail, { s, d: s.world!.deals![0], t }));
    expect(det).toContain("Resumen del producto");
    expect(det).toContain("Precios");
    expect(det).toContain("Historial y registro de cambios");
  });
});
