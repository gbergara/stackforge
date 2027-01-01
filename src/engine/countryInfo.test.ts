// [#78] The Countries page: data gathered from the game's own systems, local currency only in brackets after euros.
import { newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { countryFacts, countryRows, countrySeries, countryText, money } from "./countryInfo";
import { COUNTRIES } from "./data/countries";
import { taxesOn } from "./life";
import { abroad } from "./employment";
import { Countries, tint } from "../ui/screens/Countries";

describe("[#78] local currency", () => {
  it("euros first, the local amount in brackets", () => {
    expect(money("PL", 4.31, 1000)).toMatch(/^€1,000 \(4,3\d\d\szł\)$/);
    expect(money("ES", 166.386, 1000)).toBe("€1,000 (166,386\u00a0pta)"); // pesetas until the euro cash in 2002
    expect(money("HR", 7.53, 1000)).toContain("kn");
    expect(money("HR", null, 1000)).toBe("€1,000"); // on the euro
    expect(money("ZZ", 2, 1000)).toBe("€1,000");
  });
});

describe("[#78] country facts come from the systems that use them", () => {
  const s = newGame(3, "bcn", undefined, 2024);
  it("one row per country, with the tax and pay the game uses", () => {
    const rows = countryRows(s);
    expect(rows.length).toBe(Object.keys(COUNTRIES).length);
    const de = rows.find((r) => r.cc === "DE")!;
    expect(de.net).toBe(Math.round(taxesOn(s, de.dev * 12, "DE").net / 12));
    expect(rows.find((r) => r.cc === "EE")!.kept).toBe(true);
  });
  it("a profile has taxes, companies, employment, permits and cities", () => {
    const f = countryFacts(s, "DE");
    expect(countryText(s, "DE").forms[1].formName).toMatch(/GmbH/);
    expect(f.forms[1]).toBe(abroad(s, "DE").forms[1]);
    expect(f.probation).toBe(6);
    expect(f.eu).toBe(true);
    expect(f.permits.length).toBeGreaterThan(0);
    expect(f.prices.length).toBeGreaterThan(0);
    expect(Math.abs(f.pay[1].gross - f.dev)).toBeLessThanOrEqual(25); // rounded to €50
  });
  it("history runs from 1996 to the year you're in", () => {
    const h = countrySeries(s, "GB");
    expect(h[0].y).toBe(1996);
    expect(h.at(-1)!.y).toBe(2024);
    expect(h.find((x) => x.y === 2023)!.cit).toBe(25); // UK main rate back to 25% in 2023
  });
});

describe("[#78] the Countries screen", () => {
  it("renders the profile, with local currency in brackets and a legend for the tints", () => {
    const s = newGame(3, "waw", undefined, 2024);
    const html = renderToStaticMarkup(createElement(Countries, { s }));
    expect(html).toContain("Poland");
    expect(html).toContain("zł)");
    expect(html).toContain("Taxes on pay");
    expect(html).toContain("better for you as an employer");
  });
  it("tints the best and worst third, nothing when all equal", () => {
    expect(tint(1, [1, 2, 3, 4, 5, 6])).toBe("t-good");
    expect(tint(6, [1, 2, 3, 4, 5, 6])).toBe("t-bad");
    expect(tint(6, [1, 2, 3, 4, 5, 6], false)).toBe("t-good");
    expect(tint(2, [2, 2, 2])).toBeUndefined();
  });
});
