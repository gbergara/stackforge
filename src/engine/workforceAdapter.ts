// [#321] Stage 3 read-only adapter: map the current GameState roster into the columnar Workforce prototype.
// It does not replace GameState or its save format; it exposes the columns/dictionaries and verifies that lossless
// fields (headcount, payroll, role/team/office/entity, identity, flags, status) reconcile with the reference roster.
// The 13 named skills are stored in the prototype's coarse byte column for now; `skillRoundingMax` reports the loss.
import type { GameState, Person } from "./types";
import { teamOf } from "./core";
import {
  CodeDictionary,
  EMPLOYEE_FLAGS,
  Workforce,
  WORKFORCE_CHUNK,
  WORKFORCE_SKILLS,
  type EmployeeInput,
  type SkillEncoding,
} from "./workforce";
import { engOf, hasEntity, isContractor, workCountry } from "./ledger";
import { SKILL_IDS, skillsOf } from "./data/skills";

export const EMPLOYEE_STATUS = {
  active: 0,
  onLeave: 1,
  onNotice: 2,
} as const;

export interface WorkforceMapping {
  workforce: Workforce;
  roles: CodeDictionary;
  teams: CodeDictionary;
  offices: CodeDictionary;
  entities: CodeDictionary;
  rowById: Map<string, number>;
  /** Largest absolute difference between an exact named skill and its stored value. */
  skillRoundingMax: number;
  /** Employees with at least one named skill changed by byte/float32 rounding. */
  skillRoundingRows: number;
  /** Largest absolute difference between an exact family skill and its stored value. */
  familyRoundingMax: number;
  /** Employees with at least one family skill changed by rounding. */
  familyRoundingRows: number;
}

const isOnLeave = (s: GameState, p: Person) => p.service != null || p.sick > 0 || (!!p.vac && p.vac.from <= s.day && s.day <= p.vac.to);

/** Legal employer / engagement bucket: direct entity by country, EOR provider or contractor/freelancer. */
export function employerKey(s: GameState, p: Person): string {
  const eng = engOf(s, p),
    cc = workCountry(s, p);
  if (eng === "employee") return hasEntity(s, cc) ? `entity:${cc}` : `no-entity:${cc}`;
  if (eng === "eor") return `eor:${p.eor ?? cc}`;
  return `${eng}:${cc}`;
}

export function statusOfPerson(s: GameState, p: Person): number {
  if (p.notice != null) return EMPLOYEE_STATUS.onNotice;
  if (isOnLeave(s, p)) return EMPLOYEE_STATUS.onLeave;
  return EMPLOYEE_STATUS.active;
}

export function flagsOfPerson(s: GameState, p: Person): number {
  let flags = 0;
  if (p.founder) flags |= EMPLOYEE_FLAGS.founder;
  if (p.track === "mgr") flags |= EMPLOYEE_FLAGS.manager;
  if (p.notice != null) flags |= EMPLOYEE_FLAGS.onNotice;
  if (isOnLeave(s, p)) flags |= EMPLOYEE_FLAGS.onLeave;
  if (p.mode === "remote") flags |= EMPLOYEE_FLAGS.remote;
  if (isContractor(s, p) || ["contractor", "freelance"].includes(engOf(s, p))) flags |= EMPLOYEE_FLAGS.contractor;
  if (engOf(s, p) === "eor") flags |= EMPLOYEE_FLAGS.eor;
  return flags;
}

/** Exact 13 named skills in SKILL_IDS order (before the prototype's byte rounding). */
export function exactSkillsOf(p: Person): number[] {
  const sx = skillsOf(p);
  return SKILL_IDS.map((k) => sx[k]);
}

export function workforceFromGame(s: GameState, chunkSize?: number, skillEncoding: SkillEncoding = "byte"): WorkforceMapping {
  const workforce = new Workforce(chunkSize ?? WORKFORCE_CHUNK, { skillEncoding }),
    roles = new CodeDictionary(),
    teams = new CodeDictionary(),
    offices = new CodeDictionary(),
    entities = new CodeDictionary(),
    rowById = new Map<string, number>();
  let skillRoundingMax = 0,
    skillRoundingRows = 0,
    familyRoundingMax = 0,
    familyRoundingRows = 0;
  const fallbackOffice = s.hq ?? s.offices?.[0]?.id ?? "";
  for (const p of s.people) {
    if (!Number.isSafeInteger(p.salary) || p.salary < 0) throw new Error(`Person ${p.id} has a non-integer salary: ${p.salary}`);
    const exact = exactSkillsOf(p),
      team = teamOf(s, p.id)?.id ?? "",
      office = p.office ?? fallbackOffice,
      input: EmployeeInput = {
        role: roles.code(p.role),
        team: teams.code(team),
        office: offices.code(office),
        entity: entities.code(employerKey(s, p)),
        salary: p.salary,
        status: statusOfPerson(s, p),
        flags: flagsOfPerson(s, p),
        externalId: p.id,
        skills: exact,
        familySkills: p.sk,
        morale: p.morale,
      };
    const row = workforce.add(input),
      ext = workforce.getExtended(row)!,
      stored = ext.skills;
    rowById.set(p.id, row);
    let rounded = false;
    for (let k = 0; k < WORKFORCE_SKILLS; k++) {
      const diff = Math.abs(stored[k] - exact[k]);
      if (diff > skillRoundingMax) skillRoundingMax = diff;
      if (diff > 0) rounded = true;
    }
    if (rounded) skillRoundingRows++;
    let familyRounded = false;
    for (let k = 0; k < 4; k++) {
      const diff = Math.abs(ext.familySkills[k] - p.sk[k]);
      if (diff > familyRoundingMax) familyRoundingMax = diff;
      if (diff > 0) familyRounded = true;
    }
    if (familyRounded) familyRoundingRows++;
  }
  return {
    workforce,
    roles,
    teams,
    offices,
    entities,
    rowById,
    skillRoundingMax,
    skillRoundingRows,
    familyRoundingMax,
    familyRoundingRows,
  };
}
