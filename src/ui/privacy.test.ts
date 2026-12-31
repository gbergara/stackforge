// [#20] Data breaches and the law of the day: none before 2000, Spain's LOPD, then the GDPR.
import { privacyMonth } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { createProduct } from "../engine/products";
import { registerNow } from "../engine/incorporation";
import { privacy } from "../engine/privacy";
import { PrivacyCard } from "./privacyCard";
import type { GameState } from "../engine/types";

function co(y: number) {
  const s = newGame(5, undefined, undefined, y);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 1e6;
  Object.assign(
    createProduct(s, {
      name: "Ledgerly",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    }),
    { stage: "live", users: 50000, tasks: null },
  );
  return s;
}
/** lets months go by until a breach happens */
const leak = (s: GameState) => {
  while (!s.breaches?.length) privacyMonth(s);
  return s.breaches[0];
};
const toDate = (s: GameState, ymd: string) => {
  const t = new Date(ymd).getTime();
  while (new Date(s.start).getTime() + s.day * 864e5 < t) s.day++;
};

describe("[#20] data protection", () => {
  it("the law follows the calendar in Spain, and the monthly hazard matches 27.9% in 24 months", () => {
    const s = co(1998);
    expect(privacy(s).law).toBe("none");
    expect(privacy(s).fine).toBe(0);
    toDate(s, "2000-02-01");
    expect(privacy(s).law).toBe("lopd");
    expect(privacy(s).fine).toBeCloseTo(60101.21);
    toDate(s, "2018-06-01");
    expect(privacy(s).law).toBe("gdpr");
    expect(1 - Math.pow(1 - privacy(s).chance, 24)).toBeCloseTo(0.279, 3);
  });

  it("a breach books its cost and fine, is recorded, and the product card shows it", () => {
    const s = co(2019);
    const cash = s.cash,
      b = leak(s);
    expect(b.records).toBeGreaterThan(0);
    expect(b.fine).toBeGreaterThan(40000);
    expect(cash - s.cash).toBeCloseTo(b.cost + b.fine, -1);
    const html = renderToStaticMarkup(createElement(PrivacyCard, { s }));
    expect(html).toContain("GDPR");
    expect(html).not.toContain("AEPD"); // nor is it the authority everywhere
    expect(html).toContain("Ledgerly");
  });

  it("[#378] the news doesn't name Spain's authority in every country", () => {
    const s = co(2019);
    leak(s);
    expect(s.feed[0].text).toContain("the data protection authority");
    expect(s.feed[0].text).not.toContain("AEPD");
  });

  it("over many months breaches happen at about the published rate", () => {
    const s = co(2019);
    let n = 0;
    for (let m = 0; m < 600; m++) {
      s.day += 30;
      const k = (s.breaches ?? []).length;
      privacyMonth(s);
      n += (s.breaches ?? []).length - k;
    }
    expect(n).toBeGreaterThan(2);
    expect(n).toBeLessThan(20);
  });
});
