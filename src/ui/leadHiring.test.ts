import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { genApp } from "../engine/hiring";
import { titleOf } from "../engine/people";
import { JobForm } from "./screens/Team";

globalThis.sessionStorage ??= { getItem: () => null, removeItem: () => {} } as unknown as Storage;

it("[#232] offers a full-stack lead in the job form and hires them on the management track", () => {
  const s = newGame(232, "mad");
  registerNow(s, "Testco", "llc");
  s.cash = 100000;
  act(s, { t: "bank" });
  const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
  expect(html).toContain('value="fullstack:3">Team Lead · Full-stack dev');
  expect(html).not.toContain('value="sre:3"');
  expect(html).not.toContain('value="ceo:3"');
  expect(html.match(/Engineering Manager \(manager\)/g)).toHaveLength(1);
  act(s, { t: "postJob", role: "fullstack", lvl: 3, mgr: true, team: s.teams[0].id, remote: "remote", chan: "board", lang: "", sal: 5000 });
  const j = s.jobs[0];
  expect(j).toMatchObject({ role: "fullstack", mgr: true, lvl: 3 });
  const a = genApp(s, j);
  j.apps.push(a);
  const msg = act(s, { t: "hire", job: j.id, app: a.id, salary: 20000 });
  const lead = s.people.find((p) => p.role === "fullstack");
  expect(lead, msg).toMatchObject({ track: "mgr", level: 3 });
  expect(titleOf(lead!)).toBe("Team Lead · Full-stack dev");
});
