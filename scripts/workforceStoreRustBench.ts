// [#321] Full Rust/WASM Workforce store vs TS reference benchmark: add, mutate, scans, buckets, get, reconcile.
// Usage: npx vite-node scripts/workforceStoreRustBench.ts [rows list] [--rust] [groups]
// Fresh child-free simple run; use one size per process for the largest cases.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FEATURES } from "../src/engine/features";
import { Workforce } from "../src/engine/workforce";
import { instantiateRustWorkforce, type RustWorkforceStore } from "../src/engine/workforceRust";

const args = process.argv.slice(2);
const flagOn = args.includes("--rust") || process.env.SF_WORKFORCE_RUST === "1";
if (flagOn) FEATURES.rustWorkforce = true;
const numeric = args.filter((a) => !a.startsWith("--"));
const sizes = (numeric[0] ?? "1000,10000,100000,1000000,5000000").split(",").map(Number);
const fixedGroups = numeric[1] ? Number(numeric[1]) : undefined;
if (!sizes.length || sizes.some((n) => !Number.isInteger(n) || n < 1)) throw new Error("Sizes must be positive integers");
if (fixedGroups !== undefined && (!Number.isInteger(fixedGroups) || fixedGroups < 1)) throw new Error("Groups must be a positive integer");
const wasmPath = fileURLToPath(new URL("../src/engine/rust/workforce_kernel.wasm", import.meta.url));
const kernel = FEATURES.rustWorkforce ? await instantiateRustWorkforce(readFileSync(wasmPath) as unknown as BufferSource) : null;

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const timeOnce = (fn: () => void) => {
  const t = performance.now();
  fn();
  return +(performance.now() - t).toFixed(3);
};
const bench = (fn: () => unknown, reps: number) => {
  fn();
  const times: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    fn();
    times.push(performance.now() - t);
  }
  return +median(times).toFixed(3);
};
const sorted = (m: Map<number, { count: number; salary: number }>) => [...m].sort((a, b) => a[0] - b[0]);
const sameMap = (a: Map<number, { count: number; salary: number }>, b: Map<number, { count: number; salary: number }>) =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

for (const rows of sizes) {
  const groups = fixedGroups ?? Math.min(5000, Math.max(20, rows));
  const ts = new Workforce(),
    rust: RustWorkforceStore | null = kernel ? kernel.createWorkforce() : null;
  const input = (i: number) => ({
    role: i % 20,
    team: i % groups,
    office: i % 200,
    salary: 1500 + ((Math.imul(i + 1, 2654435761) >>> 0) % 6000),
    status: i % 17 === 0 ? 1 : 0,
  });
  const tsAddMs = timeOnce(() => {
    for (let i = 0; i < rows; i++) ts.add(input(i));
  });
  const rustAddMs = rust
    ? timeOnce(() => {
        for (let i = 0; i < rows; i++) rust.add(input(i));
      })
    : null;
  const reps = rows <= 10_000 ? 20 : rows <= 100_000 ? 10 : rows <= 1_000_000 ? 5 : 3;
  const tsScanSalaryMs = bench(() => ts.scanSalary(), reps),
    tsScanTeamMs = bench(() => ts.scan("team"), reps),
    tsBucketsTeamMs = bench(() => ts.buckets("team"), reps);
  const updateN = Math.min(rows, 100_000);
  const updates = (w: Workforce | RustWorkforceStore) => {
    for (let i = 0; i < updateN; i++) {
      const id = (i * 37) % rows;
      w.setSalary(id, 2000 + (i % 500));
      w.setTeam(id, (i + 1) % groups);
      w.setRole(id, i % 20);
      if (i % 10 === 0) w.setStatus(id, i % 4);
      if (i < 2000) w.setSkills(id, [i % 101, 10, 20, 30, 40, 50, 60, 70, 80, 90, 5, 15, 25]);
    }
  };
  const tsUpdateMs = timeOnce(() => updates(ts));
  const rustUpdateMs = rust ? timeOnce(() => updates(rust)) : null;
  const removeN = Math.min(rows / 10, 10_000);
  const step = Math.max(1, Math.floor(rows / removeN));
  const churn = (w: Workforce | RustWorkforceStore) => {
    for (let i = 0; i < removeN; i++) {
      const id = i * step;
      if (w.remove(id)) w.add({ role: 0, team: i % groups, office: 0, salary: 1800 });
    }
  };
  const tsChurnMs = timeOnce(() => churn(ts));
  const rustChurnMs = rust ? timeOnce(() => churn(rust)) : null;
  const getN = Math.min(rows, 10_000);
  const getIds = Array.from({ length: getN }, (_, i) => i * 17);
  const tsGetMs = bench(() => {
    for (let i = 0; i < getN; i++) ts.get(getIds[i]);
  }, 1);
  const rustGetMs = rust
    ? bench(() => {
        for (let i = 0; i < getN; i++) rust.get(getIds[i]);
      }, 1)
    : null;
  const tsReconcileMs = bench(() => ts.reconcile(), reps);
  const rustReconcileMs = rust ? bench(() => rust.reconcile(), reps) : null;
  let parity: string | string[] = "n/a";
  if (rust) {
    const errs: string[] = [];
    if (rust.count !== ts.count) errs.push(`count ${rust.count} != ${ts.count}`);
    if (rust.capacityUsed !== ts.capacityUsed) errs.push(`capacity ${rust.capacityUsed} != ${ts.capacityUsed}`);
    if (rust.totalSalary !== ts.totalSalary) errs.push(`salary ${rust.totalSalary} != ${ts.totalSalary}`);
    if (rust.chunkCount !== ts.chunkCount) errs.push(`chunks ${rust.chunkCount} != ${ts.chunkCount}`);
    if (rust.approxBytes() !== ts.approxBytes()) errs.push(`bytes ${rust.approxBytes()} != ${ts.approxBytes()}`);
    if (JSON.stringify(rust.scanSalary()) !== JSON.stringify(ts.scanSalary())) errs.push("scanSalary");
    for (const dim of ["role", "team", "office"] as const) {
      if (!sameMap(rust.scan(dim), ts.scan(dim))) errs.push(`scan ${dim}`);
      if (!sameMap(rust.buckets(dim), ts.buckets(dim))) errs.push(`buckets ${dim}`);
    }
    for (let i = 0; i < 100; i++) {
      const id = getIds[i];
      if (JSON.stringify(rust.get(id)) !== JSON.stringify(ts.get(id))) {
        errs.push(`get ${id}`);
        break;
      }
    }
    if (!rust.reconcile().ok || !ts.reconcile().ok) errs.push("reconcile failed");
    parity = errs.length ? errs : "exact";
  }
  const result: Record<string, unknown> = {
    rows,
    groups,
    active: ts.count,
    capacity: ts.capacityUsed,
    residentMB: +(ts.approxBytes() / 1e6).toFixed(1),
    reps,
    ts: {
      addMs: tsAddMs,
      updateMs: tsUpdateMs,
      churnMs: tsChurnMs,
      scanSalaryMs: tsScanSalaryMs,
      scanTeamMs: tsScanTeamMs,
      bucketsTeamMs: tsBucketsTeamMs,
      getMs: tsGetMs,
      reconcileMs: tsReconcileMs,
    },
    flag: FEATURES.rustWorkforce,
  };
  if (rust && rustAddMs != null && rustUpdateMs != null && rustChurnMs != null && rustGetMs != null && rustReconcileMs != null) {
    result.rust = {
      addMs: rustAddMs,
      updateMs: rustUpdateMs,
      churnMs: rustChurnMs,
      scanSalaryMs: bench(() => rust.scanSalary(), reps),
      scanTeamMs: bench(() => rust.scan("team"), reps),
      bucketsTeamMs: bench(() => rust.buckets("team"), reps),
      getMs: rustGetMs,
      reconcileMs: rustReconcileMs,
      wasmMemoryMB: +(kernel!.memoryBytes() / 1e6).toFixed(1),
      parity,
    };
    rust.dispose();
  }
  console.log(JSON.stringify(result));
  (globalThis as { gc?: () => void }).gc?.();
}
