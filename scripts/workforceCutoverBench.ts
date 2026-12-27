// [#321] Stage 3 Phase 2 cutover benchmark: roster scan vs column-backed team payroll (flag off/on + prebuilt mapping).
// Usage: npx vite-node scripts/workforceCutoverBench.ts [people=1000]
import { fixture } from "./perfFixture";
import { teamPayroll } from "../src/engine/budget";
import { FEATURES } from "../src/engine/features";
import { workforceMappingFor, workforceTeamPayroll } from "../src/engine/workforceCutover";

const people = Number(process.argv[2] ?? 1000);
const s = fixture(people),
  teams = s.teams.map((t) => t.id);
const time = <T>(fn: () => T): { ms: number; value: T } => {
  const t = performance.now();
  const value = fn();
  return { ms: +(performance.now() - t).toFixed(2), value };
};
FEATURES.workforceCutover = false;
const ref = time(() => teams.map((id) => teamPayroll(s, id)));
FEATURES.workforceCutover = true;
const on = time(() => teams.map((id) => teamPayroll(s, id)));
FEATURES.workforceCutover = false;
const map = time(() => workforceMappingFor(s));
const mapping = workforceMappingFor(s);
const pre = time(() => teams.map((id) => workforceTeamPayroll(s, mapping, id)));
const same = ref.value.every((v, i) => v === on.value[i] && v === pre.value[i]);
console.log(
  JSON.stringify({
    people: s.people.length,
    teams: teams.length,
    exactParity: same,
    referenceMs: ref.ms,
    prebuiltMappingQueryMs: pre.ms,
    mappingBuildMs: map.ms,
    flagOnTeamPayrollMs: on.ms, // builds a mapping per call (pre-mirror-maintenance)
  }),
);
if (!same) process.exitCode = 1;
