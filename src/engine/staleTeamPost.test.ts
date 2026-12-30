// [#108] A pop-up that asks to hire for a team, answered after that team was deleted, still posts into a live team.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";

describe("[#108] posting for a deleted team", () => {
  it("the post lands in an existing team", () => {
    const s = newGame(2, "ber", undefined, 2005);
    s.company = { name: "X", form: "llc", founded: 2005 } as never;
    s.cash = 1e6;
    s.bank = true as never;
    const err = act(s, { t: "postJob", role: "ops", lvl: 2, sal: 3950, remote: "remote", lang: "", chan: "board", team: "gone" } as never);
    expect(String(err)).toBe("Job posted. Applicants arrive over the next days.");
    for (const j of s.jobs) expect(s.teams.some((t) => t.id === j.team)).toBe(true);
    expect(s.jobs.length).toBe(1);
  });
});
