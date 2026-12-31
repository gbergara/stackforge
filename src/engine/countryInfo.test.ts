// [#78] The Countries page: data gathered from the game's own systems, local currency only in brackets after euros.
import { newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { countryFacts, countryRows, countrySeries, fxRate, money } from "./countryInfo";
import { COUNTRIES } from "./data/countries";
import { personalTax, idx } from "./pit";
import { regFee } from "./incorporation";
import { Countries, tint } from "../ui/screens/Countries";

describe("[#78] local currency", () => {
  it("euros first, the local amount in brackets", () => {
    expect(money("PL", 2024, 1000)).toMatch(/^€1,000 \(4,3\d\d\szł\)$/);
    expect(money("ES", 1998, 1000)).toBe("€1,000 (166,386\u00a0pta)"); // pesetas until the euro cash in 2002
    expect(money("ES", 2002, 1000)).toBe("€1,000");
    expect(money("HR", 2022, 1000)).toContain("kn");
    expect(money("HR", 2023, 1000)).toBe("€1,000"); // Croatia joined in 2023
    expect(money("ZZ", 2024, 1000)).toBe("€1,000");
  });
  it("pegs follow their anchor; rates between anchors move geometrically", () => {
    expect(fxRate("AE", 2024)!.rate).toBeCloseTo(3.6725 * fxRate("US", 2024)!.rate, 6);
    expect(fxRate("SN", 2010)!.rate).toBe(655.957);
    const a = fxRate("JP", 2010)!.rate,
      b = fxRate("JP", 2012)!.rate,
      mid = fxRate("JP", 2011)!.rate;
    expect(mid).toBeCloseTo(Math.sqrt(a * b), 6);
  });
});

describe("[#78] country facts come from the systems that use them", () => {
  const s = newGame(3, "bcn", undefined, 2024);
  it("one row per country, with the tax and pay the game uses", () => {
    const rows = countryRows(s);
    expect(rows.length).toBe(Object.keys(COUNTRIES).length);
    const de = rows.find((r) => r.cc === "DE")!;
    expect(de.net).toBe(Math.round(personalTax("DE", 2024, de.dev * 12).net / 12));
    expect(rows.find((r) => r.cc === "EE")!.kept).toBe(true);
  });
  it("a profile has taxes, companies, employment, permits and cities", () => {
    const f = countryFacts(s, "DE");
    expect(f.company.forms[1].local).toMatch(/GmbH/);
    expect(f.company.forms[1].fee).toBe(regFee("DE", "llc", 2024));
    expect(f.employment.probation).toBe(6);
    expect(f.permits.eu).toBe(true);
    expect(f.permits.routes.length).toBeGreaterThan(0);
    expect(f.prices.length).toBeGreaterThan(0);
    expect(f.dev.regular).toBe(Math.round(idx("DE", 2024) / 10) * 10);
  });
  it("history runs from 1996 to the year you're in", () => {
    const h = countrySeries("GB", 2024);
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
