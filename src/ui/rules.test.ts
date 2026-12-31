import { packed } from "virtual:dzygar";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { type Action, deserialize, newGame, serialize, type GameState } from "../engine";
import { act, tick } from "../testPlay";
import { fixture } from "../../scripts/perfFixture";
import { syncSkills } from "../engine/data/skills";
import { roleOf } from "../engine/data/people";
import { funding } from "../engine/funding";
import { titleOf } from "../engine/people";
import { setLang } from "../i18n";
import { BIG, inColumns } from "./columns";
import { changedByHand, pass, play, rulesOn, startRules } from "./rules";

/** What a save keeps. Browsers and the kernel may disagree on the last digit of a logarithm, so numbers are rounded. */
const kept = (s: GameState) => {
  const g = JSON.parse(serialize(s)) as GameState;
  g.people.forEach(syncSkills);
  return JSON.parse(JSON.stringify(g, (_, v) => (typeof v === "number" ? +v.toPrecision(9) : v)));
};
/** plays as the screens do, and with the whole game loaded again for every step, comparing the answers */
function both(steps: (Action | number)[]) {
  const mine = newGame(7, "bcn", "Ana");
  const theirs = deserialize(serialize(mine));
  for (const step of steps) {
    if (typeof step === "number") {
      pass(mine, step);
      for (let i = 0; i < step; i++) tick(theirs);
    } else expect(play(mine, step)).toBe(act(theirs, step));
  }
  return [mine, theirs];
}
const start: (Action | number)[] = [
  { t: "sched", days: "all", hours: 10 },
  3,
  { t: "prospect" },
  20,
  { t: "register", name: "Nimbus", form: "llc" },
  { t: "register", name: "Nimbus", form: "sole" },
  30,
  { t: "bank" },
  40,
];

// without Rust the kernel isn't built, and there is nothing to test
describe.skipIf(!packed)("the rules on Dzygar, as the screens use them", () => {
  beforeAll(() => startRules());
  afterEach(() => setLang("en"));

  it("are copied to the screens as the game changes", () => {
    expect(rulesOn()).toBe(true);
    const [mine, theirs] = both(start);
    expect(mine.company).toBeTruthy();
    expect(kept(mine)).toEqual(kept(theirs));
  });
  it("keep the copy exact while people, messages and products come and go", () => {
    const start = serialize(fixture(40, 5)),
      [often, once] = [deserialize(start), deserialize(start)],
      me = often.people[0];
    for (let day = 0; day < 180; day += 3) pass(often, 3);
    pass(once, 180);
    expect(JSON.parse(serialize(often))).toEqual(JSON.parse(serialize(once)));
    expect(often.people[0]).toBe(me);
  });
  // [#388] a big company's daily numbers come in columns, and each person reads their own
  describe("in a big company", () => {
    const big = serialize(fixture(BIG + 50, 5));
    /** the same days, copied in one go by a game that is loaded again: nothing is left of the columns */
    const fresh = (days: number) => {
      const s = deserialize(big);
      pass(s, days);
      return JSON.parse(serialize(s));
    };
    it("keep every person exact, the same object, and safe to copy", () => {
      const s = deserialize(big),
        me = s.people[0],
        other = s.people[20],
        morale = other.morale;
      for (let day = 0; day < 40; day += 4) pass(s, 4);
      expect(inColumns(s)).toBe(true);
      expect(JSON.parse(serialize(s))).toEqual(fresh(40));
      expect([s.people[0], s.people[20]]).toEqual([me, other]);
      expect(s.people[20]).toBe(other);
      expect(other.morale).not.toBe(morale);
      expect(other.skills).toBe(other.skills);
      expect(JSON.stringify({ ...other })).toBe(JSON.stringify(other));
      expect(structuredClone(other)).toEqual(JSON.parse(JSON.stringify(other)));
    }, 60_000);
    it("match the kernel's own save", () => {
      const s = deserialize(big);
      pass(s, 9);
      const mine = JSON.parse(serialize(s));
      changedByHand();
      play(s, { t: "speed", v: s.speed });
      expect(JSON.parse(serialize(s)).people).toEqual(mine.people);
    }, 60_000);
    it("leave who goes with the last numbers they had", () => {
      const s = deserialize(big);
      pass(s, 5);
      const gone = s.people[30],
        [next, was] = [s.people[31], JSON.stringify(gone)];
      play(s, { t: "letGo", id: gone.id });
      expect(s.people).not.toContain(gone);
      expect(JSON.stringify(gone)).toBe(was);
      expect(next).toBe(s.people[30]);
      pass(s, 5);
      expect(JSON.stringify(gone)).toBe(was);
    }, 60_000);
  });
  it("answer in the player's language", () => {
    setLang("es");
    const [mine] = both(start);
    expect(play(mine, { t: "bank" })).toMatch(/cuenta/);
  });
  it("leave the time of day and the app's version to the screens", () => {
    const s = newGame(3);
    [s.acc, s.app] = [0.4, "9.9.9"];
    pass(s, 1);
    [s.acc, s.app] = [0.7, "9.9.10"];
    pass(s, 1);
    expect([s.day, s.acc, s.app]).toEqual([2, 0.7, "9.9.10"]);
  });
  it("take another game, or one changed by hand, from the screens", () => {
    const [a, b] = [newGame(3), newGame(4)];
    pass(a, 2);
    pass(b, 5);
    a.savings = 12_345;
    changedByHand();
    play(a, { t: "speed", v: 2 });
    expect([a.day, a.speed, a.savings, b.day]).toEqual([2, 2, 12_345, 5]);
  });
  it("change your title as soon as you take a seat or hire a CEO (#401)", () => {
    const s = fixture(12, 5),
      me = s.people.find((p) => p.founder)!;
    s.people = s.people.filter((p) => p.founder || roleOf(p.role).d !== "exec");
    changedByHand();
    pass(s, 1);
    expect(titleOf(me)).toBe("Founder");
    play(s, { t: "mySeat", d: "eng" });
    expect([rulesOn(), titleOf(me)]).toEqual([true, "Founder & CTO"]);
    play(s, { t: "mySeat" } as never); // without a seat, and with a CEO, you chair the company
    s.people[1].role = "ceo";
    changedByHand();
    pass(s, 1);
    expect([rulesOn(), titleOf(me)]).toEqual([true, "Founder & Chair"]);
  });
  it("start again from the same game when something fails, and lose nothing (#400)", async () => {
    for (const s of [newGame(3), fixture(BIG + 5, 6)]) {
      pass(s, 2);
      const before = serialize(s),
        shown = funding(s);
      expect(funding(s)).toBe(shown); // asked once until the game changes
      expect(play(s, { t: "unheardOf" } as never)).toMatch(/nothing was done/);
      expect(rulesOn()).toBe(false);
      expect(pass(s, 1)).toBe(false); // it is starting
      expect(serialize(s)).toBe(before);
      const asked = () => {
        try {
          return funding(s);
        } catch (e) {
          return e;
        }
      };
      const wait = asked();
      expect(wait).toBeInstanceOf(Promise); // what React's Suspense waits for before it draws the screen again
      expect(await wait).toBe(true);
      expect(funding(s)).toEqual(shown);
      const straight = deserialize(before);
      expect([pass(s, 3), pass(straight, 3)]).toEqual([true, true]);
      s.mig = straight.mig; // which one-off repairs loading made: not part of the game
      expect(JSON.parse(serialize(s))).toEqual(JSON.parse(serialize(straight)));
    }
  }, 60_000);
});
