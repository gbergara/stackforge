// [#110] A home's running costs, rent tax and lease follow the country it stands in.
import { newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { life } from "../engine/life";
import type { Property } from "../engine/property";
import { Homes } from "./screens/Life";

const flat = (city: string): Property =>
  ({
    id: "p1",
    type: "flat",
    area: "x",
    value: 33000,
    paid: 33000,
    since: 0,
    loan: null,
    tenant: { rent: 255, until: 9999, arrears: 0, since: 0 },
    vacantSince: 0,
    city,
    m2: 71,
  }) as never;

describe("[#110] property rules by country", () => {
  it("Spain keeps IBI and its numbers; Poland's property tax is tiny and its rent tax is 8.5% of gross", () => {
    const s = newGame(9, "noi", undefined, 2005);
    const month = (city: string) => {
      s.props = [flat(city)] as never;
      return life(s).props.p1;
    };
    expect(month("noi").costs).toBeGreaterThan(month("krk").costs);
    expect(month("krk").tax).toBe(Math.round(255 * 0.085));
  });
  it("the card names the costs the country's way", () => {
    const s = newGame(9, "noi", undefined, 2005);
    s.props = [flat("krk")] as never;
    const html = renderToStaticMarkup(createElement(Homes, { s } as never));
    expect(html).toContain("Housing association fees, property tax, upkeep");
    expect(html).not.toContain("Community, IBI, upkeep");
  });
});

describe("[#112] each country's rules, in the game and in Countries", () => {
  it("Countries shows the rules the game uses, and flags approximations", async () => {
    const { OwningThere } = await import("./screens/Countries");
    const s = newGame(9, "noi", undefined, 2015);
    expect(renderToStaticMarkup(createElement(OwningThere, { s, cc: "IT" }))).toContain("Cedolare secca");
    expect(renderToStaticMarkup(createElement(OwningThere, { s, cc: "JP" }))).toContain("Approximate");
  });
  it("a home in Lisbon pays Portugal's 28% on its rent", () => {
    const s = newGame(9, "noi", undefined, 2015);
    s.props = [flat("lis")] as never;
    const m = life(s).props.p1;
    expect(m.tax).toBe(Math.round(Math.max(0, m.rent - m.costs) * 0.28));
  });
});
