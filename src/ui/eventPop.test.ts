// [#177] A decision floats over the corner as a non-modal dialog (it doesn't trap focus), Later (or Escape) sends it to
// the inbox, and a long one scrolls inside its box.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { feed } from "../engine/core";
import { newGame } from "../engine/index";
import { EventPop } from "./App";

describe("[#177] the decision pop-up", () => {
  it("is a non-modal dialog with a Later that explains where it goes", () => {
    const s = newGame(4, "mad");
    feed(s, "decision", "Quarterly all-hands", "What do you tell them?", [{ label: "Good news", action: { t: "noop" } as never }]);
    const html = renderToStaticMarkup(createElement(EventPop, { s }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="false"');
    expect(html).toContain("waits in the inbox");
    expect(html).toContain("Good news");
  });
  it("caps its height and leaves room under the page", () => {
    const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.eventpop \{[^}]*max-height:[^}]*overflow-y: auto/);
    expect(css).toMatch(/body\.has-pop \.main \{[^}]*padding-bottom/);
  });
});
