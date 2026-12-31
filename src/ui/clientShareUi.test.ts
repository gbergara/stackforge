// [#220] A client team with fixed percentages shows one Client work slider, not one per client.
import { act, newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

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
import { TeamCard } from "./screens/Team";

describe("[#220] the team card of a client team on fixed percentages", () => {
  it("has one Client work row listing the jobs, and no per-client slider", () => {
    const s = newGame(1, "mad");
    act(s, { t: "register", name: "Testco", form: "sole" } as never);
    const t = s.teams[0];
    act(s, { t: "teamDuties", team: t.id, duties: ["clients"] } as never);
    act(s, { t: "teamMode", team: t.id, manual: true } as never);
    s.contracts.push({
      id: "c1",
      key: "shop",
      kind: "project",
      ctype: "shop",
      title: "Shop",
      client: "Grupo Almacenes Sol",
      tech: null,
      start: s.day,
      dl: 30,
      pay: 1000,
      dep: 0,
      paidDep: 0,
      net: 0,
      rep: 0,
      tasks: [],
    } as never);
    t.alloc = [
      { target: { kind: "bizdev" }, share: 0.1 },
      { target: { kind: "contract", id: "c1" }, share: 0.9 },
    ] as never;
    const html = renderToStaticMarkup(createElement(TeamCard, { s, t }));
    expect(html).toContain("Client work (every client job)");
    expect(html).toContain("Grupo Almacenes Sol");
    expect(html).not.toContain('aria-label="Share for Client: Grupo Almacenes Sol"');
    expect(html).toContain("90%");
  });
});
