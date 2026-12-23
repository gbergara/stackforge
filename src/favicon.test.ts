// [#85] The tab has the game's icon, inline so the build stays a single file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
describe("[#85] favicon", () => {
  it("index.html carries an inline SVG icon", () => {
    const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
    const m = html.match(/<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,([^"]+)"/);
    expect(m).toBeTruthy();
    const svg = decodeURIComponent(m![1]);
    expect(svg).toContain("<svg");
    expect(svg).toContain("viewBox=");
  });
});
