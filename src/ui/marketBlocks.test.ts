// [#105] The home market says why you can't buy or move somewhere before you click, and the buttons are disabled.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { makeHomeListing } from "../engine/homes";
import { Market } from "./screens/Life";

describe("[#105] buying abroad without the right permits", () => {
  it("a Spaniard in 1998 sees the residence rule on Kraków listings, with Buy and move in disabled", () => {
    const s = newGame(9, "noi", undefined, 1998);
    s.savings = 300000;
    act(s, { t: "lookHomes", city: "krk" } as never);
    s.homeMarket = Array.from({ length: 12 }, () => makeHomeListing(s, "krk"));
    for (const l of s.homeMarket) l.sale = true;
    const html = renderToStaticMarkup(createElement(Market, { s }));
    expect(html).toContain("You need a residence permit to live in Poland");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*title="You need a residence permit[^"]*"[^>]*>Buy and move in/);
    expect(html).toContain("Countries → Poland");
  });
  it("money reasons show on the listing, not only on hover", () => {
    const s = newGame(9, "noi", undefined, 1998);
    s.savings = 0;
    s.homeMarket = Array.from({ length: 6 }, () => makeHomeListing(s, "noi"));
    for (const l of s.homeMarket) l.sale = true;
    const html = renderToStaticMarkup(createElement(Market, { s }));
    expect(html).toMatch(/To live in: |As an investment: /);
  });
  it("at home nothing blocks", () => {
    const s = newGame(9, "noi", undefined, 1998);
    s.savings = 300000;
    s.homeMarket = Array.from({ length: 6 }, () => makeHomeListing(s, "noi"));
    const html = renderToStaticMarkup(createElement(Market, { s }));
    expect(html).not.toContain("residence permit");
  });
});

describe("[#109] the For sale / To rent counts follow the place picked", () => {
  it("counts every city with All cities", () => {
    const s = newGame(9, "noi", undefined, 1998);
    s.homeMarket = [makeHomeListing(s, "noi"), makeHomeListing(s, "noi"), makeHomeListing(s, "krk")];
    s.homeMarket[0].sale = true;
    s.homeMarket[1].sale = false;
    s.homeMarket[2].sale = true;
    const html = renderToStaticMarkup(createElement(Market, { s }));
    expect(html).toContain("For sale (2)");
    expect(html).toContain("To rent (1)");
  });
});
