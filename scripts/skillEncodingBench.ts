// [#321] Stage 3 skill-fidelity benchmark: byte vs float32 vs float64 skill columns.
// Usage: npx vite-node scripts/skillEncodingBench.ts [rows=1000000] [encodings=byte,float32,float64]
import { Workforce, WORKFORCE_FAMILY_SKILLS, WORKFORCE_SKILLS, type SkillEncoding } from "../src/engine/workforce";

const rows = Number(process.argv[2] ?? 1_000_000);
const encodings = (process.argv[3] ?? "byte,float32,float64").split(",") as SkillEncoding[];
const templates = Array.from({ length: 32 }, (_, t) =>
  Array.from({ length: WORKFORCE_SKILLS }, (_, k) => ((t * 997 + k * 131) % 10000) / 100 + 0.123456789),
);
const familyTemplates = Array.from({ length: 32 }, (_, t) =>
  Array.from({ length: WORKFORCE_FAMILY_SKILLS }, (_, k) => ((t * 613 + k * 211) % 10000) / 100 + 0.234567891),
);
for (const skillEncoding of encodings) {
  const w = new Workforce(4096, { skillEncoding });
  const t0 = performance.now();
  for (let i = 0; i < rows; i++)
    w.add({
      role: i % 20,
      team: i % 5000,
      office: i % 200,
      salary: 1500 + (i % 6000),
      status: i % 17 === 0 ? 1 : 0,
      entity: i % 20,
      flags: i % 7,
      skills: templates[i % templates.length],
      familySkills: familyTemplates[i % familyTemplates.length],
    });
  const addMs = performance.now() - t0;
  let checksum = 0;
  const t1 = performance.now();
  for (let i = 0; i < rows; i += 1024) checksum += w.get(i)!.skills.reduce((a, b) => a + b, 0);
  const readMs = performance.now() - t1;
  const sample = w.get(12345)?.skills ?? [];
  console.log(
    JSON.stringify({
      skillEncoding,
      rows,
      addMs: +addMs.toFixed(1),
      readMs: +readMs.toFixed(1),
      columnBytesPerRow: +(w.approxBytes() / rows).toFixed(2),
      totalBytesPerRow: +(w.totalBytes() / rows).toFixed(2),
      columnMB5M: +(((w.approxBytes() / rows) * 5e6) / 1e6).toFixed(1),
      totalMB5M: +(((w.totalBytes() / rows) * 5e6) / 1e6).toFixed(1),
      sampleFirst: +sample[0].toFixed(9),
      checksum: +checksum.toFixed(2),
    }),
  );
}
