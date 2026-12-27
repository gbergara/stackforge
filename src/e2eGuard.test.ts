// [#337] Every e2e scenario page stays wired into `npm run e2e` (and so CI, Release and Stability): coverage cannot
// silently fall out of the gate again.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("[#337] e2e gate coverage", () => {
  it("runs every e2e/*.html scenario page from npm run e2e", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { scripts: { e2e: string } };
    const script = pkg.scripts.e2e;
    const pages = readdirSync(new URL("../e2e/", import.meta.url))
      .filter((f) => f.endsWith(".html"))
      .sort();
    const wired = (p: string) =>
      p === "sweep.html" ? /node e2e\/sweep\.mjs(?= |&|$)/.test(script) : script.includes(`e2e/sweep.mjs ${p}`);
    expect(pages.filter((p) => !wired(p))).toEqual([]);
  });
});
