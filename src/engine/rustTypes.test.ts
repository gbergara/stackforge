// [#321] The rules on Dzygar read the save through generated Rust types: a field missing there would be lost.
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

it("the Rust types match the TypeScript ones", { timeout: 60_000 }, () => {
  expect(execFileSync("node", ["scripts/rustState.cjs", "--check"], { encoding: "utf8" })).toMatch(/GameState/);
});
