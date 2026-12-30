// [#18] The Hiring tab lists hires and moves waiting for a work permit (engine → action → state → UI).
import { act } from "../../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../../engine";
import { registerNow } from "../../engine/incorporation";
import { genApp } from "../../engine/hiring";
import { Permits, RelocHolds } from "./Team";

it("shows a pending permit after an offer to someone from outside the EU", () => {
  const s = newGame(41, "bcn", undefined, 2005);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
  expect(renderToStaticMarkup(createElement(Permits, { s }))).toBe("");
  act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
  const j = s.jobs[s.jobs.length - 1],
    a = genApp(s, j);
  a.cc = "IN";
  a.name = "Ravi Kumar";
  j.apps.push(a);
  for (let i = 0; i < 20 && !s.permits?.length; i++) act(s, { t: "hire", job: j.id, app: a.id, salary: 9000 });
  const html = renderToStaticMarkup(createElement(Permits, { s }));
  expect(html).toContain("Waiting for work permits (1)");
  expect(html).toContain("Ravi Kumar");
  expect(html).toContain("Residence and work authorisation (LO 4/2000)");
});

it("shows a held relocation waiting for a desk with its choices", () => {
  const s = newGame(42, "bcn", undefined, 2005);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  const p = s.people[0],
    o = s.offices[0];
  s.relocHolds = [{ id: "rh1", pid: p.id, office: o.id, salary: 3000, since: s.day, until: s.day + 10, permit: true }];
  const html = renderToStaticMarkup(createElement(RelocHolds, { s }));
  expect(html).toContain("Relocations waiting for a desk (1)");
  expect(html).toContain("permit granted");
  expect(html).toContain("Wait 14 more days");
  expect(html).toContain("Cancel the relocation");
});
