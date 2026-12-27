// [#321] Stage 3 Phase 2 feature-flag cutover: column-backed implementations of routine payroll reads. The flag is
// off by default; when enabled, budget payroll reads rows from a Workforce mapping (roster order = row order) while
// unique exception paths (employer social security / EOR / contractors) stay exact through their existing helpers.
import type { GameState } from "./types";
import { person } from "./core";
import { employerSS } from "./ledger";
import { EMPLOYEE_FLAGS } from "./workforce";
import type { Team } from "./types";
import { workforceFromGame, type WorkforceMapping } from "./workforceAdapter";

export function workforceMappingFor(s: GameState): WorkforceMapping {
  return workforceFromGame(s, undefined, "float64");
}

/** Exact roster-order team payroll using column salary/founder/team plus the exact per-person employerSS path. */
export function workforceTeamPayroll(s: GameState, mapping: WorkforceMapping, team: string): number {
  const t = s.teams.find((x) => x.id === team);
  if (!t) return 0;
  const w = mapping.workforce,
    teamCode = mapping.teams.code(team);
  let total = 0;
  for (const row of w.members("team", teamCode)) {
    const snap = w.rowSnapshot(row);
    if (!snap) continue;
    const p = snap.externalId ? person(s, snap.externalId) : undefined;
    if (!p) continue;
    total += snap.salary * (snap.flags & EMPLOYEE_FLAGS.founder ? 1 : 1 + employerSS(s, p));
  }
  return total;
}

/** Feature-flag entry point used by budget.ts: one mapping build per call, exact parity with the object path. */
export function columnTeamPayroll(s: GameState, team: string): number {
  return workforceTeamPayroll(s, workforceMappingFor(s), team);
}

/** Exact team capacity using column morale values in the team's member order (the same order as orgs.ts capOf). */
export function workforceTeamCapacity(mapping: WorkforceMapping, team: Team): number {
  const w = mapping.workforce;
  let sum = 0;
  for (const id of team.members) {
    const row = w.rowOfId(id);
    if (row === undefined) continue;
    const rowSnapshot = w.rowSnapshot(row);
    if (!rowSnapshot) continue;
    sum += Math.min(1.15, Math.max(0.3, rowSnapshot.morale / 75));
  }
  return Math.max(0.3, sum);
}

/** Feature-flag entry point used by orgs.ts capOf: one mapping build per call. */
export function columnTeamCapacity(s: GameState, team: Team): number {
  return workforceTeamCapacity(workforceMappingFor(s), team);
}
