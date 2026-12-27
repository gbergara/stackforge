// [#321] Stage 3 Phase 2 feature-flag cutover: column-backed implementations of routine payroll reads. The flag is
// off by default; when enabled, budget payroll reads rows from a Workforce mapping (roster order = row order) while
// unique exception paths (employer social security / EOR / contractors) stay exact through their existing helpers.
import type { GameState } from "./types";
import { person } from "./core";
import { employerSS } from "./ledger";
import { CodeDictionary, EMPLOYEE_FLAGS, Workforce } from "./workforce";
import type { Team } from "./types";
import type { WorkforceMapping } from "./workforceAdapter";
import { teamOf } from "./core";

interface MirrorRow {
  row: number;
  salary: number;
  morale: number;
  founderFlag: number;
  roleName: string;
  teamName: string;
  officeName: string;
  role: number;
  team: number;
  office: number;
}

/** Incrementally maintained hot-column mirror used only by Phase 2 cutover rule reads (payroll/capacity). */
class WorkforceMirror {
  readonly workforce = new Workforce(4096, { skillEncoding: "float64", indexedDims: ["team"] });
  readonly roles = new CodeDictionary();
  readonly teams = new CodeDictionary();
  readonly offices = new CodeDictionary();
  readonly entities = new CodeDictionary();
  readonly rowById = new Map<string, number>();
  readonly skillRoundingMax = 0;
  readonly skillRoundingRows = 0;
  readonly familyRoundingMax = 0;
  readonly familyRoundingRows = 0;
  private readonly rows = new Map<string, MirrorRow>();

  sync(s: GameState): void {
    const seen = new Set<string>(),
      fallbackOffice = s.hq ?? s.offices?.[0]?.id ?? "";
    for (const p of s.people) {
      seen.add(p.id);
      const roleName = p.role,
        teamName = teamOf(s, p.id)?.id ?? "",
        officeName = p.office ?? fallbackOffice,
        salary = p.salary,
        morale = p.morale,
        founderFlag = p.founder ? EMPLOYEE_FLAGS.founder : 0;
      const cur = this.rows.get(p.id);
      if (!cur) {
        const role = this.roles.code(roleName),
          team = this.teams.code(teamName),
          office = this.offices.code(officeName),
          row = this.workforce.add({
            role,
            team,
            office,
            salary,
            status: 0,
            flags: founderFlag,
            morale,
            externalId: p.id,
          });
        this.rows.set(p.id, { row, salary, morale, founderFlag, roleName, teamName, officeName, role, team, office });
        this.rowById.set(p.id, row);
        continue;
      }
      if (cur.salary !== salary) {
        this.workforce.setSalary(cur.row, salary);
        cur.salary = salary;
      }
      if (cur.morale !== morale) {
        this.workforce.setMorale(cur.row, morale);
        cur.morale = morale;
      }
      if (cur.founderFlag !== founderFlag) {
        this.workforce.setFlags(cur.row, founderFlag);
        cur.founderFlag = founderFlag;
      }
      if (cur.teamName !== teamName) {
        cur.team = this.teams.code(teamName);
        this.workforce.setTeam(cur.row, cur.team);
        cur.teamName = teamName;
      }
      if (cur.roleName !== roleName) {
        cur.role = this.roles.code(roleName);
        this.workforce.setRole(cur.row, cur.role);
        cur.roleName = roleName;
      }
      if (cur.officeName !== officeName) {
        cur.office = this.offices.code(officeName);
        this.workforce.setOffice(cur.row, cur.office);
        cur.officeName = officeName;
      }
    }
    for (const [id, cur] of this.rows) {
      if (seen.has(id)) continue;
      this.workforce.remove(cur.row);
      this.rows.delete(id);
      this.rowById.delete(id);
    }
  }
}

const mirrors = new WeakMap<GameState, WorkforceMirror>();

/** Keep the per-state hot-column mirror fresh, then return it for rule reads. */
export function workforceMappingFor(s: GameState): WorkforceMapping {
  let mirror = mirrors.get(s);
  if (!mirror) {
    mirror = new WorkforceMirror();
    mirrors.set(s, mirror);
  }
  mirror.sync(s);
  return mirror as unknown as WorkforceMapping;
}

/** Exact roster-order team payroll using column salary/founder/team plus the exact per-person employerSS path. */
export function workforceTeamPayroll(s: GameState, mapping: WorkforceMapping, team: string): number {
  const t = s.teams.find((x) => x.id === team);
  if (!t) return 0;
  const w = mapping.workforce,
    teamCode = mapping.teams.code(team),
    // Linked lists move members to the tail on team changes; sort by stable row ID to preserve roster order.
    rows = [...w.members("team", teamCode)].sort((a, b) => a - b);
  let total = 0;
  for (const row of rows) {
    const salary = w.salaryOf(row),
      flags = w.flagsOf(row),
      externalId = w.externalIdOf(row);
    if (salary === undefined || flags === undefined || !externalId) continue;
    const p = person(s, externalId);
    if (!p) continue;
    total += salary * (flags & EMPLOYEE_FLAGS.founder ? 1 : 1 + employerSS(s, p));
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
    const morale = w.moraleOf(row);
    if (morale === undefined) continue;
    sum += Math.min(1.15, Math.max(0.3, morale / 75));
  }
  return Math.max(0.3, sum);
}

/** Feature-flag entry point used by orgs.ts capOf: one mapping build per call. */
export function columnTeamCapacity(s: GameState, team: Team): number {
  return workforceTeamCapacity(workforceMappingFor(s), team);
}
