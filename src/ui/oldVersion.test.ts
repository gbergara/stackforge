// [#125] Old versions after an app rewrite: users move over at the old client's pace, the old codebase brings bugs,
// and switching it off after notice makes some of the rest leave.
import { act, legacyDay } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { LEGACY_CHURN, LEGACY_NOTICE, legacyRate, startLegacy } from "../engine/oldVersion";
import { createProduct } from "../engine/products";
import { DOCS } from "../engine/docs";
import { Tech } from "./screens/Products";

const game = (client: string) => {
  const s = newGame(5, undefined, undefined, 2014);
  s.savings += 3000;
  registerNow(s, "Testco", "llc");
  const p = createProduct(s, {
    name: "Appy",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "none", client, db: "mysql", host: "closet" },
    features: ["Invoicing"],
  } as never);
  Object.assign(p, { stage: "live", launchDay: s.day, users: 10000, paying: 1000 });
  return { s, p };
};

describe("[#125] old versions after a rewrite", () => {
  it("phone users move over in about a week; desktop users stay for years", () => {
    expect(0.5 ** (1 / 7)).toBeCloseTo(1 - legacyRate("ios"), 6);
    expect((1 - legacyRate("win32")) ** (18 * 30.44)).toBeCloseTo(0.912, 3);
    const { s, p } = game("ios");
    startLegacy(s, p, "ios");
    for (let d = 0; d < 7; d++) legacyDay(s);
    expect(p.legacy!.share).toBeCloseTo(0.5, 2);
  });
  it("web apps have no old version", () => {
    const { s, p } = game("none");
    startLegacy(s, p, "none");
    expect(p.legacy).toBeUndefined();
  });
  it("switching it off gives notice, then the rest upgrade or leave, and the Tech tab shows it", () => {
    const { s, p } = game("win32");
    startLegacy(s, p, "win32");
    expect(act(s, { t: "sunsetLegacy", id: p.id })).toMatch(/switches off in 90 days/);
    expect(p.legacy!.off).toBe(s.day + LEGACY_NOTICE);
    const html = renderToStaticMarkup(createElement(Tech, { s, p }));
    expect(html).toContain("The old Win32 app is still running");
    expect(html).toContain("Switching off in 90 days");
    const users = p.users,
      left = p.users * p.legacy!.share;
    s.day = p.legacy!.off!;
    legacyDay(s);
    expect(p.legacy).toBeUndefined();
    // those who leave with the old version, and the day's ordinary churn
    const gone = Math.round(left * LEGACY_CHURN);
    expect(users - p.users).toBeGreaterThanOrEqual(gone);
    expect(users - p.users).toBeLessThan(gone * 1.1);
    expect(DOCS.some((d) => d.id === "oldversion")).toBe(true);
  });
});
