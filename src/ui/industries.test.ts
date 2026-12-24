// [#33] The Industries reference: every industry with its share of companies, spending power and the rules of the year.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { INDUSTRIES } from "../engine/data/industries";
import { industryRows } from "../engine/industryMap";
import { Industries } from "./screens/Industries";

describe("[#33] industries", () => {
  it("shares come from Eurostat and the rules follow the year", () => {
    const total = INDUSTRIES.reduce((a, i) => a + i.share, 0);
    expect(total).toBeGreaterThan(0.7);
    expect(total).toBeLessThan(1);
    const s = newGame(2, "mad", undefined, 2010);
    const html = renderToStaticMarkup(createElement(Industries, { s }));
    for (const i of INDUSTRIES) expect(html).toContain(i.l);
    const psd2 = () =>
      industryRows(s)
        .find((r) => r.id === "finance")!
        .rules.find((r) => r.l.includes("PSD2"))!.state;
    expect(psd2()).toBe("later");
    s.day += 365 * 7;
    expect(psd2()).toBe("soon");
    s.day += 365 * 2;
    expect(psd2()).toBe("now");
  });
});

describe("[#135] the Industries view", () => {
  it("is generated from the engine tables: market size, sorting, rules and your products", () => {
    const s = newGame(2, "mad", undefined, 2019);
    const rows = industryRows(s);
    expect(rows.reduce((a, r) => a + r.market, 0)).toBeCloseTo(1, 6);
    const top = [...rows].sort((a, b) => b.market - a.market)[0];
    expect(top.id).toBe("manufacturing");
    expect(rows.find((r) => r.id === "finance")!.now).toBe(1);
    expect(rows.find((r) => r.id === "manufacturing")!.group).toBe("Industry and construction");
    const html = renderToStaticMarkup(createElement(Industries, { s }));
    // sorted by market size by default, with sortable headers and filters
    expect(html.indexOf("Manufacturing")).toBeLessThan(html.indexOf("Retail and wholesale"));
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain("Rules coming");
    // the detail panel for the first row
    expect(html).toContain("NACE section C");
    expect(html).toContain("None yet.");
  });
});
