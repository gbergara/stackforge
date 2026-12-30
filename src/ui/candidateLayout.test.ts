// [#249] Hiring candidates share one aligned card layout: identity and decisions on top, controls below.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { fmt$, newGame } from "../engine";
import { askFor, genApp, jobCountry, postJob } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;
import { JobDetail, Team } from "./screens/Team";

it("[#249] renders each applicant in a consistent candidate card", () => {
  const s = newGame(7, "lis", "Testco");
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 300000;
  act(s, { t: "bank" });
  expect(postJob(s, { role: "backend", lvl: 2, sal: 3500, remote: "remote", lang: "", chan: "board", team: s.teams[0].id })).toBe("");
  const j = s.jobs[0];
  const a = genApp(s, j);
  a.screened = true;
  j.apps.push(a);
  sessionStorage.setItem("sf.deep.team", "hiring");
  const board = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
  sessionStorage.removeItem("sf.deep.team");
  // [#324] applicants live in the job detail modal; the board itself stays a compact table.
  expect(board).toContain('class="table jobs-table"');
  expect(board).not.toContain('class="candidate"');
  const html = renderToStaticMarkup(createElement(JobDetail, { s, j }));
  expect(html.match(/class="candidate"/g)).toHaveLength(1);
  expect(html).toContain('class="candidate-head"');
  expect(html).toContain('class="row candidate-actions"');
  expect(html).toContain('class="offerbox"');
  expect(html).toContain('class="offerbox-primary"');
  expect(html).toContain('class="offerbox-row offerbox-pay"');
  expect(html).toContain('class="btn sm primary offerbox-go"');
  expect(html).toContain("✓ screened");
  // the screened badge is separated from the country line, not glued to it
  expect(html).not.toMatch(/✓ screened<\/span>(?![^<]*·)[A-Z]/);
  expect(html).toContain("Interview");
  expect(html).toContain("Pass");
  expect(html).toContain("Make offer");
});

it("#285 the offer box default matches the displayed ask and the counter for the same mode and country", () => {
  const s = newGame(285, "lis", "Testco");
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 300000;
  act(s, { t: "bank" });
  expect(postJob(s, { role: "backend", lvl: 2, sal: 3500, remote: "remote", lang: "", chan: "board", team: s.teams[0].id })).toBe("");
  const j = s.jobs[0],
    a = genApp(s, j);
  a.iv = true;
  j.apps.push(a);
  const ask = askFor(s, a, j.remote, true, jobCountry(s, j));
  let html = renderToStaticMarkup(createElement(JobDetail, { s, j }));
  expect(html).toContain(`value="${ask}"`);
  expect(html).toContain(fmt$(ask));
  a.counter = ask + 100;
  html = renderToStaticMarkup(createElement(JobDetail, { s, j }));
  expect(html).toContain(`value="${a.counter}"`);
  expect(html).toContain(fmt$(a.counter));
});
