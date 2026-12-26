// [#321] Seeded randomized Rust/WASM challenger sweep across log-scale bands up to 20M rows.
// One fresh child process per case keeps memory clean; every case checks exact TS parity.
// Usage: npx vite-node scripts/workforceRustRandom.ts [cases=20] [seed=20261226] [--rust]
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const numeric = args.filter((a) => !a.startsWith("--"));
const cases = Number(numeric[0] ?? 20);
const seed = Number(numeric[1] ?? 20261226);
const rust = args.includes("--rust") || process.env.SF_WORKFORCE_RUST === "1";
if (!Number.isInteger(cases) || cases < 1) throw new Error("cases must be a positive integer");

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(seed);
const logLerp = (a: number, b: number, t: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * t);
const bands: [number, number][] = [
  [1_000, 10_000],
  [10_000, 100_000],
  [100_000, 1_000_000],
  [1_000_000, 5_000_000],
  [5_000_000, 20_000_000],
];

const configs = Array.from({ length: cases }, (_, i) => {
  // Stratified across the log bands so every sweep covers small through beyond-5M scales.
  const band = bands[Math.floor((i * bands.length) / cases)],
    rows = Math.min(band[1], Math.round(logLerp(band[0], band[1], rand()))),
    maxGroups = Math.min(rows, 500_000),
    groups = Math.max(1, Math.min(rows, Math.round(logLerp(10, maxGroups, rand())))),
    holeEvery = 25 + Math.floor(rand() * 476),
    salaryBase = 500 + Math.floor(rand() * 4000),
    salaryMod = 1000 + Math.floor(rand() * 14_000),
    salaryStep = (Math.floor(rand() * 2_000_000_000) * 2 + 1) >>> 0;
  return { label: `R${String(i + 1).padStart(2, "0")}`, rows, groups, holeEvery, salaryBase, salaryMod, salaryStep };
});

const benchScript = fileURLToPath(new URL("./workforceRustBench.ts", import.meta.url));
const viteNode = fileURLToPath(new URL("../node_modules/vite-node/vite-node.mjs", import.meta.url));
const results: Record<string, unknown>[] = [];
for (const [i, cfg] of configs.entries()) {
  const started = performance.now();
  const child = spawnSync(process.execPath, [viteNode, benchScript, ...(rust ? ["--rust"] : [])], {
    env: { ...process.env, SF_BENCH_CONFIG: JSON.stringify(cfg) },
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    timeout: 300_000,
  });
  if (child.status !== 0) {
    throw new Error(`case ${cfg.label} failed (${child.status}): ${child.stderr || child.stdout || child.error?.message}`);
  }
  const line = child.stdout
    .split("\n")
    .map((x) => x.trim())
    .find((x) => x.startsWith("{"));
  if (!line) throw new Error(`case ${cfg.label}: no JSON result: ${child.stdout}` + child.stderr);
  const result = JSON.parse(line) as Record<string, unknown>;
  results.push(result);
  console.error(
    `[${i + 1}/${configs.length}] ${cfg.label} ${cfg.rows.toLocaleString()} rows · ${cfg.groups.toLocaleString()} groups · ${Math.round(performance.now() - started)}ms`,
  );
}
const bad = results.filter((r) => (r.rust as { parity?: unknown } | undefined)?.parity !== "exact");
console.error(
  `completed ${results.length}/${configs.length}; exact parity ${results.length - bad.length}/${results.length}; seed ${seed}; rust ${rust}`,
);
for (const r of results) console.log(JSON.stringify(r));
