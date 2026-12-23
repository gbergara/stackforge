import { createElement as h, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { setLang } from "../i18n/core";
import { SortableTable, sortedRows } from "./SortableTable";

afterEach(() => {
  setLang("en");
});
const row = (id: string, label: string, raw?: number) => h("tr", { key: id, id }, h("td", { "data-sort": raw }, label));
const ids = (rows: ReturnType<typeof row>[], desc = false) =>
  sortedRows(rows, { column: 0, direction: desc ? "descending" : "ascending" }).map((r) => r.props.id);

it("uses raw days across year boundaries, preserves ties and keeps totals pinned", () => {
  const rows = [
    row("jan", "1 Jan", 366),
    row("dec", "31 Dec", 365),
    row("same", "31 Dec", 365),
    h("tr", { key: "total", id: "total", "data-fixed": true }, h("td", null, "Total")),
  ];
  expect(ids(rows)).toEqual(["dec", "same", "jan", "total"]);
  expect(ids(rows, true)).toEqual(["jan", "dec", "same", "total"]);
});

it("orders signed, abbreviated and localized values numerically with blanks last", () => {
  expect(ids([row("a", "€12k"), row("b", "€2,000"), row("c", "−€9"), row("d", "—")])).toEqual(["c", "b", "a", "d"]);
  setLang("es");
  expect(ids([row("a", "12.300 €"), row("b", "2.000 €"), row("c", "1,5M €")], true)).toEqual(["c", "a", "b"]);
});

it("renders keyboard buttons and the active direction without wrapping selection controls", () => {
  const html = renderToStaticMarkup(
    h(
      SortableTable,
      { order: { column: 0, direction: "ascending" }, onOrder: () => {} },
      h("thead", null, h("tr", null, h("th", null, "Name"), h("th", null, h("input", { type: "checkbox" })))),
      h("tbody", null, h(Fragment, null, row("z", "Zulu"), row("a", "Alpha"))),
    ),
  );
  expect(html).toContain('aria-sort="ascending"');
  expect(html.match(/<button/g)).toHaveLength(1);
  expect(html).toContain("↑");
  expect(html.indexOf("Alpha")).toBeLessThan(html.indexOf("Zulu"));
});
