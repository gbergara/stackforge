// [#408] A team's lead is highlighted consistently from Dzygar's rules, and several managers on one team are warned
// (team card, feed, job form and moves), while overlap stays allowed.
import { act, genApp, makePerson, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { GameState, Person, RoleId, Sk } from "../engine";
import { displayFeed } from "../engine/feedText";
import { otherManagers, teamState } from "../engine/teamPage";
import { setLang } from "../i18n";
import { ManagerWarning } from "./ManagerWarning";
import { JobForm, Team as TeamScreen, TeamCard } from "./screens/Team";
import { OrgChart } from "./screens/Orgs";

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

const SK: Sk = [70, 60, 60, 60];
function setup(seed: number) {
  const s = newGame(seed, "mad", "LeadCo", 2012);
  s.savings += 2000;
  registerNow(s, "LeadCo", "llc");
  s.cash = 1_000_000;
  act(s, { t: "bank" });
  return s;
}
function addPerson(s: GameState, name: string, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(s, { name, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm", lead: 80 }, role, 6000);
  Object.assign(p, { hired: s.day - 100, eng: "employee", morale: 80, ...extra });
  s.people.push(p);
  return p;
}
const warnings = (s: GameState) => s.feed.filter((f) => /has more than one manager$/.test(f.title));

afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("[#408] team managers come from Dzygar", () => {
  it("orders managers by level then leadership, keeps the lead first, and warns when a manager moves in", () => {
    const s = setup(408);
    const team = s.teams[0];
    const junior = addPerson(s, "Ana Lead", "backend", { track: "mgr", level: 3, lead: 95 });
    const senior = addPerson(s, "Beto Manager", "backend", { track: "mgr", level: 4, lead: 60 });
    act(s, { t: "moveMember", person: junior.id, team: team.id });
    expect(warnings(s)).toHaveLength(0);
    act(s, { t: "moveMember", person: senior.id, team: team.id });
    const st = teamState(s, team.id);
    expect(st.managers.map((m) => m.id)).toEqual([senior.id, junior.id]);
    expect(st.managers.map((m) => m.share)).toEqual([0.7, 0.3]);
    expect(st.lead).toBe(senior.id);
    expect(otherManagers(s, team.id, senior.id).map((m) => m.id)).toEqual([junior.id]);
    const warn = warnings(s)[0];
    expect(warn).toBeTruthy();
    expect(warn.mail).toBeFalsy();
    expect(displayFeed(warn).text).toContain(`${senior.name} leads the team`);
    expect(displayFeed(warn).text).toContain(`${junior.name} (30% leading)`);
  });

  it("ties on level and leadership by team order, and a higher leadership at the same level leads", () => {
    const s = setup(409);
    const team = s.teams[0];
    const first = addPerson(s, "Carla First", "backend", { track: "mgr", level: 4, lead: 70 });
    const second = addPerson(s, "Dario Second", "backend", { track: "mgr", level: 4, lead: 85 });
    act(s, { t: "moveMember", person: first.id, team: team.id });
    act(s, { t: "moveMember", person: second.id, team: team.id });
    expect(teamState(s, team.id).managers.map((m) => m.id)).toEqual([second.id, first.id]);
    expect(teamState(s, team.id).lead).toBe(second.id);
  });
});

describe("[#408] lead highlight and extra-manager warning in the screens", () => {
  it("marks the lead in Team → Teams, the team card and the org chart, and warns on the card with each extra share", () => {
    const s = setup(410);
    const team = s.teams[0];
    const lead = addPerson(s, "Ana Lead", "backend", { track: "mgr", level: 3, lead: 95 });
    const extra = addPerson(s, "Beto Manager", "backend", { track: "mgr", level: 4, lead: 60 });
    act(s, { t: "moveMember", person: lead.id, team: team.id });
    act(s, { t: "moveMember", person: extra.id, team: team.id });

    const card = renderToStaticMarkup(createElement(TeamCard, { s, t: team }));
    expect(card).toContain('class="lead-tag">Lead<');
    expect(card).toContain('class="av face lead click"');
    expect(card).toContain("data-extra-managers");
    expect(card).toContain("Beto Manager is the active lead. Only the lead runs the team.");
    expect(card).toContain("Ana Lead is an extra manager: 30% of their time is spent leading.");

    mem.set("sf.deep.team", "teams");
    const tab = renderToStaticMarkup(createElement(TeamScreen, { s, go: () => {} } as never));
    expect(tab).toContain('class="lead-tag">Lead<');
    expect(tab).toContain("More than one manager");
    mem.delete("sf.deep.team");

    const chart = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(chart).toContain("Lead: Beto Manager");
    expect(chart).toContain("av face lead");

    setLang("es");
    const es = renderToStaticMarkup(createElement(TeamCard, { s, t: team }));
    expect(es).toContain("Líder");
    expect(es).toContain("Más de un mánager en este equipo");
    expect(es).toContain("Beto Manager es el responsable activo.");
    expect(es).toContain("Ana Lead es un mánager extra: dedica el 30% de su tiempo a liderar.");
    const warn = warnings(s)[0];
    expect(displayFeed(warn).title).toContain("tiene más de un mánager");
    expect(displayFeed(warn).text).toContain("Ana Lead (30% liderando)");
  });
});

describe("[#408] hiring, promoting and confirming a second manager", () => {
  it("warns when a promotion to Team Lead adds a second manager in the same team", () => {
    const s = setup(411);
    const team = s.teams[0];
    const boss = addPerson(s, "Elsa Manager", "backend", { track: "mgr", level: 4, lead: 80 });
    const ic = addPerson(s, "Fran Dev", "backend", { track: "ic", level: 2, lead: 85 });
    act(s, { t: "moveMember", person: boss.id, team: team.id });
    act(s, { t: "moveMember", person: ic.id, team: team.id });
    expect(warnings(s)).toHaveLength(0);
    expect(act(s, { t: "toManagement", id: ic.id })).toBe("");
    const st = teamState(s, team.id);
    expect(st.managers.map((m) => m.id)).toEqual([boss.id, ic.id]);
    expect(st.managers[1].share).toBe(0.3);
    const warn = warnings(s)[0];
    expect(warn).toBeTruthy();
    expect(displayFeed(warn).text).toContain(`${boss.name} leads the team`);
    expect(displayFeed(warn).text).toContain(`${ic.name} (30% leading)`);
  });

  it("allows hiring a second manager, limits management posts to one hire, warns in the job form and sends one warning", () => {
    const s = setup(412);
    const team = s.teams[0];
    const boss = addPerson(s, "Gema Lead", "backend", { track: "mgr", level: 4, lead: 80 });
    act(s, { t: "moveMember", person: boss.id, team: team.id });
    mem.set("sf.jobpos", JSON.stringify({ role: "backend", lvl: 3, mgr: true, team: team.id }));
    const form = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
    expect(form).not.toContain('id="jn"');
    expect(form).toContain("data-manager-warning");
    expect(form).toContain("already has a manager: Gema Lead");
    expect(form).toContain("Post the job");

    const posted = act(s, {
      t: "postJob",
      role: "backend",
      lvl: 3,
      mgr: true,
      count: 3,
      sal: 6000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: team.id,
    } as never);
    expect(posted).toMatch(/Job posted/);
    expect(s.jobs[0].count ?? 1).toBe(1);
    const job = s.jobs[0];
    const applicant = genApp(s, job);
    job.apps.push(applicant);
    expect(act(s, { t: "hire", job: job.id, app: applicant.id, salary: 9000 })).toBe("");
    const hired = s.people.find((p) => p.name === applicant.name)!;
    expect(team.members).toContain(hired.id);
    expect(teamState(s, team.id).managers.map((m) => m.id)).toEqual([boss.id, hired.id]);
    const warns = warnings(s);
    expect(warns).toHaveLength(1);
    expect(displayFeed(warns[0]).text).toContain(`${boss.name} leads the team`);
    expect(displayFeed(warns[0]).text).toContain(`${hired.name} (30% leading)`);
  });

  it("renders the shared warning with confirm and cancel, and hides it when the person is already the manager", () => {
    const s = setup(413);
    const team = s.teams[0];
    const boss = addPerson(s, "Hugo Lead", "backend", { track: "mgr", level: 4, lead: 80 });
    act(s, { t: "moveMember", person: boss.id, team: team.id });
    const html = renderToStaticMarkup(createElement(ManagerWarning, { s, team: team.id, onConfirm: () => {}, onCancel: () => {} }));
    expect(html).toContain("Confirm anyway");
    expect(html).toContain("Cancel");
    const same = renderToStaticMarkup(createElement(ManagerWarning, { s, team: team.id, person: boss.id }));
    expect(same).toBe("");
  });
});
