// [#321] The same workday for a large company in four engines: people as objects (how the game keeps them today),
// TypeScript typed arrays, the older hand-written Rust kernel (payroll only) and the Dzygar kernel.
// Build first: sh scripts/build-dzygar.sh. Then: npx vite-node scripts/dzygarBench.ts [people,…] [--json]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { instantiateRustWorkforce } from "../src/engine/workforceRust";

const file = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)));
const web = "../dzygar/workforce/target/web/";
interface DzygarGame {
  start(init: Uint8Array): void;
  advance(days?: number): Uint8Array;
  query(kind: number): Uint8Array;
  save(): Uint8Array;
  restore(init: Uint8Array, save: Uint8Array): void;
  hash(): string;
  memoryBytes(): number;
}
const { loadDzygar } = (await import(/* @vite-ignore */ new URL(web + "dzygar.mjs", import.meta.url).href)) as {
  loadDzygar(source: Uint8Array): Promise<DzygarGame>;
};
const wasm = file(web + "stackforge_workforce.wasm");
const oldWasm = file("../src/engine/rust/workforce_kernel.wasm");
const sizes = (process.argv[2]?.startsWith("--") ? undefined : process.argv[2])?.split(",").map(Number) ?? [1_000, 100_000, 1_000_000];
const LEARN = 0.05,
  BASE = 65,
  DAYS = 90;
const median = (n: number, fn: () => void) => {
  const t: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    fn();
    t.push(performance.now() - t0);
  }
  return +t.sort((a, b) => a - b)[n >> 1].toFixed(3);
};
const f64 = (b: Uint8Array) => new Float64Array(b.buffer, b.byteOffset, b.byteLength / 8);
const maxDiff = (a: Float64Array, b: Float64Array) => {
  let d = a.length === b.length ? 0 : Infinity;
  for (let i = 0; i < a.length; i++) d = Math.max(d, Math.abs(a[i] - b[i]));
  return d;
};

for (const n of sizes) {
  const teams = Math.max(1, Math.round(n / 8)),
    runs = 41;
  const at = (i: number) => ({ pay: 1_500 + (i % 6_000), team: i % teams, skill: i % 97, morale: 20 + (i % 80) });
  const people = Array.from({ length: n }, (_, i) => at(i));
  const pay = Float64Array.from(people, (p) => p.pay),
    team = Uint32Array.from(people, (p) => p.team),
    skill = Float64Array.from(people, (p) => p.skill),
    morale = Float64Array.from(people, (p) => p.morale);
  const keep = Math.exp(-(1 / DAYS));
  const objectsDay = median(runs, () => {
    for (const p of people) {
      p.skill += (LEARN * (100 - p.skill)) / 100;
      p.morale = BASE + (p.morale - BASE) * keep;
    }
  });
  const arraysDay = median(runs, () => {
    for (let i = 0; i < n; i++) {
      skill[i] += (LEARN * (100 - skill[i])) / 100;
      morale[i] = BASE + (morale[i] - BASE) * keep;
    }
  });
  let byTeam = new Float64Array(0);
  const objectsPay = median(runs, () => {
    byTeam = new Float64Array(teams);
    for (const p of people) byTeam[p.team] += p.pay;
  });
  const arraysPay = median(runs, () => {
    byTeam = new Float64Array(teams);
    for (let i = 0; i < n; i++) byTeam[team[i]] += pay[i];
  });
  const old = (await instantiateRustWorkforce(oldWasm as unknown as BufferSource)).createColumns(
    new Uint8Array(n).fill(1),
    team,
    pay,
    teams,
  );
  let oldPay = new Float64Array(0);
  const customPay = median(runs, () => {
    oldPay = old.scanGrouped().salaries as Float64Array<ArrayBuffer>;
  });
  const init = new Uint8Array(new Uint32Array([n, teams]).buffer);
  const g = await loadDzygar(wasm);
  g.start(init);
  const dzygarDay = median(runs, () => g.advance(1));
  let dzPay = new Float64Array(0);
  const dzygarPay = median(runs, () => {
    dzPay = f64(g.query(0)) as Float64Array<ArrayBuffer>;
  });
  const save = g.save();
  const dzygarSave = median(5, () => g.save());
  const jsonSave = median(5, () => JSON.stringify(people));
  const again = await loadDzygar(wasm);
  again.restore(init, save);
  again.advance(30);
  g.advance(30);
  if (again.hash() !== g.hash()) throw new Error("A restored company differs");
  g.restore(init, save);
  const skillDiff = maxDiff(f64(g.query(1)), skill),
    moraleDiff = maxDiff(f64(g.query(2)), morale);
  if (maxDiff(dzPay, byTeam) || maxDiff(oldPay, byTeam)) throw new Error("Payroll differs");
  if (skillDiff || moraleDiff > 1e-9) throw new Error(`Results differ: skills ${skillDiff}, morale ${moraleDiff}`);
  console.log(
    JSON.stringify({
      people: n,
      dayMs: { objects: objectsDay, arrays: arraysDay, dzygar: dzygarDay },
      payrollMs: { objects: objectsPay, arrays: arraysPay, customRust: customPay, dzygar: dzygarPay },
      saveMs: { json: jsonSave, dzygar: dzygarSave },
      saveMB: { json: +(JSON.stringify(people).length / 1e6).toFixed(2), dzygar: +(save.length / 1e6).toFixed(2) },
      moraleDiff,
      wasmMB: +(g.memoryBytes() / 1e6).toFixed(1),
    }),
  );
  old.dispose();
}
