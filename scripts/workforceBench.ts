// [#321] Five-million-row columnar workforce benchmark: allocation, full scans, updates and reconciliation.
// Usage: npx vite-node scripts/workforceBench.ts [rows] [groups]
import { CodeDictionary, Workforce } from "../src/engine/workforce";
const rows = Number(process.argv[2] ?? 5_000_000);
const groups = Number(process.argv[3] ?? 5_000);
const time = (label: string, fn: () => void) => {
  const t = performance.now();
  fn();
  console.log(`${label}: ${(performance.now() - t).toFixed(2)} ms`);
};
const roles = new CodeDictionary();
for (const r of [
  "backend",
  "frontend",
  "fullstack",
  "mobile",
  "ops",
  "qa",
  "designer",
  "sales",
  "marketer",
  "support",
  "accountant",
  "recruiter",
  "lawyer",
  "ceo",
  "founder",
  "pm",
  "coo",
  "security",
  "sre",
  "dba",
])
  roles.code(r);
const offices = new CodeDictionary();
for (let i = 0; i < 200; i++) offices.code(`office-${i}`);
const w = new Workforce();
const t = performance.now();
for (let i = 0; i < rows; i++)
  w.add({
    role: i % roles.size,
    team: i % groups,
    office: i % offices.size,
    salary: 1_500 + (i % 6000),
    status: i % 17 === 0 ? 1 : 0,
  });
const addMs = performance.now() - t;
console.log(`rows: ${rows.toLocaleString("en")}, groups: ${groups.toLocaleString("en")}`);
console.log(`add: ${addMs.toFixed(1)} ms (${(addMs / (rows / 1000)).toFixed(3)} ms/1k)`);
console.log(
  `resident columns: ${(w.approxBytes() / 1e6).toFixed(1)} MB, member indexes: ${(w.indexBytes() / 1e6).toFixed(1)} MB, extra columns: ${(w.extraBytes() / 1e6).toFixed(1)} MB, chunks: ${w.chunkCount}, payroll: ${w.totalSalary.toFixed(0)}`,
);
time("scan payroll", () => {
  const s = w.scanSalary();
  console.log(`  count ${s.count.toLocaleString("en")}, salary ${s.salary.toFixed(0)}`);
});
time("scan grouped by team", () => {
  const m = w.scan("team");
  console.log(`  groups ${m.size}, first salary ${m.get(0)?.salary}`);
});
time("update 100k salaries + team moves", () => {
  for (let i = 0; i < 100_000; i++) {
    const id = (i * 37) % rows;
    w.setSalary(id, 2_000 + (i % 500));
    w.setTeam(id, (i + 1) % groups);
  }
});
let removed = 0;
const removeN = Math.min(10_000, Math.floor(rows / 10)),
  step = Math.max(1, Math.floor(rows / removeN));
time(`remove + rehire ${removeN.toLocaleString("en")} rows`, () => {
  for (let i = 0; i < removeN; i++) {
    const id = i * step;
    if (w.remove(id)) {
      removed++;
      w.add({ role: 0, team: i % groups, office: 0, salary: 1800 });
    }
  }
});
if (removed !== removeN) {
  console.error(`expected ${removeN} removals, got ${removed}`);
  process.exitCode = 1;
}
time("reconcile against full scans", () => {
  const r = w.reconcile();
  console.log(`  ok=${r.ok}, errors=${r.errors.length}`);
  if (!r.ok) {
    console.log(r.errors.slice(0, 5));
    process.exitCode = 1;
  }
});
