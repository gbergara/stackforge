// The game on Dzygar for the tests and the scripts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const web = "../dzygar/game/target/web/";
export interface Game {
  start(init: Uint8Array): void;
  command(bytes: Uint8Array): void;
  advance(): Uint8Array;
  query(kind: number, args?: Uint8Array): Uint8Array;
  tick(): number;
}
const { loadDzygar } = (await import(/* @vite-ignore */ new URL(web + "dzygar.mjs", import.meta.url).href)) as {
  loadDzygar(b: Uint8Array): Promise<Game>;
};
const wasm = readFileSync(fileURLToPath(new URL(web + "stackforge_game.wasm", import.meta.url)));
export const game = await loadDzygar(wasm);

// Browsers and processors disagree on the last digit of these, so a test's own sums borrow Dzygar's.
const { js_math } = (await WebAssembly.instantiate(wasm, {})).instance.exports as { js_math(k: number, a: number, b: number): number };
const shared = ["exp", "log", "log10", "log2", "pow", "sin", "cos", "cbrt", "log1p", "asin"];
shared.forEach((f, k) => Object.assign(Math, { [f]: (a: number, b = 0) => js_math(k, a, b) }));
