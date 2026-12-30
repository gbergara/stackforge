// Deleting a team leaves its people employed with no team; the Teams tab announces them and links to assign them.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { makePerson } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
import { setLang } from "../i18n";
import { Team as TeamScreen, TeamCard } from "./screens/Team";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function setup() {
  const s = newGame(630, "mad", "DeleteCo", 2012);
  s.savings += 2000;
  registerNow(s, "DeleteCo", "llc");
  s.cash = 200_000;
  const p = makePerson(s, { name: "Ana Dev", cc: "ES", sk: [70, 50, 50, 40], techs: ["PHP", "MySQL"], trait: "Calm" }, "backend", 3000);
  Object.assign(p, { hired: s.day - 100, eng: "employee", morale: 70 });
  s.people.push(p);
  act(s, { t: "newTeam", name: "Delivery" });
  const t = s.teams[s.teams.length - 1];
  act(s, { t: "moveMember", person: p.id, team: t.id });
  return { s, p, t };
}
const teamsTab = (s: ReturnType<typeof setup>["s"]) => {
  mem.set("sf.deep.team", "teams");
  const html = renderToStaticMarkup(createElement(TeamScreen, { s, go: () => {} } as never));
  mem.delete("sf.deep.team");
  return html;
};

afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("deleting a team and assigning its teamless employees", () => {
  it("shows Delete team on a team with members, even before confirming", () => {
    const { s, t } = setup();
    const html = renderToStaticMarkup(createElement(TeamCard, { s, t }));
    expect(html).toContain("Delete team");
    expect(html).toContain("Ana Dev");
    expect(html).not.toContain("Confirm delete");
  });

  it("removes the team, keeps its employee and shows the no-team notice with an assign link", () => {
    const { s, p, t } = setup();
    expect(act(s, { t: "deleteTeam", id: t.id })).toBe("");
    expect(s.teams.some((x) => x.id === t.id)).toBe(false);
    expect(s.people.some((x) => x.id === p.id)).toBe(true);
    expect(s.teams.some((x) => x.members.includes(p.id))).toBe(false);
    const html = teamsTab(s);
    expect(html).toContain("1 employee is with no team");
    expect(html).toContain("See them and assign a team");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("data-unassigned-list");
  });

  it("translates the notice, link and delete confirmation in Spanish", () => {
    const { s, t } = setup();
    setLang("es");
    const card = renderToStaticMarkup(createElement(TeamCard, { s, t }));
    expect(card).toContain("Borrar equipo");
    act(s, { t: "deleteTeam", id: t.id });
    const html = teamsTab(s);
    expect(html).toContain("1 empleado está sin equipo");
    expect(html).toContain("Verlos y asignar un equipo");
  });
});
