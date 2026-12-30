// [#79] e-Residency: apply any time from December 2014, with or without a company; it makes an Estonian OÜ quick and cheap.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { registerNow } from "./incorporation";
import { entitySetupCost, entitySetupDays, ERES_SUB } from "./employment";
import { eresReady } from "./eresidency";
import { EresBox } from "../ui/screens/Company";

const at = (s: ReturnType<typeof newGame>, y: number, m = 0, d = 1) => {
  s.day = Math.round((Date.UTC(y, m, d) - new Date(s.start).getTime()) / 864e5);
};
describe("[#79] e-Residency", () => {
  it("a founder with a Spanish company since the 1990s can apply from December 2014, not before", () => {
    const s = newGame(5, "bcn", undefined, 1998);
    s.savings += 50000;
    registerNow(s, "Testco", "llc");
    at(s, 2014, 5);
    expect(act(s, { t: "applyEres" })).toMatch(/opens on 1 December 2014/);
    expect(renderToStaticMarkup(createElement(EresBox, { s }))).toContain("opens on 1 December 2014");
    at(s, 2015, 2);
    expect(renderToStaticMarkup(createElement(EresBox, { s }))).toContain("Become an Estonian e-resident");
    expect(act(s, { t: "applyEres" })).toMatch(/Applied for e-Residency/);
    s.day = s.eres!.ready;
    expect(eresReady(s)).toBe(true);
  });
  it("an e-resident opens an Estonian company online, far cheaper and faster than through lawyers", () => {
    const s = newGame(6, "bcn", undefined, 2016);
    s.savings += 50000;
    registerNow(s, "Testco", "llc");
    const cost0 = entitySetupCost("EE", s),
      days0 = entitySetupDays(s, "EE");
    s.eres = { applied: s.day - 40, ready: s.day - 1 };
    expect(entitySetupCost("EE", s)).toBe(ERES_SUB.fee);
    expect(entitySetupDays(s, "EE")).toBe(ERES_SUB.days);
    expect(cost0).toBeGreaterThan(ERES_SUB.fee * 5);
    expect(days0).toBeGreaterThan(ERES_SUB.days);
    expect(entitySetupCost("DE", s)).toBeGreaterThan(ERES_SUB.fee); // only Estonia
  });
});
