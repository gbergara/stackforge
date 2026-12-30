// [#46] The unregistered-income year starts at the year you start in, and rolls over at the first New Year.
import { tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";

import { serialize, deserialize } from "./state";
import { year } from "./core";

describe("[#46] informal income year", () => {
  it("is the start year from the first day, after a save and load, and the next year after New Year", () => {
    const s = newGame(7, "bcn", undefined, 1996);
    expect(s.informal.yr).toBe(1996);
    expect(deserialize(serialize(s)).informal.yr).toBe(1996);
    while (year(s) === 1996) tick(s);
    expect(s.informal.yr).toBe(1997);
  });
});
