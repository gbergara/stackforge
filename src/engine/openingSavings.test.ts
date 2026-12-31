import { newGame } from "../testPlay";
import { expect, it } from "vitest";
import { deserialize, serialize } from "./index";

it.each([
  ["lis", 1900],
  ["vlc", 2200],
  ["bcn", 2400],
] as const)("starts the account history and ledger at the opening balance in %s", (city, amount) => {
  const s = newGame(7, city);
  expect(s.savings).toBe(amount);
  expect(s.ptx[0]).toMatchObject({ day: 0, amt: amount });
  expect(s.hist.savings).toEqual([amount]);
});

it("preserves historical samples when loading a Lisbon save", () => {
  const s = newGame(7, "lis");
  s.hist.savings = [2400, 1800, 1700];
  expect(deserialize(serialize(s)).hist.savings).toEqual(s.hist.savings);
});
