// A game has the same calendar wherever its save is opened.
import { describe, expect, it } from "vitest";
import { deserialize, newGame, serialize } from "./index";
import { dateOf } from "./core";
import { zoneless } from "./state";

describe("the start date", () => {
  it("is the day the game began, whatever zone an older save was made in", () => {
    // midnight on 8 January 1996 in Madrid, London, New York, Los Angeles and Tokyo
    for (const at of ["07T23:00", "08T00:00", "08T05:00", "08T08:00", "07T15:00"])
      expect(zoneless(`1996-01-${at}:00.000Z`)).toBe("1996-01-08T12:00:00");
  });
  it("is kept without a zone, and loading twice changes nothing", () => {
    const s = newGame(3);
    expect(s.start).toBe("1996-01-08T12:00:00");
    s.start = "1996-01-07T23:00:00.000Z";
    const a = deserialize(serialize(s));
    expect([dateOf(a).getFullYear(), dateOf(a).getMonth(), dateOf(a).getDate(), dateOf(a).getDay()]).toEqual([1996, 0, 8, 1]);
    expect(deserialize(serialize(a)).start).toBe(a.start);
  });
});
