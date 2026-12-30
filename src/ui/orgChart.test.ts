// [#310] Org chart: CEO apex, Support under COO/CTO, compact readable layout, singular copy and old saves.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { setLang } from "../i18n";
import { OrgChart } from "./screens/Orgs";
import { OrgMap } from "./screens/OrgMap";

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
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 310) {
  const s = newGame(seed, "mad", "OrgCo", 2012);
  s.savings += 2000;
  registerNow(s, "OrgCo", "llc");
  s.cash = 1_000_000;
  act(s, { t: "bank" });
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(s, { name: `P${s.people.length} ${role}`, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, role, 5000);
  Object.assign(p, { hired: s.day - 200, track: "mgr", level: 7, lead: 80, ...extra });
  s.people.push(p);
  return p;
}
function orgTeam(s: GameState, duty: string, name: string) {
  act(s, { t: "newDutyTeam", name, duties: [duty] } as never);
  const t = s.teams.find((x) => x.name === name)!;
  return t.id;
}
function org(s: GameState, duty: string, teamId: string) {
  act(s, { t: "newOrg", duty } as never);
  const o = s.orgs!.find((x) => x.duty === duty)!;
  act(s, { t: "orgTeam", org: o.id, team: teamId, on: true });
  return o;
}
afterEach(() => setLang("en"));

describe("[#310] org chart hierarchy and readability", () => {
  it("puts the CEO apex above C-levels, with no duplicate founder/CEO column, and wraps the branches", () => {
    const s = setup();
    hire(s, "backend"); // CTO
    hire(s, "marketer"); // CMO
    hire(s, "accountant"); // CFO
    const html = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(html).toContain("data-org-apex");
    expect(html.indexOf("data-org-apex")).toBeLessThan(html.indexOf("data-org-exec="));
    expect(html).not.toContain('data-org-exec="CEO"');
    expect(html).not.toContain("overflow-x:auto");
    expect(html).not.toContain("width:max-content");
    expect(html).not.toContain("1 people");
    expect(html).toContain('class="org-tree"');
    expect(html).toContain('class="org-tree-main"');
    expect(html).toContain("data-org-founder");
    expect(html).toContain("CEO &amp; Founder");
    expect(html).toContain('data-org-team="');
  });

  it("shows a hired CEO between the company and the C-levels", () => {
    const s = setup(311);
    const ceo = hire(s, "ceo", { level: 7, lead: 90 });
    hire(s, "backend");
    const html = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(html).toContain("data-org-company");
    expect(html).toContain("<b>CEO</b>");
    expect(html.indexOf("data-org-company")).toBeLessThan(html.indexOf("data-org-apex"));
    expect(html.indexOf("data-org-apex")).toBeLessThan(html.indexOf('data-org-exec="CTO"'));
    expect(html).toContain("Founder &amp; Chair");
    expect(html).toContain(ceo.name);
    expect(html).toContain("data-org-founder");
  });

  it("draws connected branches and exposes collapsible branch toggles", () => {
    const s = setup(314);
    const cto = hire(s, "backend");
    const team = orgTeam(s, "build", "Engineering");
    const o = org(s, "build", team);
    act(s, { t: "orgDirector", org: o.id, who: cto.id });
    const html = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(html).toContain('class="org-tree-children"');
    expect(html).toContain('role="list"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-label="Toggle Engineering"');
  });

  it("reports the Support organization under the COO when there is one, else under the CTO", () => {
    const s = setup(312);
    hire(s, "backend"); // CTO
    const sup = orgTeam(s, "support", "Support");
    org(s, "support", sup);
    const withCto = renderToStaticMarkup(createElement(OrgChart, { s }));
    const ctoSeg = withCto.slice(withCto.indexOf('data-org-exec="CTO"'));
    expect(ctoSeg).toContain('data-org-duty="support"');

    hire(s, "coo");
    const withCoo = renderToStaticMarkup(createElement(OrgChart, { s }));
    const cooSeg = withCoo.slice(withCoo.indexOf('data-org-exec="COO"'));
    expect(cooSeg).toContain('data-org-duty="support"');
    const ctoSeg2 = withCoo.slice(withCoo.indexOf('data-org-exec="CTO"'), withCoo.indexOf('data-org-exec="COO"'));
    expect(ctoSeg2).not.toContain('data-org-duty="support"');
  });

  it("makes the organization director avatar open their person card", () => {
    const s = setup(316);
    const cto = hire(s, "backend");
    const team = orgTeam(s, "build", "Engineering");
    const o = org(s, "build", team);
    act(s, { t: "orgDirector", org: o.id, who: cto.id });
    const html = renderToStaticMarkup(createElement(OrgChart, { s }));
    const meta = html.slice(html.indexOf("org-org-meta"));
    expect(meta).toContain(`title="${cto.name}: open card"`);
    expect(meta).toContain('<button type="button" class="av face click"');
  });

  it("renders the zoomable org map controls, search and accessible list fallback", () => {
    const s = setup(315);
    const map = renderToStaticMarkup(createElement(OrgMap, { s, onOpenTeam: () => {} }));
    expect(map).toContain("data-org-map");
    expect(map).toContain("Search org or team");
    expect(map).toContain("Fit chart");
    expect(map).toContain("Expand all teams");
    expect(map).toContain("Collapse all teams");
    const chart = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(chart).toContain(">Map<");
    expect(chart).toContain(">List<");
    expect(chart).toContain('class="org-tree"');
    expect(chart).toContain("CEO &amp; Founder");
  });

  it("works with old saves (no organizations) and is translated", () => {
    const s = setup(313);
    const html = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(html).toContain("1 person");
    expect(html).toContain("1 team you steer by hand");
    expect(() => renderToStaticMarkup(createElement(OrgChart, { s }))).not.toThrow();
    setLang("es");
    const es = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(es).toContain("Organigrama");
    expect(es).toContain("1 persona");
    expect(es).toContain("organizaciones");
  });
});
