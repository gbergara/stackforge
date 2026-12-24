// [#33] The Industries reference: every industry with its share of companies, spending power and the rules of the year.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { INDUSTRIES } from "../engine/data/industries";
import { Industries } from "./screens/Industries";

describe("[#33] industries", () => {
  it("shares come from Eurostat and the rules follow the year", () => {
    const total = INDUSTRIES.reduce((a, i) => a + i.share, 0);
    expect(total).toBeGreaterThan(0.7);
    expect(total).toBeLessThan(1);
    const s = newGame(2, "mad", undefined, 2010);
    let html = renderToStaticMarkup(createElement(Industries, { s }));
    for (const i of INDUSTRIES) expect(html).toContain(i.l);
    expect(html).not.toContain("PSD2");
    s.day += 365 * 9;
    html = renderToStaticMarkup(createElement(Industries, { s }));
    expect(html).toContain("PSD2");
  });
});
