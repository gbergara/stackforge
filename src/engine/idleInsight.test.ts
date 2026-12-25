// [#223] Someone on a team with no open task for them is "waiting", not without a team.
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { insights } from "./insights";
import { registerNow } from "./incorporation";

describe("[#223] the idle alert", () => {
  it("says a team member is waiting for work, not that they need a team", () => {
    const s = newGame(1, "mad");
    s.age0 = 30;
    registerNow(s, "Testco", "llc");
    const me = s.people[0];
    const luis = { ...me, id: "l1", founder: false, name: "Luis Pérez", hours: 8 };
    luis.activities = [
      {
        target: null,
        label: "",
        share: 1,
        detail: { kind: "waiting", context: { product: "RS", feature: "X" }, tasks: ["design"], busy: false },
      },
    ] as never;
    s.people.push(luis as never);
    s.teams[0].members.push("l1");
    const all = insights(s);
    const w = all.find((i) => i.title.includes("waiting for work"));
    expect(w?.text).toContain("Luis");
    expect(w?.text).toContain("no open task they can do");
    expect(all.some((i) => i.title.includes("nothing to do"))).toBe(false);
  });
});
