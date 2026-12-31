// [#250] Security, SRE and Legal are real duties and organizations: a CISO can direct a Security team.
import { act, autoOrgs, newOrg } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame, upgrade } from "../engine";
import { createProduct } from "../engine/products";
import { makePerson } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
import { dutyOfRole, newTeamNeed, teamForRole } from "../engine/leadership";
import { ORG_PRESETS, directorsFor, dutyLoad, orgItems } from "../engine/orgs";
import { opsNeedEffort } from "../engine/reliability";
import { dutiesFromName } from "../engine/work";
import { OrgChart, Orgs } from "./screens/Orgs";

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

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function setup(seed: number) {
  const s = newGame(seed, "mad", "Testco", 2005);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.teams[0].duties = ["build"];
  const p = createProduct(s, { name: "Atlas", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
  p.stage = "live";
  p.launchDay = s.day - 100;
  p.tasks = null;
  p.users = 20_000;
  return { s, p };
}
function person(s: ReturnType<typeof setup>["s"], role: "security" | "sre" | "lawyer", extra: Record<string, unknown> = {}) {
  const p = makePerson(
    s,
    {
      name: `P${s.people.length} ${role}`,
      cc: "ES",
      sk: [50, 20, 60, 30],
      techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"],
      trait: "Calm",
    },
    role,
    4000,
  );
  p.hired = s.day - 200;
  Object.assign(p, extra);
  s.people.push(p);
  return p;
}

describe("[#250] Security team under a CISO", () => {
  it("maps security, SRE and legal roles to their duties", () => {
    expect(dutyOfRole("security")).toBe("security");
    expect(dutyOfRole("sre")).toBe("sre");
    expect(dutyOfRole("lawyer")).toBe("legal");
    expect(dutiesFromName("Security")).toContain("security");
    expect(dutiesFromName("SRE")).toContain("sre");
    expect(dutiesFromName("Legal")).toContain("legal");
  });

  it("uses the historical name inference when upgrading saves from before duties", () => {
    const { s } = setup(250);
    const [founding] = s.teams;
    s.teams = ["SRE Engineering", "Security", "Legal"].map((name, i) => ({
      ...founding,
      id: `old-${i}`,
      name,
      duties: undefined,
      members: i ? [] : founding.members,
      alloc: [],
    }));
    s.mig = { ...s.mig, duties1: false };
    expect(upgrade(s).teams.map((t) => t.duties)).toEqual([["ops"], undefined, undefined]);
  });

  it("proposes a Security team when nobody covers security, then routes hires to it", () => {
    const { s, p } = setup(251);
    expect(newTeamNeed(s, "security", p.id)?.duties).toEqual(["security"]);
    expect(newTeamNeed(s, "security", p.id)?.name).toBe("Security");
    expect(act(s, { t: "newDutyTeam", name: "Security", duties: ["security"], pid: p.id })).toBe("");
    const sec = s.teams.find((t) => t.duties?.includes("security"))!;
    expect(sec).toBeTruthy();
    expect(teamForRole(s, "security", p.id)).toBe(sec.id);
    expect(newTeamNeed(s, "security", p.id)).toBeNull();
  });

  it("creates a Security organization with a team and lets a CISO direct it", () => {
    const { s, p } = setup(252);
    expect(ORG_PRESETS.map(([d]) => d)).toEqual(expect.arrayContaining(["security", "sre", "legal"]));
    // no security org yet: the UI offers the new-organization button
    expect(renderToStaticMarkup(createElement(Orgs, { s }))).toContain(">Security<");
    act(s, { t: "newDutyTeam", name: "Security", duties: ["security"], pid: p.id });
    const sec = s.teams.find((t) => t.duties?.includes("security"))!;
    const eng = person(s, "security");
    sec.members.push(eng.id);
    const ciso = person(s, "security", { track: "mgr", level: 7, lead: 80 });
    sec.members.push(ciso.id);
    expect(act(s, { t: "newOrg", duty: "security" })).toBe("");
    const o = s.orgs!.find((x) => x.duty === "security")!;
    expect(o.name).toBe("Security");
    expect(act(s, { t: "orgTeam", org: o.id, team: sec.id, on: true })).toBe("");
    expect(directorsFor(s, o).map((x) => x.id)).toContain(ciso.id);
    expect(directorsFor(s, o).map((x) => x.id)).not.toContain(eng.id);
    expect(act(s, { t: "orgDirector", org: o.id, who: ciso.id })).toBe("");
    expect(o.director).toBe(ciso.id);
    expect(o.teams).toContain(sec.id);
    expect(sec.alloc.some((a) => a.target.kind === "product" && (a.target as { id: string }).id === p.id)).toBe(true);
    expect(dutyLoad(p, "security")).toBe(opsNeedEffort(p));
    expect(dutyLoad(p, "sre")).toBe(opsNeedEffort(p));
    // The browser check verifies the chart's parent/child hierarchy.
    const orgHtml = renderToStaticMarkup(createElement(Orgs, { s }));
    expect(orgHtml).toContain(ciso.name);
    expect(orgHtml).toContain("CISO");
    const chartHtml = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(chartHtml).toContain("<b>CISO</b>");
    expect(chartHtml).toContain(sec.name);
  });

  it("groups a Security team into a Security org, and keeps Legal as a back-office org", () => {
    const { s, p } = setup(253);
    act(s, { t: "newDutyTeam", name: "Security", duties: ["security"], pid: p.id });
    const sec = s.teams.find((t) => t.name === "Security")!;
    sec.members.push(person(s, "security").id);
    expect(autoOrgs(s)).toBe("");
    expect(s.orgs!.find((o) => o.duty === "security")?.teams).toContain(sec.id);
    expect(newOrg(s, "legal")).toBe("");
    const legal = s.orgs!.find((o) => o.duty === "legal")!;
    legal.scope = [p.id];
    expect(orgItems(s, legal)).toEqual([]);
    const html = renderToStaticMarkup(createElement(Orgs, { s: { ...s, orgs: [legal] } }));
    expect(html).not.toContain("What it covers");
    expect(html).not.toContain('type="checkbox"');
  });
});
