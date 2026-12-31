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
  it("a game from v0.156 or v0.157, which had no number, loads as the first", () => {
    const { format: _, ...old } = raw();
    expect(upgrade({ ...old, mig: { cso: true } })).toMatchObject({ format: FORMAT, day: 0 });
  });
  it("one from before that is refused, saying why, and left as it was", () => {
    const { format: _, ...old } = raw(),
      before = JSON.stringify(old);
    expect(() => upgrade(old)).toThrow(/before version 0\.156/);
    expect(JSON.stringify(old)).toBe(before);
  });
  it("1 to 2: a balance leaves out what isn't booked yet, and no money is lost (#405)", () => {
    const old = { ...raw(), format: 1, savings: 1000, stmtAcc: { living: -200.5, pay: 900 }, stmtCarry: 0.25 },
      acct = { id: "a", bank: "bbva", cc: "ES", since: 0, bal: 300, tx: [], acc: { housing: -50 } };
    const s = upgrade({ ...old, paccts: [acct] });
    expect(s.savings).toBeCloseTo(300.25);
    expect(s.stmtAcc).toEqual({ living: -200.5, pay: 900, other: 0.25 });
    expect(s.paccts![0].bal).toBe(350);
    expect(s).toMatchObject({ format: FORMAT });
    expect(s.stmtCarry).toBeUndefined();
    expect(upgrade(JSON.parse(serialize(s))).savings).toBe(s.savings);
  });
  it("goes through each conversion after its own format, once and in order", () => {
    const steps = ["1 to 2", "2 to 3", "3 to 4"].map((l) => (s: { name?: string }) => void (s.name = `${s.name ?? ""}${l};`)) as never;
    const from = (format: number) => upgrade({ ...raw(), format }, steps) as unknown as { name?: string; format: number };
    expect(from(2)).toMatchObject({ name: "2 to 3;3 to 4;", format: 4 });
    expect(from(4)).toMatchObject({ format: 4 });
    expect(from(4).name).toBeUndefined();
  });
});
