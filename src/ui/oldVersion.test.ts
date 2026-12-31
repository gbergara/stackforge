// [#125] Old versions after an app rewrite: users move over at the old client's pace, the old codebase brings bugs,
// and switching it off after notice makes some of the rest leave.
import { act, createProduct, legacyDay, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LEGACY_CHURN, LEGACY_NOTICE } from "../engine/oldVersion";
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
    const { s, p } = game("ios");
    p.legacy = { from: "ios", start: s.day, share: 1 };
    for (let d = 0; d < 7; d++) legacyDay(s);
    expect(p.legacy!.share).toBeCloseTo(0.5, 2);
  });
  it("switching it off gives notice, then the rest upgrade or leave, and the Tech tab shows it", () => {
    const { s, p } = game("win32");
    p.legacy = { from: "win32", start: s.day, share: 1 };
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
