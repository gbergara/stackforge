// [#257] Monthly People Ops warning: digest of elevated quit risk, sender, reasons, monthly cadence.
import { peopleOpsTick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "./index";
import { dateOf } from "./core";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { peopleOpsDigest, peopleOpsSender } from "./hr";

const SK: Sk = [20, 20, 20, 20];
function setup(seed = 257) {
  const s = newGame(seed, "mad", "CareCo", 2012);
  s.savings += 2000;
  registerNow(s, "CareCo", "llc");
  s.cash = 100_000;
  while (dateOf(s).getDate() !== 1) s.day++; // first of a month
  return s;
}
function risk(s: GameState, role: RoleId = "backend", extra: Partial<Person> = {}) {
  const p = makePerson(s, { name: `Risk ${s.people.length}`, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, role, 1500);
  Object.assign(p, { hired: s.day - 100, morale: 8, fatigue: 80, office: s.hq, mode: "onsite", ...extra });
  s.people.push(p);
  return p;
}
describe("[#257] monthly People Ops warning", () => {
  it("sends one digest a month naming staff with elevated quit risk, reasons and sender", () => {
    const s = setup();
    const p = risk(s);
    risk(s, "backend", { salary: 500 } as never);
    const d = peopleOpsDigest(s);
    expect(d.items.length).toBeGreaterThan(0);
    expect(d.items[0].p.name).toBe(p.name);
    expect(d.items[0].why.length).toBeGreaterThan(0);
    expect(["founder", "mgr"].includes(peopleOpsSender(s)?.track ?? "missing") || !!peopleOpsSender(s)).toBe(true);
    peopleOpsTick(s);
    const mails = s.feed.filter((f) => /Monthly People Ops warning/.test(f.title));
    expect(mails).toHaveLength(1);
    expect(mails[0].from).toContain("People Ops");
    expect(mails[0].text).toContain(p.name);
    expect(mails[0].text).toMatch(/risk/);
    peopleOpsTick(s);
    expect(s.feed.filter((f) => /Monthly People Ops warning/.test(f.title))).toHaveLength(1);
    s.day += 29; // next month
    peopleOpsTick(s);
    expect(s.feed.filter((f) => /Monthly People Ops warning/.test(f.title))).toHaveLength(2);
  });
  it("uses a senior manager when there is no HR and sends nothing when nobody is at risk", () => {
    const s = setup(258);
    const mgr = risk(s, "backend", { track: "mgr", level: 4, lead: 80 } as never);
    mgr.morale = 85;
    mgr.salary = 9000;
    const d = peopleOpsDigest(s);
    expect(d.items).toHaveLength(0);
    peopleOpsTick(s);
    expect(s.feed.some((f) => /Monthly People Ops warning/.test(f.title))).toBe(false);
    const at = risk(s);
    expect(peopleOpsSender(s)?.id).toBe(mgr.id);
    expect(peopleOpsDigest(s).items.some((x) => x.p.id === at.id)).toBe(true);
  });
});
