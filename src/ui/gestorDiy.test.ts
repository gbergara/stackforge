// Filing your own returns: the row says you're doing it, and shows your real chance of a mistake.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { diyErr } from "../engine/gestoria";
import { GestorPicker } from "./gestor";

describe("doing your own tax returns", () => {
  it("shows the chance of a mistake from your finance skill, and that it's yours", () => {
    const s = newGame(2, "bcn", undefined, 2010);
    s.savings += 5000;
    registerNow(s, "Testco", "sole");
    s.people[0].sk[3] = 60;
    expect(diyErr(s)).toBeCloseTo(0.1);
    const html = renderToStaticMarkup(createElement(GestorPicker, { s }));
    expect(html).toContain("10%");
    expect(html).toContain("✓ Yours");
  });
});
