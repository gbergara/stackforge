// Second-hand computers show the same Output line as new ones: the work their user would gain or lose.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { usedPCs } from "../engine/gear";
import { Upgrades } from "./screens/Company";

const store: Record<string, string> = {};
(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => void (store[k] = v),
  removeItem: (k: string) => void delete store[k],
};
(globalThis as { sessionStorage?: unknown }).sessionStorage ??= (globalThis as { localStorage?: unknown }).localStorage;

describe("second-hand computers", () => {
  it("each card shows Output against the machine its user has now", () => {
    const s = newGame(3);
    s.day += 365 * 4; // a few years in, so older models are on sale
    const used = usedPCs(s);
    expect(used.length).toBeGreaterThan(0);
    const html = renderToStaticMarkup(createElement(Upgrades, { s, part: "gear" }));
    const part = html.slice(html.indexOf("Second-hand"));
    expect(part).toContain("Output");
    expect(part.match(/vs now|same as now/g)?.length ?? 0).toBeGreaterThanOrEqual(used.length);
    expect(part).toContain("compared with the machine you use now, computer alone");
  });
});
