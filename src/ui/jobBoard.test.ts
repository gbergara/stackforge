// [#324] Team → Hiring: collapsible open-positions table and job detail modal.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { genApp, postJob } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
import { setLang } from "../i18n";
import { JobDetail, Team } from "./screens/Team";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => void mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function setup(seed = 324) {
  const s = newGame(seed, "mad", "JobsCo", 2012);
  s.savings += 2000;
  registerNow(s, "JobsCo", "llc");
  s.cash = 300_000;
  act(s, { t: "bank" });
  expect(postJob(s, { role: "backend", lvl: 2, sal: 3500, remote: "remote", lang: "", chan: "board", team: s.teams[0].id })).toBe("");
  const j = s.jobs[0],
    a = genApp(s, j);
  a.screened = true;
  j.apps.push(a);
  return { s, j };
}
const viewHiring = (s: ReturnType<typeof setup>["s"]) => {
  mem.set("sf.deep.team", "hiring");
  const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
  mem.delete("sf.deep.team");
  return html;
};

afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("[#324] compact job board", () => {
  it("renders open positions as a compact table with a collapsible header and no inline applicants", () => {
    const { s } = setup();
    const html = viewHiring(s);
    for (const heading of ["Open positions (1)", "Role", "Team", "Level", "Location", "Salary", "Applicants", "Posted", "Plan", "Actions"])
      expect(html, heading).toContain(heading);
    expect(html).toContain("Backend dev");
    expect(html).toContain("3,500");
    expect(html).not.toContain('class="candidate"');
    expect(html).not.toContain('class="offerbox"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Post a job");
    expect(html).toContain("Close");
  });

  it("remembers a collapsed open-positions board and still shows the actions above it", () => {
    mem.set("sf.jobsOpen", "0");
    const { s } = setup(325);
    const html = viewHiring(s);
    expect(html).toContain("Open positions (1)");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('class="table jobs-table"');
    expect(html).not.toContain("Backend dev</button>");
    expect(html).toContain("Post a job");
  });

  it("shows the empty state and keeps the no-team group clear", () => {
    const { s, j } = setup(326);
    s.jobs = [];
    let html = viewHiring(s);
    expect(html).toContain("No open positions.");
    s.jobs.push({ ...j, team: "missing-team" });
    html = viewHiring(s);
    expect(html).toContain("No team");
    expect(html).toContain("Backend dev");
  });

  it("puts the full applicant actions and job details in the job detail modal content", () => {
    const { s, j } = setup(327);
    const html = renderToStaticMarkup(createElement(JobDetail, { s, j }));
    expect(html).toContain("Backend dev");
    expect(html).toContain("Close post");
    expect(html).toContain("Asks for:");
    expect(html).toContain("Applicants");
    expect(html).toContain('class="candidate"');
    expect(html).toContain("✓ screened");
    expect(html).toContain("Interview");
    expect(html).toContain("Pass");
    expect(html).toContain("Make offer");
    expect(html).toContain('class="offerbox"');
  });

  it("[#387] shows the interview fee in Spanish for people who wrote in", () => {
    setLang("es");
    const { s, j } = setup(387);
    const a = genApp(s, j);
    s.inbound.push({ ...a, role: "backend", intern: false, exp: s.day + 21, arr: s.day, note: "Saw your products and wants to join." });
    const html = viewHiring(s);
    expect(html).toContain("Entrevista · 50 €");
    expect(html).not.toContain("€50");
  });

  it("[#160] shows the internship length and the country's legal limit when hiring", () => {
    const { s, j } = setup(160);
    const a = genApp(s, j);
    s.inbound.push({
      ...a,
      role: "backend",
      intern: true,
      exp: s.day + 21,
      arr: s.day,
      note: "Final-year student looking for an internship.",
    });
    const html = viewHiring(s);
    expect(html).toContain("4 months");
    expect(html).toContain("max 6 months by law");
    expect(html).toContain("RD 592/2014");
    setLang("es");
    const es = viewHiring(s);
    expect(es).toContain("4 meses");
    expect(es).toContain("máx. 6 meses por ley");
  });

  it("translates the board and detail labels in Spanish", () => {
    setLang("es");
    const { s, j } = setup(328);
    const board = viewHiring(s);
    for (const text of ["Puestos abiertos (1)", "Puesto", "Equipo", "Nivel", "Ubicación", "Sueldo", "Candidatos", "Publicada", "Acciones"])
      expect(board, text).toContain(text);
    expect(board).toContain("Abrir");
    const detail = renderToStaticMarkup(createElement(JobDetail, { s, j }));
    expect(detail).toContain("Cerrar oferta");
    expect(detail).toContain("Candidatos");
  });
});
