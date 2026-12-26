// [#321] Rust/WASM challenger benchmark for the columnar workforce kernel.
// TypeScript Workforce stays the reference. Rust only runs when the experimental flag is on:
//   npx vite-node scripts/workforceRustBench.ts 1000,10000,100000,1000000,5000000 --rust [groups]
// The default is TS-only; SF_WORKFORCE_RUST=1 is the environment-flag equivalent.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FEATURES } from "../src/engine/features";
import { Workforce, type WorkforceColumns } from "../src/engine/workforce";
import { instantiateRustWorkforce, type RustWorkforceKernel } from "../src/engine/workforceRust";

interface BenchConfig {
  rows: number;
  groups?: number;
  holeEvery?: number;
  salaryBase?: number;
  salaryMod?: number;
  salaryStep?: number;
  label?: string;
}
const cfg = process.env.SF_BENCH_CONFIG ? (JSON.parse(process.env.SF_BENCH_CONFIG) as BenchConfig) : null;
const args = process.argv.slice(2);
const flagOn = args.includes("--rust") || process.env.SF_WORKFORCE_RUST === "1";
if (flagOn) FEATURES.rustWorkforce = true;
const numeric = args.filter((a) => !a.startsWith("--"));
const sizes = cfg ? [cfg.rows] : (numeric[0] ?? "1000,10000,100000,1000000,5000000").split(",").map(Number);
const fixedGroups = cfg?.groups ?? (numeric[1] ? Number(numeric[1]) : undefined);
if (!sizes.length || sizes.some((n) => !Number.isInteger(n) || n < 1)) throw new Error("Sizes must be positive integers");
if (fixedGroups !== undefined && (!Number.isInteger(fixedGroups) || fixedGroups < 1)) throw new Error("Groups must be a positive integer");
const holeEvery = cfg?.holeEvery ?? 100,
  salaryBase = cfg?.salaryBase ?? 1500,
  salaryMod = cfg?.salaryMod ?? 6000,
  salaryStep = cfg?.salaryStep ?? 2654435761;
if (![holeEvery, salaryBase, salaryMod, salaryStep].every((n) => Number.isInteger(n)) || salaryBase < 0 || salaryMod < 1)
  throw new Error("Invalid workload parameters");

const wasmPath = fileURLToPath(new URL("../src/engine/rust/workforce_kernel.wasm", import.meta.url));
const kernel: RustWorkforceKernel | null = FEATURES.rustWorkforce
  ? await instantiateRustWorkforce(readFileSync(wasmPath) as unknown as BufferSource)
  : null;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const bench = (fn: () => unknown, reps: number) => {
  fn(); // warm-up
  const times: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  return +median(times).toFixed(3);
};

function parity(w: Workforce, cols: WorkforceColumns, grouped: ReturnType<RustWorkforceKernel["scanGrouped"]>, groups: number) {
  const sal = w.scanSalary(),
    team = w.scan("team");
  if (grouped.count !== sal.count) return `count ${grouped.count} != ${sal.count}`;
  let count = 0,
    salary = 0;
  for (let g = 0; g < groups; g++) {
    const b = team.get(g),
      gotCount = grouped.counts[g] ?? 0,
      gotSalary = grouped.salaries[g] ?? 0;
    if ((b?.count ?? 0) !== gotCount) return `team[${g}] count ${gotCount} != ${b?.count ?? 0}`;
    if ((b?.salary ?? 0) !== gotSalary) return `team[${g}] salary ${gotSalary} != ${b?.salary ?? 0}`;
    count += gotCount;
    salary += gotSalary;
  }
  if (count !== sal.count) return `grouped sum count ${count} != ${sal.count}`;
  if (salary !== sal.salary) return `grouped sum salary ${salary} != ${sal.salary}`;
  if (team.size > groups) return `TS map has ${team.size} keys > ${groups}`;
  void cols;
  return "";
}

for (const rows of sizes) {
  const groups = fixedGroups ?? Math.min(5000, Math.max(20, rows));
  const w = new Workforce();
  const tAdd = performance.now();
  for (let i = 0; i < rows; i++) {
    const h = Math.imul(i + 1, salaryStep) >>> 0;
    w.add({ role: i % 20, team: i % groups, office: i % 200, salary: salaryBase + (h % salaryMod), status: i % 17 === 0 ? 1 : 0 });
  }
  // Holes so both kernels exercise the active flag, not only full contiguous rows.
  if (holeEvery > 0) for (let i = 0; i < rows; i += holeEvery) w.remove(i);
  const addMs = +(performance.now() - tAdd).toFixed(1);

  const tCols = performance.now();
  const cols = w.columns(["team"]);
  const columnsMs = +(performance.now() - tCols).toFixed(1);
  const reps = rows <= 10_000 ? 50 : rows <= 100_000 ? 20 : rows <= 1_000_000 ? 7 : 3;
  const tsSalaryMs = bench(() => w.scanSalary(), reps),
    tsTeamMs = bench(() => w.scan("team"), reps);

  const row: Record<string, unknown> = {
    rows,
    groups,
    active: w.count,
    label: cfg?.label,
    params: { holeEvery, salaryBase, salaryMod, salaryStep },
    residentMB: +(w.approxBytes() / 1e6).toFixed(1),
    columnsMB: +((cols.active.byteLength + cols.salary.byteLength + cols.team.byteLength) / 1e6).toFixed(1),
    addMs,
    columnsMs,
    reps,
    ts: { scanSalaryMs: tsSalaryMs, scanTeamMs: tsTeamMs },
    flag: FEATURES.rustWorkforce,
  };

  if (kernel) {
    const tCopy = performance.now();
    const rcols = kernel.createColumns(cols.active, cols.team, cols.salary, groups);
    const copyInMs = +(performance.now() - tCopy).toFixed(1);
    const rustSalaryMs = bench(() => rcols.scanSalary(), reps),
      rustTeamMs = bench(() => rcols.scanGrouped(), reps);
    const oneShotSalaryMs = bench(() => kernel.scanSalary(cols.active, cols.salary), Math.min(reps, 10)),
      oneShotTeamMs = bench(() => kernel.scanGrouped(cols.active, cols.team, cols.salary, groups), Math.min(reps, 10));

    const tsSal = w.scanSalary(),
      rs = rcols.scanSalary(),
      rg = rcols.scanGrouped(),
      rs1 = kernel.scanSalary(cols.active, cols.salary);
    const errs = [
      rs.count !== tsSal.count || rs.salary !== tsSal.salary
        ? `steady salary ${rs.count}/${rs.salary} != ${tsSal.count}/${tsSal.salary}`
        : "",
      rs1.count !== tsSal.count || rs1.salary !== tsSal.salary
        ? `one-shot salary ${rs1.count}/${rs1.salary} != ${tsSal.count}/${tsSal.salary}`
        : "",
      parity(w, cols, rg, groups),
      parity(w, cols, kernel.scanGrouped(cols.active, cols.team, cols.salary, groups), groups),
    ].filter(Boolean);
    row.rust = {
      copyInMs,
      scanSalaryMs: rustSalaryMs,
      scanTeamMs: rustTeamMs,
      oneShotSalaryMs,
      oneShotTeamMs,
      wasmMemoryMB: +(kernel.memoryBytes() / 1e6).toFixed(1),
      parity: errs.length ? errs : "exact",
    };
    row.speedup = {
      steadySalary: +(tsSalaryMs / Math.max(0.001, rustSalaryMs)).toFixed(1),
      steadyTeam: +(tsTeamMs / Math.max(0.001, rustTeamMs)).toFixed(1),
      endToEndSalary: +(tsSalaryMs / Math.max(0.001, copyInMs + rustSalaryMs)).toFixed(1),
    };
    rcols.dispose();
  }
  console.log(JSON.stringify(row));
  (globalThis as { gc?: () => void }).gc?.();
}
