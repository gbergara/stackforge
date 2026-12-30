// [#219] Two client teams, and a salesperson: the Sales autopilot finds the team and offers no hire.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { Work } from "./screens/Work";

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
import { setTeamFocus } from "../engine/work";
import { clientTeams } from "../engine/contracts";
import { upgrade } from "../engine/state";

describe("[#219] client teams and the Sales autopilot", () => {
  const game = () => {
    const s = newGame(1, "mad");
    act(s, { t: "register", name: "Testco", form: "sole" } as never);
    s.teams.push({ ...s.teams[0], id: "t2", name: "Second", members: [s.people[0].id], alloc: [] });
    return s;
  };
  it("making a second client team leaves the first one a client team", () => {
    const s = game();
    setTeamFocus(s, s.teams[0].id, true);
    setTeamFocus(s, "t2", true);
    expect(s.teams[0].focus).toBe("clients");
    expect(clientTeams(s).length).toBeGreaterThanOrEqual(1);
  });
  it("an older save with the Client work duty but no focus is repaired on load", () => {
    const s = game();
    s.teams[0].duties = ["clients"];
    s.teams[0].focus = undefined;
    upgrade(s as never);
    expect(s.teams[0].focus).toBe("clients");
  });
  it("with a salesperson, the panel never offers to hire one, and finds the client team", () => {
    const s = game();
    s.teams[0].duties = ["clients"];
    s.teams[0].focus = undefined;
    const me = s.people[0];
    s.people.push({ ...me, id: "sp1", founder: false, role: "sales", name: "Ali Rahimi" } as never);
    s.teams[0].members.push("sp1");
    upgrade(s as never);
    const html = renderToStaticMarkup(createElement(Work, { s, go: () => {} } as never));
    expect(html).not.toContain("Hire a salesperson");
    expect(html).not.toContain("No team is responsible for client work");
  });
});
