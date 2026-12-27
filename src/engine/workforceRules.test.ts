// [#321] Stage 3 grouped routine rules: per-person contribution with rounding/caps, threshold splits, exact
// exception path, incremental updates from Workforce events and policy rebuild/reconciliation.
import { describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";
import { EMPLOYEE_FLAGS, type Workforce, type WorkforceRowSnapshot } from "./workforce";
import { workforceFromGame } from "./workforceAdapter";
import { GroupedRule, type GroupedRuleOptions } from "./workforceRules";

const capacityRule: GroupedRuleOptions = {
  columns: ["team", "role", "status", "flags"],
  flagsMask: EMPLOYEE_FLAGS.founder | EMPLOYEE_FLAGS.manager | EMPLOYEE_FLAGS.onNotice | EMPLOYEE_FLAGS.contractor,
  split: (row) => (row.salary < 2500 ? 0 : row.salary < 4500 ? 1 : 2),
  exception: (row) => row.status !== 0 || (row.flags & EMPLOYEE_FLAGS.founder) !== 0,
  contribution: (row) => {
    const capped = Math.min(2200, row.salary * 0.4),
      rounded = Math.round((capped * (1 + row.skills[0] / 200)) / 10) * 10;
    return rounded;
  },
};

function groupKey(row: WorkforceRowSnapshot, options: GroupedRuleOptions): string {
  const parts = options.columns.map((c) => (c === "flags" ? row.flags & (options.flagsMask ?? 0xffff) : row[c]));
  return `${options.split?.(row) ?? 0}|${parts.join("|")}`;
}

function reference(w: Workforce, options: GroupedRuleOptions) {
  const groups = new Map<string, { count: number; value: number }>(),
    exceptions = new Map<number, number>();
  let total = 0;
  for (let id = 0; id < w.capacityUsed; id++) {
    const row = w.rowSnapshot(id);
    if (!row) continue;
    const value = options.contribution(row);
    total += value;
    if (options.exception?.(row)) {
      exceptions.set(id, value);
      continue;
    }
    const key = groupKey(row, options),
      b = groups.get(key) ?? { count: 0, value: 0 };
    b.count++;
    b.value += value;
    groups.set(key, b);
  }
  return { groups, exceptions, total };
}

describe("[#321] grouped routine rules", () => {
  it("updates incrementally from Workforce changes and reconciles with a per-person reference scan", () => {
    const s = fixture(120),
      mapping = workforceFromGame(s, undefined, "float64"),
      w = mapping.workforce,
      rule = new GroupedRule(w, capacityRule);
    expect(rule.reconcile()).toEqual({ ok: true, errors: [] });
    expect(rule.activeRows).toBe(w.count);
    expect(rule.exceptionCount).toBeGreaterThan(0); // founder plus leave/notice rows
    expect(rule.groupCount).toBeGreaterThan(0);
    const ref0 = reference(w, capacityRule);
    expect(rule.grandTotal).toBe(ref0.total);
    expect(rule.groupsCopy()).toEqual(ref0.groups);
    expect(rule.exceptionsCopy()).toEqual(ref0.exceptions);

    const ids = [...mapping.rowById.values()];
    const target = ids.find((id) => {
      const r = w.rowSnapshot(id)!;
      return r.status === 0 && r.salary <= 2500 && (r.flags & EMPLOYEE_FLAGS.founder) === 0;
    })!;
    const teams = w.buckets("team"),
      newTeamCode = [...teams.keys()].find((code) => code !== w.rowSnapshot(target)!.team)!;
    const before = rule.groupsCopy();
    expect(w.setSalary(target, 5200)).toBeGreaterThan(0); // crosses both salary split thresholds
    w.setTeam(target, newTeamCode);
    w.setRole(target, (w.rowSnapshot(target)!.role + 1) % Math.max(2, mapping.roles.size));
    w.setEntity(target, (w.rowSnapshot(target)!.entity + 1) % Math.max(2, mapping.entities.size));
    w.setFlags(target, w.rowSnapshot(target)!.flags | EMPLOYEE_FLAGS.onNotice);
    w.setStatus(target, 2);
    expect(rule.reconcile()).toEqual({ ok: true, errors: [] });
    expect(rule.exceptionsCopy().get(target)).toBe(capacityRule.contribution(w.rowSnapshot(target)!));
    expect(rule.groupsCopy()).not.toEqual(before);

    // A new hire and a departure keep both group and exception paths consistent.
    const added = w.add({
      role: 0,
      team: newTeamCode,
      office: 0,
      entity: 0,
      salary: 3100,
      status: 0,
      flags: EMPLOYEE_FLAGS.remote,
      externalId: "new-hire",
      skills: [77.5, 30, 40, 50, 0, 0, 0, 20, 10, 0, 0, 0, 0],
    });
    expect(rule.reconcile()).toEqual({ ok: true, errors: [] });
    expect(w.remove(ids[2])).toBe(true);
    expect(w.setSalary(added, 1800)).toBe(-1300);
    expect(rule.reconcile()).toEqual({ ok: true, errors: [] });
    const ref = reference(w, capacityRule);
    expect(rule.groupsCopy()).toEqual(ref.groups);
    expect(rule.exceptionsCopy()).toEqual(ref.exceptions);
    expect(rule.grandTotal).toBe(ref.total);
  });

  it("rebuilds on policy changes and stops updating after dispose", () => {
    const s = fixture(60),
      mapping = workforceFromGame(s, undefined, "float64"),
      w = mapping.workforce,
      rule = new GroupedRule(w, capacityRule);
    const nextRule: GroupedRuleOptions = {
      columns: ["entity", "status"],
      exception: (row) => (row.flags & EMPLOYEE_FLAGS.founder) !== 0,
      contribution: (row) => Math.max(0, Math.round((row.salary * Math.min(1, 0.5 + row.skills[7] / 200)) / 50) * 50),
    };
    rule.setPolicy(nextRule);
    expect(rule.reconcile()).toEqual({ ok: true, errors: [] });
    const ref = reference(w, nextRule);
    expect(rule.grandTotal).toBe(ref.total);
    expect(rule.groupsCopy()).toEqual(ref.groups);
    expect(rule.exceptionsCopy()).toEqual(ref.exceptions);

    rule.dispose();
    const frozen = rule.grandTotal;
    const id = [...mapping.rowById.values()][0];
    w.setSalary(id, w.rowSnapshot(id)!.salary + 1000);
    expect(rule.grandTotal).toBe(frozen);
    expect(w.reconcile()).toEqual({ ok: true, errors: [] });
  });

  it("emits ordered add/remove/update change events with previous and next snapshots", () => {
    const s = fixture(10),
      w = workforceFromGame(s, 3, "float64").workforce,
      seen: string[] = [];
    const unsubscribe = w.subscribe((c) => {
      if (c.kind === "add") seen.push(`add:${c.id}:${c.next.externalId}:${c.next.skills[0]}`);
      else if (c.kind === "remove") seen.push(`remove:${c.id}:${c.prev.salary}`);
      else seen.push(`update:${c.id}:${c.prev.salary}->${c.next.salary}:${c.prev.team}->${c.next.team}`);
    });
    const id = w.add({ role: 1, team: 2, office: 0, salary: 1000, externalId: "x", skills: [12.345, 0] });
    w.setSalary(id, 2000);
    w.setTeam(id, 3);
    w.remove(id);
    expect(seen).toHaveLength(4);
    expect(seen[0]).toBe(`add:${id}:x:12.345`);
    expect(seen[1]).toBe(`update:${id}:1000->2000:2->2`);
    expect(seen[2]).toBe(`update:${id}:2000->2000:2->3`);
    expect(seen[3]).toBe(`remove:${id}:2000`);
    unsubscribe();
    w.add({ role: 0, team: 0, office: 0, salary: 500 });
    expect(seen).toHaveLength(4);
  });
});
