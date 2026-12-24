// [Run 0.72.1] English text is plain text: an HTML entity like "&amp;" in a tr() key shows literally on screen.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const files = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [join(d, e.name)] : [],
  );

it("no HTML entities in the game's text", () => {
  const bad = files("src").filter((f) => /&(amp|lt|gt|quot|nbsp);/.test(readFileSync(f, "utf8")));
  expect(bad).toEqual([]);
  const es = Object.keys(JSON.parse(readFileSync("src/i18n/locales/es.json", "utf8")));
  expect(es.filter((k) => /&(amp|lt|gt|quot|nbsp);/.test(k))).toEqual([]);
});
