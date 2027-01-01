import { act, genApp, newGame, registerNow, rehomeJobs } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { seatHolder, seatOf } from "../engine/exec";
import { hiring } from "../engine/jobMarket";
import { titleOf } from "../engine/people";
import { ROLES, topRole } from "../engine/data/people";
import { JOB } from "./screens/Leadership";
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

it("lists every C-level job there is, and opens on the one a seat asks for", () => {
  const s = setup();
  const show = () => renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
  for (const r of ROLES.filter((x) => topRole(x.id))) expect(show()).toContain(`value="${r.id}:7"`);
  for (const post of Object.values(JOB)) {
    vi.stubGlobal("sessionStorage", { getItem: () => post, removeItem: () => {} });
    expect(show()).toContain(`value="${post}" selected=""`);
  }
  vi.unstubAllGlobals();
});

it("asks for a team only when the job belongs to one", () => {
  const s = setup();
  const form = (post: string) => {
    vi.stubGlobal("sessionStorage", { getItem: () => post, removeItem: () => {} });
    const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
    vi.unstubAllGlobals();
    return html;
  };
  for (const post of Object.values(JOB)) expect(form(post)).not.toContain('for="jt"');
  for (const post of ["backend", "pm:4", "security:6"]) expect(form(post)).toContain('for="jt"');
});

it("a C-level post from an older game leaves its team, and a hired CEO fills it", () => {
  const s = setup();
  const post = { t: "postJob", lvl: 7, mgr: true, team: s.teams[0].id, remote: "remote", chan: "board", lang: "", sal: 20000 };
  act(s, { ...post, role: "pm" } as never);
  s.jobs[0].team = s.teams[0].id;
  rehomeJobs(s);
  expect(s.jobs[0].team).toBe("");
  s.delegate.hiring = true;
  expect(hiring(s).deciders[s.jobs[0].id]).toBeUndefined();
  act(s, { ...post, role: "ceo" } as never);
  const j = s.jobs[0],
    a = genApp(s, j);
  j.apps.push(a);
  act(s, { t: "hire", job: j.id, app: a.id, salary: 60000 });
  expect(hiring(s).deciders[s.jobs[0].id]).toBe(s.people.find((p) => p.role === "ceo")!.id);
});

for (const c of [
  { role: "pm", lvl: 7, title: "Chief Product Officer", seat: "product" },
  { role: "security", lvl: 7, title: "CISO", seat: "security" },
  { role: "lawyer", lvl: 7, title: "General Counsel", seat: "legal" },
  { role: "coo", lvl: 7, title: "COO", seat: "coo" },
  { role: "cso", lvl: 7, title: "CSO", seat: "cso" },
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
    const j = s.jobs[0];
    expect(j.team).toBe(""); // they lead from outside the teams, whatever the post asked for
    const a = genApp(s, j);
    j.apps.push(a);
    const hired = act(s, { t: "hire", job: j.id, app: a.id, salary: 60000 });
    const p = s.people.find((x) => x.role === c.role && !x.founder);
    expect(p, hired).toBeDefined();
    expect(p!.track).toBe("mgr");
    expect(p!.level).toBe(c.lvl);
    expect(titleOf(p!)).toBe(c.title);
    expect(s.teams.every((t) => !t.members.includes(p!.id))).toBe(true);
    expect(seatOf(p!, s)).toBe(c.title);
    expect(seatHolder(s, c.seat).who?.id).toBe(p!.id);
  });
}
