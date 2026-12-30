// [#12] Team names the game creates show in the player's language; names the player typed don't change.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { setLang } from "../i18n/core";
import { renderMessage } from "../i18n/messages";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { teamLabel, teamMsg } from "../engine/teamNames";
import { PeopleList, TeamCalendar } from "./screens/TeamViews";

afterEach(() => setLang("en"));
describe("[#12] team names", () => {
  it("translates the defaults and the director's patterns, keeps the English in the save", () => {
    setLang("es");
    expect(teamLabel({ name: "Just me" })).toBe("Solo yo");
    expect(teamLabel({ name: "Founding team" })).toBe("Equipo fundador");
    expect(teamLabel({ name: "Support 2" })).toBe("Soporte 2");
    expect(teamLabel({ name: "AtlasBase squad" })).toBe("Equipo AtlasBase");
    expect(teamLabel({ name: "AtlasBase squad 3" })).toBe("Equipo AtlasBase 3");
    expect(teamLabel({ name: "Sproutly & Harbor support" })).toBe("Soporte Sproutly & Harbor");
    expect(teamLabel({ name: "Founding team", userNamed: true })).toBe("Founding team");
    expect(teamLabel({ name: "Los Tigres" })).toBe("Los Tigres");
    expect(renderMessage(teamMsg({ name: "AtlasBase squad" }) as never, true)).toBe("AtlasBase squad");
    setLang("en");
    expect(teamLabel({ name: "AtlasBase squad 3" })).toBe("AtlasBase squad 3");
  });
  it("the founding team shows in Spanish on Team → People, while the state keeps its English name", () => {
    const s = newGame(5);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    expect(s.teams[0].name).toBe("Founding team");
    setLang("es");
    const html = renderToStaticMarkup(createElement(PeopleList, { s } as never));
    expect(html).toContain("Equipo fundador");
    expect(s.teams[0].name).toBe("Founding team");
    act(s, { t: "renameTeam", id: s.teams[0].id, name: "Núcleo" });
    expect(teamLabel(s.teams[0])).toBe("Núcleo");
  });

  it("[#328] a 300+ person list renders one page without per-row selects, in English and Spanish", () => {
    const s = newGame(5);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    for (let i = 0; i < 60; i++) {
      const p = makePerson(s, { name: `Person ${i}`, cc: "ES", sk: [50, 50, 50, 50], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
      Object.assign(p, { hired: s.day - 100, workDays: 100, rec: { "Feature work": 10 }, tp: { PHP: 50 }, morale: 70, fatigue: 30 });
      s.people.push(p);
      s.teams[0].members.push(p.id);
    }
    const html = renderToStaticMarkup(createElement(PeopleList, { s }));
    expect(html).toContain("1–50 of 61");
    expect(html).toContain("Page 1 of 2");
    expect(html).not.toContain("<select");
    expect(html).toContain("Team of Person 0: Founding team. Change team");
    const cal = renderToStaticMarkup(createElement(TeamCalendar, { s }));
    expect(cal).toContain("1–50 of 61");
    expect(cal).toContain("Page 1 of 2");
    setLang("es");
    const es = renderToStaticMarkup(createElement(PeopleList, { s }));
    expect(es).toContain("1–50 de 61");
    expect(es).toContain("Página 1 de 2");
    expect(es).toContain("Equipo de Person 0: Equipo fundador. Cambiar de equipo");
  });
});
