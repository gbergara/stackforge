// [#183] One stored skill set: engine (toSkills, familyOf, syncSkills) → state (Person.skills, on load and each day)
// → UI (the CV and the person card's skill list).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, tick } from "../engine/index";
import { familyOf, ROLE_OCC, SKILL_IDS, syncSkills, toSkills } from "../engine/data/skills";
import { ROLES } from "../engine/data/people";
import { CV } from "./screens/Work";
import { skillsOf as listOf } from "./skills";

const P = (role: string, sk: number[], x = {}) => ({ role, sk, care: 31, lead: 22, rel: 17, sec: 9, db: 4, ...x }) as never;

describe("[#183] thirteen stored skills", () => {
  it("every role has an O*NET occupation, and converting loses nothing: each family's summary is its old value", () => {
    for (const r of ROLES) {
      expect(ROLE_OCC[r.id], r.id).toBeTruthy();
      const p = P(r.id, [63, 41, 27, 55]),
        sx = toSkills(p);
      for (let f = 0; f < 4; f++) expect(familyOf(sx, r.id, f), `${r.id} family ${f}`).toBeCloseTo([63, 41, 27, 55][f], 9);
      // the five older skills are five of the thirteen
      expect([sx.serv, sx.mgmt, sx.rel, sx.sec, sx.db]).toEqual([31, 22, 17, 9, 4]);
      for (const k of SKILL_IDS) expect(sx[k]).toBeGreaterThanOrEqual(0), expect(sx[k]).toBeLessThanOrEqual(100);
    }
  });
  it("a role's most important skill in a family equals the family; the others follow O*NET's proportions", () => {
    const dev = toSkills(P("backend", [80, 40, 30, 20]));
    expect(dev.prog).toBe(80);
    expect(dev.test).toBeCloseTo(80 * (2.75 / 4.0), 9);
  });
  it("whatever moves an older value moves the skills with it, the next day", () => {
    const p = { ...(P("qa", [50, 20, 40, 10]) as object) } as Parameters<typeof syncSkills>[0];
    syncSkills(p);
    const t0 = p.skills!.test!;
    p.sk[0] = 60; // practice raised Code
    p.care = 50; // and support
    syncSkills(p);
    expect(familyOf(p.skills as never, "qa", 0)).toBeCloseTo(60, 9);
    expect(p.skills!.test!).toBeCloseTo(t0 * 1.2, 9);
    expect(p.skills!.serv).toBe(50);
  });
  it("an old save gets the skills on load; a day keeps them in step; they survive a save", () => {
    const s = newGame(4, "mad");
    for (const p of s.people) delete p.skills;
    const back = deserialize(serialize(s));
    for (const p of back.people) {
      expect(p.skills, p.name).toBeTruthy();
      for (let f = 0; f < 4; f++) expect(familyOf(p.skills as never, p.role, f)).toBeCloseTo(p.sk[f], 9);
    }
    const me = back.people.find((p) => p.founder)!;
    me.sk[1] += 5;
    const want = me.sk[1];
    tick(back); // the day starts by bringing the skills in step (whatever the day itself changes follows tomorrow)
    expect(familyOf(me.skills as never, me.role, 1)).toBeGreaterThanOrEqual(want - 1e-6);
    syncSkills(me);
    expect(familyOf(me.skills as never, me.role, 1)).toBeCloseTo(me.sk[1], 9);
  });
  it("the CV and the person card show the thirteen, from the same values", () => {
    const s = newGame(4, "mad"),
      me = s.people.find((p) => p.founder)!;
    syncSkills(me);
    const html = renderToStaticMarkup(createElement(CV, { s }));
    for (const l of ["Programming", "Testing", "Reliability", "Customer service", "People management", "Legal"]) expect(html).toContain(l);
    const rows = listOf(me);
    expect(rows.length).toBe(13);
    expect(rows.find((x) => x.k === "serv")!.v).toBe(me.care ?? 0);
  });
});
