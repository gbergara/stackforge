// [#132] The role map is generated from the engine's tables: what it shows is what the game does.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { roleMatrix } from "../engine/roleMatrix";
import { paceOn } from "../engine/work";
import { Roles } from "./screens/Roles";

describe("[#132] role map", () => {
  it("each delivery cell is the pace the work code uses", () => {
    const rows = roleMatrix(2010);
    for (const r of rows)
      for (const [k, c] of Object.entries(r.tasks)) {
        const real = paceOn({ role: r.id, founder: false } as never, k as never);
        if (c.how === "orphan" || c.how === "share" || c.how === "idle") expect(k === "Run" || c.how === "orphan").toBe(true);
        else expect(c.pace).toBe(real);
      }
    const dba = rows.find((r) => r.id === "dba")!;
    expect(dba.tasks.Backend).toEqual({ pace: 0.5, how: "side" });
    expect(dba.more.Database.how).toBe("own");
    expect(rows.some((r) => r.id === "sre")).toBe(true);
    expect(roleMatrix(1999).some((r) => r.id === "sre")).toBe(false);
  });

  it("the Roles screen shows the map with every role", () => {
    const s = newGame(3, undefined, undefined, 2010);
    const html = renderToStaticMarkup(createElement(Roles, { s }));
    expect(html).toContain("Role map: who does what, and how fast");
    expect(html).toContain("Database administrator (DBA)");
    expect(html).toContain("Site reliability engineer");
    expect(html).toContain("Security engineer");
  });
});

import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { desksUsed, officeCap, seatNew } from "../engine/offices";
describe("[#136] seating a new hire", () => {
  it("never seats them at a full desk: hybrid where half a desk is left, else remote", () => {
    const s = newGame(5, undefined, undefined, 2005);
    s.savings += 3000;
    registerNow(s, "Testco", "llc");
    s.cash = 100000;
    act(s, { t: "bank" });
    act(s, { t: "cowork" });
    const o = s.offices[0];
    o.desks = 2;
    const a = makePerson(s, { name: "Ana Uno", cc: "ES", sk: [50, 10, 10, 10], techs: [], trait: "Calm" }, "backend", 2000);
    seatNew(s, a);
    s.people.push(a);
    const b = makePerson(s, { name: "Bea Dos", cc: "ES", sk: [50, 10, 10, 10], techs: [], trait: "Calm" }, "backend", 2000);
    seatNew(s, b);
    s.people.push(b);
    expect(desksUsed(s, o)).toBeLessThanOrEqual(officeCap(s, o) + 1e-9);
    expect(b.mode).toBe("remote");
  });
});

import { createTeamFor } from "../engine/leadership";
describe("[#139] an old team-split proposal", () => {
  it("only puts people still at the company into the new team", () => {
    const s = newGame(5, undefined, undefined, 2005);
    s.savings += 3000;
    registerNow(s, "Testco", "llc");
    const a = makePerson(s, { name: "Ana Uno", cc: "ES", sk: [50, 10, 10, 10], techs: [], trait: "Calm" }, "backend", 2000);
    s.people.push(a);
    createTeamFor(s, "Split", [a.id, "gone-id"], s.teams[0].id);
    const t = s.teams.find((x) => x.name === "Split")!;
    expect(t.members).toEqual([a.id]);
    expect(createTeamFor(s, "Empty", ["gone-id"], s.teams[0].id)).toMatch(/no team created/);
    expect(s.teams.some((x) => x.name === "Empty")).toBe(false);
  });
});

describe("[#148] a team split from a proposal", () => {
  it("rescales the copied product work to 100%", () => {
    const s = newGame(5, undefined, undefined, 2005);
    s.savings += 3000;
    registerNow(s, "Testco", "llc");
    const a = makePerson(s, { name: "Ana Dos", cc: "ES", sk: [50, 10, 10, 10], techs: [], trait: "Calm" }, "backend", 2000);
    s.people.push(a);
    s.teams[0].alloc = [
      { target: { kind: "product", id: "p1" }, share: 0.6 },
      { target: { kind: "bizdev" }, share: 0.4 },
    ] as never;
    createTeamFor(s, "Split", [a.id], s.teams[0].id);
    const t = s.teams.find((x) => x.name === "Split")!;
    expect(t.alloc.reduce((x, y) => x + y.share, 0)).toBeCloseTo(1, 6);
  });
});
