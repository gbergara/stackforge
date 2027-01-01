// [#400] Which saved games load, and how one in an older format is brought up to today's.
import { describe, expect, it } from "vitest";
import { newGame, tick } from "../testPlay";
import { deserialize, serialize } from "./index";
import { FORMAT, upgrade } from "./state";

const raw = () => JSON.parse(serialize(newGame(5)));
describe("save formats", () => {
  it("a new game has today's, and keeps it while it's played, saved and loaded", () => {
    const s = newGame(5);
    tick(s);
    expect(deserialize(serialize(s))).toMatchObject({ format: FORMAT, day: 1 });
  });
  it("one from before the oldest that loads is refused, saying why, and left as it was", () => {
    const { format: _, ...unnumbered } = raw();
    for (const old of [unnumbered, { ...raw(), format: 1 }]) {
      const before = JSON.stringify(old);
      expect(() => upgrade(old)).toThrow(/before version 0\.159\.5/);
      expect(JSON.stringify(old)).toBe(before);
    }
  });
  it("goes through each conversion after its own format, once and in order", () => {
    const steps = ["2 to 3", "3 to 4"].map((l) => (s: { name?: string }) => void (s.name = `${s.name ?? ""}${l};`)) as never;
    const from = (format: number) => upgrade({ ...raw(), format }, steps) as unknown as { name?: string; format: number };
    expect(from(2)).toMatchObject({ name: "2 to 3;3 to 4;", format: 4 });
    expect(from(4)).toMatchObject({ format: 4 });
    expect(from(4).name).toBeUndefined();
  });
});
