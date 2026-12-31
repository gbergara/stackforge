// A game has the same calendar wherever its save is opened.
import { newGame } from "../testPlay";
import { describe, expect, it } from "vitest";
import { deserialize, serialize } from "./index";
import { dateOf } from "./core";

describe("the start date", () => {
  it("is kept without a zone, and loading twice changes nothing", () => {
    const s = newGame(3);
    expect(s.start).toBe("1996-01-08T12:00:00");
    const a = deserialize(serialize(s));
    expect([dateOf(a).getFullYear(), dateOf(a).getMonth(), dateOf(a).getDate(), dateOf(a).getDay()]).toEqual([1996, 0, 8, 1]);
    expect(deserialize(serialize(a)).start).toBe(a.start);
  });
});
