// The game on Dzygar for the scripts that compare it with TypeScript, and how two games are compared.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const web = "../dzygar/game/target/web/";
export interface Game {
  start(init: Uint8Array): void;
  command(bytes: Uint8Array): void;
  advance(): Uint8Array;
  query(kind: number): Uint8Array;
  tick(): number;
}
const { loadDzygar } = (await import(/* @vite-ignore */ new URL(web + "dzygar.mjs", import.meta.url).href)) as {
  loadDzygar(b: Uint8Array): Promise<Game>;
};
const wasm = readFileSync(fileURLToPath(new URL(web + "stackforge_game.wasm", import.meta.url)));
export const game = await loadDzygar(wasm);

// Browsers and processors disagree on the last digit of these, so for the comparison TypeScript borrows Dzygar's.
const { js_math } = (await WebAssembly.instantiate(wasm, {})).instance.exports as { js_math(k: number, a: number, b: number): number };
const shared = ["exp", "log", "log10", "log2", "pow", "sin", "cos", "cbrt", "log1p", "asin"];
shared.forEach((f, k) => Object.assign(Math, { [f]: (a: number, b = 0) => js_math(k, a, b) }));

/** Two stray fields are in no type: a job keeps the name of the
 *  action that posted it, and old test games a team's `pct`. Leave those out. */
export const plain = (text: string) => {
  const s = JSON.parse(text);
  for (const j of s.jobs) delete j.t;
  for (const x of s.teams) for (const a of x.alloc ?? []) delete a.pct;
  return s;
};
export function differ(a: unknown, b: unknown, at = "s", near = 0): string | null {
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = differ((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`, near);
      if (d) return d;
    }
    return null;
  }
  if (Object.is(a, b) || (a == null && b == null)) return null;
  if (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= near * Math.abs(a)) return null;
  if (typeof a !== "string" || typeof b !== "string") return `${at}: TypeScript ${a}, Dzygar ${b}`;
  // long texts: from just before the first letter that differs
  const from = Math.max(0, [...a].findIndex((c, i) => c !== b[i]) - 40);
  return `${at}: TypeScript …${a.slice(from, from + 120)}, Dzygar …${b.slice(from, from + 120)}`;
}
