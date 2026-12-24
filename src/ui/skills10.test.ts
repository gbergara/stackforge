// [#183] Ten skills rated from O*NET: engine (skillsOf) → state (a person's four skill families) → UI (the CV).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { ROLE_OCC, SKILL_IDS, skillsOf } from "../engine/data/skills";
import { ROLES } from "../engine/data/people";
import { CV } from "./screens/Work";

describe("[#183] ten skills from O*NET", () => {
  it("a role's most important skill in a family equals the family; the others follow O*NET's proportions", () => {
    const dev = skillsOf({ sk: [80, 40, 30, 20], role: "backend" } as never);
    expect(dev.prog).toBe(80); // programming leads the Code family for software developers
    expect(dev.test).toBeCloseTo(80 * (2.75 / 4.0), 5);
    const rep = skillsOf({ sk: [10, 10, 10, 60], role: "support" } as never);
    expect(rep.serv).toBe(60); // service orientation leads for customer service representatives
    expect(rep.serv).toBeGreaterThan(rep.sales);
    for (const v of Object.values(rep)) expect(v).toBeLessThanOrEqual(100);
  });
  it("every role has an O*NET occupation", () => {
    for (const r of ROLES) expect(ROLE_OCC[r.id], r.id).toBeTruthy();
  });
  it("the CV lists the ten skills", () => {
    const s = newGame(4, "mad");
    const html = renderToStaticMarkup(createElement(CV, { s }));
    for (const l of ["Programming", "Testing", "Customer service", "People management", "Financial management"]) expect(html).toContain(l);
    expect(SKILL_IDS.length).toBe(10);
  });
});
