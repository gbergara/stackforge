import { packed } from "virtual:dzygar";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, type Action, deserialize, newGame, serialize, tick, type GameState } from "../engine";
import { fixture } from "../../scripts/perfFixture";
import { syncSkills } from "../engine/data/skills";
import { setLang } from "../i18n";
import { changedByHand, pass, play, rulesOn, startRules } from "./rules";

/** What a save keeps. Browsers and the kernel may disagree on the last digit of a logarithm, so numbers are rounded. */
const kept = (s: GameState) => {
  const g = JSON.parse(serialize(s)) as GameState;
  g.people.forEach(syncSkills);
  return JSON.parse(JSON.stringify(g, (_, v) => (typeof v === "number" ? +v.toPrecision(9) : v)));
};
/** plays the same in both engines, comparing the answers */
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

  it("play the same game as TypeScript, copied to the screens as it changes", () => {
    expect(rulesOn()).toBe("Dzygar");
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
  it("go on in TypeScript if the kernel stops", () => {
    const s = newGame(3);
    pass(s, 2);
    play(s, { t: "unheardOf" } as never);
    expect(rulesOn()).toBe("TypeScript");
    pass(s, 3);
    expect(s.day).toBe(5);
  });
});
