// [#183] One stored skill set: engine (toSkills, familyOf, syncSkills) → state (Person.skills, on load and each day)
// → UI (the CV and the person card's skill list).
import { tick, stallMonth } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { deserialize, newGame, serialize } from "../engine/index";
import { DUTY_SK, familyOf, ROLE_OCC, SKILL_IDS, syncSkills, TASK_SK, toSkills, train } from "../engine/data/skills";
import { createProduct } from "../engine/products";
import { taskFit } from "../engine/work";
import { salesLead } from "../engine/contracts";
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
  it("reading skills again changes nothing, even with one of them at 100", () => {
    const p = { ...(P("qa", [70, 20, 40, 10]) as object) } as Parameters<typeof syncSkills>[0];
    syncSkills(p);
    Object.assign(p.skills!, { test: 100, prog: 30 });
    p.sk[0] = 95;
    syncSkills(p);
    expect(familyOf(p.skills as never, "qa", 0)).toBeCloseTo(95, 9);
    const once = { ...p.skills };
    for (let i = 0; i < 5; i++) syncSkills(p);
    expect(p.skills).toEqual(once);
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

describe("[#183] step 3: work uses and trains the named skills", () => {
  it("QA work trains testing most; the family still grows as fast as before (transfer to siblings)", () => {
    const s = newGame(4, "mad"),
      p = s.people[0];
    p.role = "qa" as never;
    p.sk = [40, 20, 30, 10];
    delete p.skills;
    syncSkills(p);
    const t0 = p.skills!.test!,
      p0 = p.skills!.prog!,
      code0 = p.sk[0];
    const g = train(p, TASK_SK.QA, 0.05);
    expect(p.skills!.test! - t0).toBeGreaterThan(p.skills!.prog! - p0);
    // old rule: Code += rate × 0.5 × (100 − Code)/100
    expect(g[0]).toBeCloseTo((0.05 * 0.5 * (100 - code0)) / 100, 9);
    expect(familyOf(p.skills as never, "qa", 0)).toBeCloseTo(p.sk[0], 9);
  });
  it("task speed reads the stored skills; a duty reads its own skill; the lead salesperson is the best at sales", () => {
    const s = newGame(4, "mad"),
      p = s.people[0];
    syncSkills(p);
    const before = taskFit(p, "Design", null);
    p.skills!.design = Math.min(100, p.skills!.design! + 30);
    p.sk[1] = familyOf(p.skills as never, p.role, 1);
    expect(taskFit(p, "Design", null)).toBeGreaterThan(before);
    expect(DUTY_SK.legal.law).toBe(0.6);
    const a = { ...p, id: "a", role: "sales", sk: [10, 10, 10, 30], skills: undefined },
      b = { ...p, id: "b", role: "sales", sk: [10, 10, 10, 70], skills: undefined };
    s.people.push(a as never, b as never);
    expect(salesLead(s)?.id).toBe("b");
  });
});

describe("[#183] balance", () => {
  it("every task trains each family with the same weight as the four-family table it replaced", async () => {
    const { TASK_W } = await import("../engine/data/people");
    const { SKILL_DEF } = await import("../engine/data/skills");
    for (const [kind, w] of Object.entries(TASK_SK)) {
      const fam = [0, 0, 0, 0];
      for (const [k, x] of Object.entries(w)) fam[SKILL_DEF[k as keyof typeof SKILL_DEF].fam] += x as number;
      fam.forEach((x, f) => expect(x, `${kind} family ${f}`).toBeCloseTo(TASK_W[kind as never][f], 9));
    }
  });
});

describe("[#183] step 4: hiring, teams and mentoring use the named skills", () => {
  it("a job ad asks for three skills of the role's own work; a specialist's signature comes first", async () => {
    const { adSkills } = await import("../engine/data/skills");
    const { roleOf } = await import("../engine/data/people");
    expect(adSkills("backend", roleOf("backend").w)[0]).toBe("prog");
    expect(adSkills("sre", roleOf("sre").w)[0]).toBe("rel");
    expect(adSkills("support", roleOf("support").w)[0]).toBe("serv");
    expect(adSkills("designer", roleOf("designer").w)[0]).toBe("design");
    for (const r of ROLES) expect(adSkills(r.id, r.w).length, r.id).toBeGreaterThan(0);
  });
  it("an interviewed applicant shows the ad's skills, from the skills they'd bring", async () => {
    const { applicantSkills } = await import("../engine/people");
    const sx = applicantSkills("qa", [60, 10, 40, 10]);
    expect(familyOf(sx, "qa", 0)).toBeCloseTo(60, 9);
    expect(sx.test).toBeGreaterThan(0);
  });
  it("a product whose team has nobody with the skill its work needs gets a warning naming the skill", async () => {
    const { MIN_SKILL } = await import("../engine/migration");
    const s = newGame(4, "mad"),
      me = s.people[0];
    const p = createProduct(s, {
      name: "Widget",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    });
    Object.assign(p, { created: s.day - 100, tasks: [{ id: "k", kind: "Design", tech: null, who: [], done: 0, total: 10 }] });
    s.teams[0].alloc = [{ target: { kind: "product", id: p.id }, share: 1 }] as never;
    if (!s.teams[0].members.includes(me.id)) s.teams[0].members.push(me.id);
    me.sk[1] = MIN_SKILL - 10;
    stallMonth(s);
    const msgs = JSON.stringify(s.feed.filter((f) => f.title.startsWith("Nobody on")));
    expect(msgs).toContain("Design");
    expect(msgs).toContain("Widget");
  });
});
