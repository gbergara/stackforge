// [#321] Stage 3 Phase 2 cutover benchmark: roster scan vs column-backed team payroll (flag off/on + prebuilt mapping).
// Usage: npx vite-node scripts/workforceCutoverBench.ts [people=1000]
import { fixture } from "./perfFixture";
import { teamPayroll } from "../src/engine/budget";
import { FEATURES } from "../src/engine/features";
import { planOrg, teamLoads } from "../src/engine/orgs";
import { workforceMappingFor, workforceTeamCapacity, workforceTeamPayroll } from "../src/engine/workforceCutover";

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
const referenceCapacity = (team: (typeof s.teams)[number]) =>
  Math.max(
    0.3,
    team.members
      .map((id) => s.people.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .reduce((a, p) => a + Math.min(1.15, Math.max(0.3, p.morale / 75)), 0),
  );
const capRef = time(() => s.teams.map(referenceCapacity));
const capCol = time(() => s.teams.map((t) => workforceTeamCapacity(mapping, t)));
const capSame = capRef.value.every((v, i) => v === capCol.value[i]);
FEATURES.workforceCutover = false;
const plansRef = time(() => (s.orgs ?? []).map((o) => planOrg(s, o)));
const loadsRef = time(() => (s.orgs ?? []).map((o) => teamLoads(s, o)));
FEATURES.workforceCutover = true;
const plansOn = time(() => (s.orgs ?? []).map((o) => planOrg(s, o)));
const loadsOn = time(() => (s.orgs ?? []).map((o) => teamLoads(s, o)));
FEATURES.workforceCutover = false;
const planSame = JSON.stringify([...plansRef.value]) === JSON.stringify([...plansOn.value]);
const loadSame = JSON.stringify([...loadsRef.value]) === JSON.stringify([...loadsOn.value]);

console.log(
  JSON.stringify({
    people: s.people.length,
    teams: teams.length,
    exactParity: same,
    referenceMs: ref.ms,
    prebuiltMappingQueryMs: pre.ms,
    mappingBuildMs: map.ms,
    flagOnTeamPayrollMs: on.ms, // builds a mapping per call (pre-mirror-maintenance)
    capacityReferenceMs: capRef.ms,
    capacityPrebuiltQueryMs: capCol.ms,
    capacityExactParity: capSame,
    planOrgReferenceMs: plansRef.ms,
    planOrgFlagOnMs: plansOn.ms,
    planOrgParity: planSame,
    teamLoadsReferenceMs: loadsRef.ms,
    teamLoadsFlagOnMs: loadsOn.ms,
    teamLoadsParity: loadSame,
  }),
);
if (!same || !capSame || !planSame || !loadSame) process.exitCode = 1;
