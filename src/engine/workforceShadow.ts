// [#321] Stage 3 Phase 1 shadow check: map GameState.people into the columnar Workforce model without mutating the
// game and compare every mapped/id/totals/dictionary field against the reference roster.
import type { GameState } from "./types";
import { teamOf } from "./core";
import type { SkillEncoding, WorkforceDimension } from "./workforce";
import { employerKey, exactSkillsOf, flagsOfPerson, statusOfPerson, workforceFromGame, type WorkforceMapping } from "./workforceAdapter";

const clamp100 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);
export const expectedSkillValue = (value: number, encoding: SkillEncoding): number => {
  const v = clamp100(value);
  return encoding === "byte" ? Math.round(v) : encoding === "float32" ? Math.fround(v) : v;
};

function sameBuckets(a: Map<number, { count: number; salary: number }>, b: Map<number, { count: number; salary: number }>): boolean {
  if (a.size !== b.size) return false;
  for (const [code, bucket] of a) {
    const other = b.get(code);
    if (!other || bucket.count !== other.count || bucket.salary !== other.salary) return false;
  }
  return true;
}

/** Return up to `limit` differences between the reference roster and its columnar mapping (empty when equal). */
export function shadowWorkforceCheck(s: GameState, encoding: SkillEncoding = "float64", limit = 50): string[] {
  const errors: string[] = [];
  const fail = (message: string) => {
    if (errors.length < limit) errors.push(message);
  };
  const m: WorkforceMapping = workforceFromGame(s, undefined, encoding),
    w = m.workforce;
  const rec = w.reconcile();
  if (!rec.ok) for (const e of rec.errors) fail(`reconcile: ${e}`);
  if (w.count !== s.people.length) fail(`count ${w.count} != people ${s.people.length}`);
  const salarySum = s.people.reduce((a, p) => a + p.salary, 0);
  if (w.totalSalary !== salarySum) fail(`totalSalary ${w.totalSalary} != ${salarySum}`);

  const expectedBuckets: Record<WorkforceDimension, Map<number, { count: number; salary: number }>> = {
      role: new Map(),
      team: new Map(),
      office: new Map(),
    },
    expectedEntities = new Map<number, { count: number; salary: number }>(),
    fallbackOffice = s.hq ?? s.offices?.[0]?.id ?? "";
  const bump = (map: Map<number, { count: number; salary: number }>, code: number, salary: number) => {
    const b = map.get(code);
    if (b) {
      b.count++;
      b.salary += salary;
    } else map.set(code, { count: 1, salary });
  };

  for (const p of s.people) {
    const row = m.rowById.get(p.id),
      role = m.roles.code(p.role),
      team = m.teams.code(teamOf(s, p.id)?.id ?? ""),
      office = m.offices.code(p.office ?? fallbackOffice),
      entity = m.entities.code(employerKey(s, p)),
      status = statusOfPerson(s, p),
      flags = flagsOfPerson(s, p);
    bump(expectedBuckets.role, role, p.salary);
    bump(expectedBuckets.team, team, p.salary);
    bump(expectedBuckets.office, office, p.salary);
    bump(expectedEntities, entity, p.salary);
    if (row === undefined) {
      fail(`${p.id}: missing row`);
      continue;
    }
    const ext = w.getExtended(row);
    if (!ext) {
      fail(`${p.id}: missing extended row`);
      continue;
    }
    if (ext.externalId !== p.id) fail(`${p.id}: externalId ${ext.externalId}`);
    if (ext.salary !== p.salary) fail(`${p.id}: salary ${ext.salary} != ${p.salary}`);
    if (ext.role !== role) fail(`${p.id}: role ${ext.role} != ${role}`);
    if (ext.team !== team) fail(`${p.id}: team ${ext.team} != ${team}`);
    if (ext.office !== office) fail(`${p.id}: office ${ext.office} != ${office}`);
    if (ext.entity !== entity) fail(`${p.id}: entity ${ext.entity} != ${entity}`);
    if (ext.status !== status) fail(`${p.id}: status ${ext.status} != ${status}`);
    if (ext.flags !== flags) fail(`${p.id}: flags ${ext.flags} != ${flags}`);
    if (ext.morale !== p.morale) fail(`${p.id}: morale ${ext.morale} != ${p.morale}`);
    const wantSkills = exactSkillsOf(p);
    for (let k = 0; k < ext.skills.length; k++) {
      const want = expectedSkillValue(wantSkills[k], encoding);
      if (ext.skills[k] !== want) {
        fail(`${p.id}: skill[${k}] ${ext.skills[k]} != ${want}`);
        break;
      }
    }
    for (let k = 0; k < ext.familySkills.length; k++) {
      const want = expectedSkillValue(p.sk[k], encoding);
      if (ext.familySkills[k] !== want) {
        fail(`${p.id}: familySkill[${k}] ${ext.familySkills[k]} != ${want}`);
        break;
      }
    }
  }
  for (const dim of ["role", "team", "office"] as const)
    if (!sameBuckets(w.buckets(dim), expectedBuckets[dim])) fail(`${dim} buckets differ`);
  if (!sameBuckets(w.entityBuckets(), expectedEntities)) fail("entity buckets differ");
  return errors;
}

export class ShadowWorkforceMonitor {
  checks = 0;
  checkedRows = 0;
  errorCount = 0;
  samples: string[] = [];
  constructor(readonly encoding: SkillEncoding = "float64") {}
  check(s: GameState): string[] {
    const errors = shadowWorkforceCheck(s, this.encoding);
    this.checks++;
    this.checkedRows += s.people.length;
    if (errors.length) {
      this.errorCount += errors.length;
      for (const e of errors) if (this.samples.length < 20) this.samples.push(e);
    }
    return errors;
  }
  summary(): string {
    return `shadow workforce ${this.encoding}: ${this.checks} checks, ${this.checkedRows} rows checked, errors ${this.errorCount}`;
  }
}
