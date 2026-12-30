import { act, tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { genApp } from "../engine/hiring";
import { roleTools, techRank } from "../engine/data/roleTools";
import { ROLE_OCC } from "../engine/data/skills";
import type { RoleId } from "../engine/types";
import { ToolOptions } from "./ToolOptions";
import { CV } from "./screens/Work";

it("matches O*NET tools by occupation and year in job ads and applications", () => {
  for (const role of Object.keys(ROLE_OCC) as RoleId[]) {
    const tools = Object.values(roleTools(role, 1996)).flat();
    expect(tools.length).toBeGreaterThan(0);
    expect(tools).not.toContain("Git");
  }
  expect(roleTools("backend", 2005).demand).toContain("Git");
  const options = renderToStaticMarkup(createElement("select", null, createElement(ToolOptions, { role: "accountant", yr: 1996 })));
  expect(options).toContain('label="In demand for this role"><option value="Excel"');
  expect(options).not.toContain("Git");
  const s = newGame(186);
  registerNow(s, "Testco", "llc");
  act(s, { t: "bank" });
  s.cash = 50000;
  const post = {
    t: "postJob",
    role: "accountant",
    lvl: 1,
    sal: 3000,
    remote: "remote",
    lang: "",
    chan: "board",
    team: s.teams[0].id,
  } as const;
  act(s, { ...post, lang: "Git" });
  expect(s.jobs).toHaveLength(0);
  act(s, post);
  const a = genApp(s, s.jobs[0]);
  expect(a.techs).toContain("Excel");
  expect(a.tp?.Excel).toBeGreaterThan(0);
});
it("trains a released tool and shows Dreyfus stages on the CV", () => {
  expect([0, 15, 35, 60, 80].map(techRank)).toEqual(["Novice", "Advanced beginner", "Competent", "Proficient", "Expert"]);
  const s = newGame(186),
    me = s.people[0];
  registerNow(s, "Testco", "llc");
  s.cash = 50000;
  const course = { t: "train", id: me.id, kind: "course", sk: 0 } as const;
  act(s, { ...course, tech: "Git" });
  expect(me.training).toBeUndefined();
  me.tp.Java = 60;
  act(s, { ...course, tech: "Java" });
  expect(me.training?.tech).toBe("Java");
  for (let i = 0; i < 15; i++) tick(s);
  expect(me.tp.Java).toBeGreaterThan(60);
  expect(renderToStaticMarkup(createElement(CV, { s }))).toContain("Java: Proficient");
});
