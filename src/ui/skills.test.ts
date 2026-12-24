// [#141] One list of skills for every card: nine of them, named, in the order the weekly history stores them.
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { learnTick } from "../engine/people";
import { registerNow } from "../engine/incorporation";
import { skillsOf } from "./skills";

describe("[#141] skills on the cards", () => {
  it("lists all thirteen skills with their values, and the history keeps them all", () => {
    const s = newGame(5, undefined, undefined, 2005);
    s.savings += 3000;
    registerNow(s, "Testco", "llc");
    const p = s.people[0];
    p.db = 12;
    delete p.skills; // [#183] read from the older values until the next sync
    const sk = skillsOf(p);
    expect(sk.map((x) => x.k)).toEqual(["prog", "test", "design", "ops", "rel", "db", "sec", "sales", "mkt", "serv", "mgmt", "fin", "law"]);
    expect(sk.find((x) => x.k === "db")!.v).toBe(12);
    expect(skillsOf(p, { lead: false })).toHaveLength(12);
    s.day += 7 - (s.day % 7);
    p.hours = 8;
    learnTick(s);
    const h = p.hist[p.hist.length - 1];
    expect(h).toHaveLength(10);
    for (const x of sk) expect(x.hist).toBeGreaterThan(0), expect(x.hist).toBeLessThan(10);
    expect(h[sk.find((x) => x.k === "db")!.hist]).toBeCloseTo(p.db, 5);
  });
});
