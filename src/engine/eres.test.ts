// [#79] e-Residency: apply any time from December 2014, with or without a company; it makes an Estonian OÜ quick and cheap.
import { act, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { abroad } from "./employment";
import { registering } from "./incorporation";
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
    expect(registering(s).card).toBe(true);
  });
  it("an e-resident opens an Estonian company online, far cheaper and faster than through lawyers", () => {
    const s = newGame(6, "bcn", undefined, 2016);
    s.savings += 50000;
    registerNow(s, "Testco", "llc");
    const before = abroad(s, "EE");
    s.eres = { applied: s.day - 40, ready: s.day - 1 };
    const now = abroad(s, "EE");
    expect(now).toMatchObject({ cost: 465, days: 11 });
    expect(before.cost).toBeGreaterThan(now.cost * 5);
    expect(before.days).toBeGreaterThan(now.days);
    expect(abroad(s, "DE").cost).toBeGreaterThan(now.cost); // only Estonia
  });
});
