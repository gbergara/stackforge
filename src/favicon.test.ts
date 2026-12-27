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

// [#338] Production metadata stays accurate: no agent-host manifest, and the description says 1996 (START_YEAR).
describe("[#338] production metadata", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  it("does not ship the Claude artifacts manifest or claude:search metadata", () => {
    expect(html).not.toMatch(/claude-artifacts-manifest/);
    expect(html).not.toMatch(/name="claude:search"/);
  });
  it("describes the January 1996 start, not 1998", () => {
    const m = html.match(/<meta\s+name="description"\s+content="([^"]+)"/);
    expect(m).toBeTruthy();
    expect(m![1]).toContain("1996");
    expect(m![1]).not.toContain("1998");
  });
});
