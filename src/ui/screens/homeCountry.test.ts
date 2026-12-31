import { newGame } from "../../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { CITIES } from "../../engine/data/offices";
import { hireCosts } from "../../engine/jobMarket";
import { PATH } from "../../engine/data/wagePaths";
import { say } from "../../i18n/messages";
import { setLang } from "../../i18n/core";
import { Where } from "./JobMarket";

// [#63] "home" is wherever you start, not Spain.
afterEach(() => {
  setLang("en");
});
const cost = (city: string) => hireCosts(newGame(7, city), "backend", 1).map((x) => ({ ...x, how: say(x.how) }));

it.each([
  ["lis", "PT", "Portugal"],
  ["bcn", "ES", "Spain"],
] as const)("treats the home country as home when starting in %s", (city, home, name) => {
  const list = cost(city),
    mine = list.find((x) => x.cc === home)!,
    other = list.find((x) => x.cc === (home === "ES" ? "PT" : "ES"))!;
  expect(mine.how).toBe("employee");
  expect(mine.ss).toBeGreaterThan(0.2);
  expect(other).toMatchObject({ how: "remote contractor", ss: 0 });
  const html = renderToStaticMarkup(createElement(Where, { s: newGame(7, city) }));
  expect(html).toContain(`vs ${name}`);
  expect(html).toContain(`or ${name})`);
});

it("has a wage path for the country of every start city", () => {
  expect(CITIES.filter((x) => !PATH[x.cc])).toEqual([]);
});

it("translates the comparison in Spanish", () => {
  setLang("es");
  const html = renderToStaticMarkup(createElement(Where, { s: newGame(7, "lis") }));
  expect(html).toContain("frente a Portugal");
});
