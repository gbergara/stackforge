// [#321] Stage 3 adapter: mapping the real GameState roster into Workforce columns must reconcile exactly.
import { describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";
import { teamOf } from "./core";
import { EMPLOYEE_FLAGS, WORKFORCE_SKILLS, type WorkforceDimension } from "./workforce";
import { EMPLOYEE_STATUS, employerKey, exactSkillsOf, flagsOfPerson, statusOfPerson, workforceFromGame } from "./workforceAdapter";

const bucketMap = (m: Map<number, { count: number; salary: number }>) => [...m].sort((a, b) => a[0] - b[0]);

describe("[#321] GameState → Workforce adapter", () => {
  it("reconciles headcount, salary, role/team/office/entity buckets and row fields on a 300-person fixture", () => {
    const s = fixture(300);
    const staff = s.people.filter((p) => !p.founder);
    staff[0].notice = s.day + 5;
    staff[1].service = s.day;
    staff[2].sick = 2;
    staff[3].eng = "contractor";
    staff[4].eng = "freelance";
    staff[5].eng = "eor";
    staff[5].cc = "FR";
    staff[5].eor = "Provider";
    staff[6].mode = "remote";
    staff[7].track = "mgr";

    const m = workforceFromGame(s),
      w = m.workforce,
      fallbackOffice = s.hq ?? s.offices?.[0]?.id ?? "";
    expect(w.count).toBe(s.people.length);
    expect(w.totalSalary).toBe(s.people.reduce((a, p) => a + p.salary, 0));
    expect(m.rowById.size).toBe(s.people.length);

    const expected = (dim: WorkforceDimension) => {
      const out = new Map<number, { count: number; salary: number }>();
      for (const p of s.people) {
        const code =
          dim === "role"
            ? m.roles.code(p.role)
            : dim === "team"
              ? m.teams.code(teamOf(s, p.id)?.id ?? "")
              : m.offices.code(p.office ?? fallbackOffice);
        const b = out.get(code) ?? { count: 0, salary: 0 };
        b.count++;
        b.salary += p.salary;
        out.set(code, b);
      }
      return out;
    };
    for (const dim of ["role", "team", "office"] as const) expect(bucketMap(w.buckets(dim))).toEqual(bucketMap(expected(dim)));

    const expectedEntities = new Map<number, { count: number; salary: number }>();
    for (const p of s.people) {
      const code = m.entities.code(employerKey(s, p)),
        b = expectedEntities.get(code) ?? { count: 0, salary: 0 };
      b.count++;
      b.salary += p.salary;
      expectedEntities.set(code, b);
    }
    expect(bucketMap(w.entityBuckets())).toEqual(bucketMap(expectedEntities));
    expect(m.entities.name(w.getExtended(m.rowById.get(staff[5].id)!)!.entity)).toBe("eor:Provider");
    expect(m.entities.name(w.getExtended(m.rowById.get(staff[3].id)!)!.entity)).toMatch(/^contractor:/);
    expect(m.entities.name(w.getExtended(m.rowById.get(staff[4].id)!)!.entity)).toMatch(/^freelance:/);
    expect(m.entities.name(w.getExtended(m.rowById.get(staff[6].id)!)!.entity)).toMatch(/^entity:/);
    expect(w.reconcile()).toEqual({ ok: true, errors: [] });

    let maxDiff = 0,
      roundedRows = 0;
    for (const p of s.people) {
      const row = m.rowById.get(p.id)!,
        ext = w.getExtended(row)!,
        exact = exactSkillsOf(p),
        fallback = p.office ?? fallbackOffice;
      expect(w.rowOfId(p.id)).toBe(row);
      expect(ext.externalId).toBe(p.id);
      expect(ext.salary).toBe(p.salary);
      expect(ext.role).toBe(m.roles.code(p.role));
      expect(ext.team).toBe(m.teams.code(teamOf(s, p.id)?.id ?? ""));
      expect(ext.office).toBe(m.offices.code(fallback));
      expect(ext.status).toBe(statusOfPerson(s, p));
      expect(ext.flags).toBe(flagsOfPerson(s, p));
      expect(m.entities.name(ext.entity)).toBe(employerKey(s, p));
      let rowRounded = false;
      for (let k = 0; k < WORKFORCE_SKILLS; k++) {
        const want = Math.max(0, Math.min(100, Math.round(exact[k]))),
          diff = Math.abs(ext.skills[k] - exact[k]);
        expect(ext.skills[k]).toBe(want);
        if (diff > 0) rowRounded = true;
        maxDiff = Math.max(maxDiff, diff);
      }
      if (rowRounded) roundedRows++;
    }
    expect(m.skillRoundingMax).toBeCloseTo(maxDiff, 12);
    expect(m.skillRoundingRows).toBe(roundedRows);
    expect(m.skillRoundingMax).toBeLessThanOrEqual(0.5);
    expect(m.skillRoundingMax).toBeGreaterThan(0); // byte skills stay visibly lossy until the fidelity decision
    expect(m.familyRoundingMax).toBeLessThanOrEqual(0.5);
    expect(m.familyRoundingRows).toBeGreaterThan(0);

    const founder = w.getExtended(m.rowById.get(s.people.find((p) => p.founder)!.id)!)!;
    expect(founder.flags & EMPLOYEE_FLAGS.founder).toBeTruthy();
    const notice = w.getExtended(m.rowById.get(staff[0].id)!)!;
    expect(notice.status).toBe(EMPLOYEE_STATUS.onNotice);
    expect(notice.flags & EMPLOYEE_FLAGS.onNotice).toBeTruthy();
    const leave = w.getExtended(m.rowById.get(staff[1].id)!)!;
    expect(leave.status).toBe(EMPLOYEE_STATUS.onLeave);
    expect(leave.flags & EMPLOYEE_FLAGS.onLeave).toBeTruthy();
    expect(w.getExtended(m.rowById.get(staff[2].id)!)!.flags & EMPLOYEE_FLAGS.onLeave).toBeTruthy();
    expect(w.getExtended(m.rowById.get(staff[3].id)!)!.flags & EMPLOYEE_FLAGS.contractor).toBeTruthy();
    expect(w.getExtended(m.rowById.get(staff[5].id)!)!.flags & EMPLOYEE_FLAGS.eor).toBeTruthy();
    expect(w.getExtended(m.rowById.get(staff[6].id)!)!.flags & EMPLOYEE_FLAGS.remote).toBeTruthy();
    expect(w.getExtended(m.rowById.get(staff[7].id)!)!.flags & EMPLOYEE_FLAGS.manager).toBeTruthy();
    expect(w.getExtended(m.rowById.get(staff[8].id)!)!.status).toBe(EMPLOYEE_STATUS.active);
  });

  it("can preserve exact fractional skills with float64 encoding", () => {
    const s = fixture(60),
      exact = workforceFromGame(s, undefined, "float64");
    expect(exact.workforce.skillEncoding).toBe("float64");
    expect(exact.skillRoundingMax).toBe(0);
    expect(exact.skillRoundingRows).toBe(0);
    expect(exact.familyRoundingMax).toBe(0);
    expect(exact.familyRoundingRows).toBe(0);
    for (const p of s.people.slice(0, 20)) {
      const got = exact.workforce.getExtended(exact.rowById.get(p.id)!)!;
      expect(got.skills).toEqual(exactSkillsOf(p));
      expect(got.familySkills).toEqual([...p.sk]);
    }
    const f32 = workforceFromGame(s, undefined, "float32");
    expect(f32.skillRoundingMax).toBeLessThanOrEqual(1e-4);
    expect(f32.skillRoundingMax).toBeGreaterThan(0);
    expect(f32.familyRoundingMax).toBeLessThanOrEqual(1e-4);
    expect(f32.familyRoundingMax).toBeGreaterThan(0);
    expect(f32.workforce.approxBytes()).toBeGreaterThan(workforceFromGame(s).workforce.approxBytes());
  });

  it("supports small chunk sizes identically", () => {
    const s = fixture(60);
    const full = workforceFromGame(s),
      small = workforceFromGame(s, 3);
    expect(small.workforce.chunkCount).toBeGreaterThan(full.workforce.chunkCount);
    expect(small.workforce.totalSalary).toBe(full.workforce.totalSalary);
    expect(bucketMap(small.workforce.entityBuckets())).toEqual(bucketMap(full.workforce.entityBuckets()));
    expect(small.workforce.reconcile()).toEqual({ ok: true, errors: [] });
  });
});
