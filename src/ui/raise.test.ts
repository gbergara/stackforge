// [#240] Raises apply through the engine, report the new salary, and ask for confirmation in the UI.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { makePerson } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
import { PersonCard } from "./person";
import { raiseTarget } from "../engine/payreview";

describe("[#240] salary raises", () => {
  it("changes salary and morale, logs the raise, returns a toast, and matches the UI's preview", () => {
    const s = newGame(240, "mad", "Testco", 2005);
    registerNow(s, "Testco", "llc");
    s.cash = 100_000;
    s.teams[0].duties = ["build"];
    const p = makePerson(s, { name: "Ana Test", cc: "ES", sk: [50, 20, 60, 30], techs: ["PHP", "MySQL"], trait: "Calm" }, "backend", 2000);
    p.hired = s.day;
    s.people.push(p);
    p.morale = 50;
    const html = renderToStaticMarkup(createElement(PersonCard, { s, p }));
    expect(html).toContain("Raise 5%");
    expect(html).toContain("Raise 10%");
    expect(html).toContain("Raise 15%");
    const msg = act(s, { t: "raise", id: p.id, pct: 10 });
    expect(p.salary).toBe(raiseTarget(2000, 10));
    expect(p.salary).toBe(2200);
    expect(p.morale).toBeGreaterThan(50);
    expect(msg).toContain("€2,200");
    expect(p.log?.some((x) => x.k === "pay" && x.sal === 2200)).toBe(true);
    expect(renderToStaticMarkup(createElement(PersonCard, { s, p }))).toContain("€2,200");
    p.salary = 350;
    act(s, { t: "raise", id: p.id, pct: 5 });
    expect(p.salary).toBe(368);
    expect(raiseTarget(1010, 5)).toBeGreaterThanOrEqual(raiseTarget(1010, 4.5));
  });

  it("ignores invalid raises and founders", () => {
    const s = newGame(241, "mad", "Testco", 2005);
    registerNow(s, "Testco", "llc");
    const me = s.people[0];
    expect(act(s, { t: "raise", id: me.id, pct: 10 })).toBe("");
    expect(me.salary).toBe(0);
  });
});
