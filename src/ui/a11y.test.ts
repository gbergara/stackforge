import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { setLang } from "../i18n/core";
import { Av, Chart, inkOn } from "./kit";

// [#13] pieces the axe sweep (e2e/a11y.html) relies on
afterEach(() => {
  setLang("en");
});

it("picks the text colour with the higher WCAG contrast on a logo colour", () => {
  expect(inkOn("#ffffff")).toBe("#000");
  expect(inkOn("#a6d7d4")).toBe("#000"); // pale teal: white was 1.57:1
  expect(inkOn("#7c8db5")).toBe("#000"); // mid blue: white was 3.31:1
  expect(inkOn("#255a61")).toBe("#fff");
  expect(inkOn("#000000")).toBe("#fff");
});

it("renders a plain avatar as a picture, never a nested button", () => {
  const p = { id: "p1", name: "Ana Ruiz", founder: false, morale: 70 };
  expect(renderToStaticMarkup(createElement(Av, { p }))).toContain("<button");
  const plain = renderToStaticMarkup(createElement(Av, { p, plain: true }));
  expect(plain).not.toContain("<button");
  expect(plain).toContain('aria-hidden="true"');
});

it("names a chart after its series and latest values, in each language", () => {
  const el = () => createElement(Chart, { series: [{ v: [1, 2, 3], c: "red", name: "Cash" }], fmt: (v: number) => `€${v}` });
  expect(renderToStaticMarkup(el())).toContain('aria-label="Chart: Cash, latest €3"');
  setLang("es");
  expect(renderToStaticMarkup(el())).toContain('aria-label="Gráfico: Cash, último valor 3\u00a0€"');
  expect(renderToStaticMarkup(createElement(Chart, { label: "Own", series: [] }))).toContain('aria-label="Own"');
});
