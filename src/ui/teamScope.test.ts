import { act, orgsTick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../engine";

import { TeamCard } from "./screens/Team";
import { DutyPicker } from "./screens/TeamViews";

it("[#229] only independent teams can enable automatic product coverage", () => {
  const s = newGame(2600);
  act(s, { t: "register", name: "Testco", form: "sole" });
  const t = s.teams[0];
  const render = () => renderToStaticMarkup(createElement(DutyPicker, { s, t }));
  act(s, { t: "newOrg", duty: "support" });
  const org = s.orgs!.find((o) => o.duty === "support")!.id;
  const membership = (on: boolean) => act(s, { t: "orgTeam", org, team: t.id, on });
  const cover = () => act(s, { t: "teamDuties", team: t.id, duties: ["support"], scope: "all" });
  membership(true);
  const card = renderToStaticMarkup(createElement(TeamCard, { s, t }));
  expect(card).toContain(">Team → Organization</button>");
  expect(card).not.toContain("organization in Team → Teams");
  expect(render()).toContain("assigns products to this team");
  expect(render()).not.toContain("Covers every live product");
  cover();
  expect(t.scope).toBe("chosen");
  membership(false);
  expect(render()).toContain("Covers every live product");
  cover();
  s.day += 31;
  orgsTick(s);
  expect(t.scope).toBe("all");
  expect(render()).toContain('checked=""');
});
