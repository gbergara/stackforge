// [#19] Employment → Contract clauses shows the template and the law where you're based.
import { act } from "../../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../../engine";
import { registerNow } from "../../engine/incorporation";
import { ClausesCard } from "./Employment";

it("shows the legal limits and the chosen non-compete", () => {
  const s = newGame(61, "bcn", undefined, 2005);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  act(s, { t: "setClauses", nc: 12, ip: true, conf: false });
  const html = renderToStaticMarkup(createElement(ClausesCard, { s }));
  expect(html).toContain("Contract clauses");
  expect(html).toContain("up to 24 months");
  expect(html).toContain("40% of their salary");
  expect(html).toMatch(/<option value="12" selected="">/);
});
