import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { genApp } from "../engine/hiring";
import { execTaken } from "../engine/hiring";
import { seatHolder, seatOf } from "../engine/exec";
import { titleOf } from "../engine/people";
import { JobForm } from "./screens/Team";

globalThis.sessionStorage ??= { getItem: () => null, removeItem: () => {} } as unknown as Storage;

function setup() {
  const s = newGame(35, undefined, undefined, 2012);
  registerNow(s, "Testco", "llc");
  s.cash = 1_000_000;
  act(s, { t: "bank" });
  return s;
}

it("offers product, security, legal and COO positions in the job form", () => {
  const s = setup();
  const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
  for (const r of ["pm", "security", "lawyer"]) expect(html).toContain(`value="${r}"`);
  expect(html).toContain('value="pm:5">Senior Product Manager (senior manager)');
  expect(html).toContain('value="pm:6">Head of Product (director)');
  expect(html).toContain('value="pm:7">Chief Product Officer (executive)');
  expect(html).toContain('value="security:5">Senior Security Manager (senior manager)');
  expect(html).toContain('value="security:6">Security Director (director)');
  expect(html).toContain('value="security:7">CISO (executive)');
  expect(html).toContain('value="lawyer:4">Legal Manager (manager)');
  expect(html).toContain('value="lawyer:6">Head of Legal (director)');
  expect(html).toContain('value="lawyer:7">General Counsel (executive)');
  expect(html).toContain('value="pm:4">Product Manager (manager)');
  expect(html).toContain('value="security:4">Security Manager (manager)');
  expect(html).toContain('value="coo:7">COO (chief operating officer)');
});

for (const c of [
  { role: "pm", lvl: 7, title: "Chief Product Officer", seat: "product" },
  { role: "security", lvl: 7, title: "CISO", seat: "security" },
  { role: "lawyer", lvl: 7, title: "General Counsel", seat: "legal" },
  { role: "coo", lvl: 7, title: "COO", seat: "coo" },
] as const) {
  it(`hires a ${c.title} and fills the ${c.seat} seat`, () => {
    const s = setup();
    const msg = act(s, {
      t: "postJob",
      role: c.role,
      lvl: c.lvl,
      mgr: true,
      team: s.teams[0].id,
      remote: "remote",
      chan: "board",
      lang: "",
      sal: 20000,
    });
    expect(msg, msg).toContain("Job posted");
    expect(execTaken(s, c.role, true)).toBe("");
    const j = s.jobs[0];
    const a = genApp(s, j);
    j.apps.push(a);
    const hired = act(s, { t: "hire", job: j.id, app: a.id, salary: 60000 });
    const p = s.people.find((x) => x.role === c.role && !x.founder);
    expect(p, hired).toBeDefined();
    expect(p!.track).toBe("mgr");
    expect(p!.level).toBe(c.lvl);
    expect(titleOf(p!)).toBe(c.title);
    expect(seatOf(p!)).toBe(c.title);
    expect(seatHolder(s, c.seat).who?.id).toBe(p!.id);
  });
}
