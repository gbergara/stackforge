// Stability tests, as game studios run them (bug hunting only; no game code): per seed, a company plays on its own for
// many years, and
//  - determinism: the same seed played twice ends in exactly the same state;
//  - save and resume: saving and loading halfway, then playing on, ends where playing straight through does;
//  - soak and performance budget: no day takes longer than the budget, and the state stays finite.
// Usage: npx vite-node scripts/stability.ts [seeds=1,2] [years=45] [budgetMs=250]
import { newGame } from "../src/engine";
import { deserialize, serialize, veteran } from "../src/engine/state";
import type { GameState } from "../src/engine/types";
import { pass, rulesOn, startRules } from "../src/ui/rules";

// as players run it: on the Dzygar kernel, with every day copied to the screens (RULES=ts: the TypeScript rules)
await startRules(process.env.RULES === "ts");
console.log(`rules: ${rulesOn()}`);

const seeds = (process.argv[2] ?? "1,2").split(",").map(Number),
  years = +(process.argv[3] ?? 45),
  budget = +(process.argv[4] ?? 250);
const fnv = (str: string) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
};
const nonFinite = (o: unknown, path = "", out: string[] = []) => {
  if (typeof o === "number" && !Number.isFinite(o)) out.push(path);
  else if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (out.length < 5) nonFinite(v, `${path}.${k}`, out);
  return out;
};
const fails: string[] = [];
for (const seed of seeds) {
  const days = years * 365,
    half = Math.floor(days / 2);
  const play = (s: GameState, n: number, timed = false) => {
    let worst = 0;
    for (let d = 0; d < n; d++) {
      const t = performance.now();
      pass(s, 1);
      const ms = performance.now() - t;
      if (timed && ms > worst) worst = ms;
    }
    return worst;
  };
  const t0 = performance.now();
  const a = veteran(newGame(seed));
  const worst = play(a, days, true);
  const secs = (performance.now() - t0) / 1000;
  const b = veteran(newGame(seed));
  play(b, days);
  let c = veteran(newGame(seed));
  play(c, half);
  c = deserialize(serialize(c));
  play(c, days - half);
  // the game id comes from the clock (to tell saves apart) and plays no part in the game
  const [ha, hb, hc] = [a, b, c].map((s) => {
    const parts = Object.entries({ ...s, gameId: "" }).sort(([x], [y]) => (x < y ? -1 : 1)); // in whatever order they came
    return fnv(serialize(Object.fromEntries(parts) as unknown as GameState));
  });
  const bad = nonFinite(JSON.parse(serialize(a)));
  const line = `seed ${seed}: ${years}y, day ${a.day}, ${secs.toFixed(1)}s, worst day ${worst.toFixed(0)}ms, save ${(serialize(a).length / 1e6).toFixed(2)} MB, people ${a.people.length}, cash ${Math.round(a.cash)}`;
  console.log(line);
  if (ha !== hb) fails.push(`seed ${seed}: not deterministic (${ha} vs ${hb})`);
  if (ha !== hc) fails.push(`seed ${seed}: save and resume differs from straight play (${ha} vs ${hc})`);
  if (worst > budget) fails.push(`seed ${seed}: a day took ${worst.toFixed(0)}ms (budget ${budget}ms)`);
  if (bad.length) fails.push(`seed ${seed}: non-finite numbers at ${bad.join(", ")}`);
}
console.log(fails.length ? `FAILED:\n  ${fails.join("\n  ")}` : "STABLE");
process.exit(fails.length ? 1 : 0);
