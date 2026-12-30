// [#321] Stage 3 Phase 2 feature flag: column-backed team payroll must be bit-identical to the object path.
import { act, tick } from "../testPlay";
import { afterEach, describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";
import { deserialize, newGame, serialize } from "./index";
import { FEATURES } from "./features";
import { registerNow } from "./incorporation";
import { teamPayroll, proposeBudget } from "./budget";
import { planOrg } from "./orgs";
import {
  columnTeamCapacity,
  columnTeamPayroll,
  workforceMappingFor,
  workforceTeamPayroll,
  workforceTeamCapacity,
} from "./workforceCutover";
import type { Team } from "./types";

const referenceCapacity = (s: ReturnType<typeof fixture>, t: Team) =>
  Math.max(
    0.3,
    t.members
      .map((id) => s.people.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p)
      .reduce((a, p) => a + Math.min(1.15, Math.max(0.3, p.morale / 75)), 0),
  );

afterEach(() => {
  FEATURES.workforceCutover = false;
});

describe("[#321] workforce Phase 2 cutover flag", () => {
  it("keeps teamPayroll and proposeBudget bit-identical with the flag off or on", () => {
    const s = fixture(120),
      teams = s.teams.map((t) => t.id),
      reference = teams.map((id) => teamPayroll(s, id));
    expect(reference.some((v) => v > 0)).toBe(true);
    expect(FEATURES.workforceCutover).toBe(false);
    FEATURES.workforceCutover = true;
    for (let i = 0; i < teams.length; i++) expect(teamPayroll(s, teams[i])).toBe(reference[i]);
    expect(teamPayroll(s, "missing-team")).toBe(0);
    const mapping = workforceMappingFor(s);
    for (let i = 0; i < teams.length; i++) expect(workforceTeamPayroll(s, mapping, teams[i])).toBe(reference[i]);
    expect(columnTeamPayroll(s, teams[0])).toBe(reference[0]);

    // Both paths draft the same budget for the year.
    s.day = 4;
    const off = proposeBudget(s);
    FEATURES.workforceCutover = true;
    const on = proposeBudget(s);
    expect(on).toEqual(off);
  });

  it("tracks salary changes, hires, moves and departures exactly", () => {
    const s = fixture(60);
    const t0 = s.teams[0],
      t1 = s.teams[1];
    s.people[2].salary += 350;
    s.people[3].notice = s.day + 10;
    const moved = s.people[4];
    t0.members = t0.members.filter((id) => id !== moved.id);
    t1.members.push(moved.id);
    const beforeOff = [teamPayroll(s, t0.id), teamPayroll(s, t1.id)];
    FEATURES.workforceCutover = true;
    expect([teamPayroll(s, t0.id), teamPayroll(s, t1.id)]).toEqual(beforeOff);
    // Old-save reload with flag on also matches.
    const loaded = deserialize(serialize(s));
    expect(teamPayroll(loaded, t0.id)).toBe(beforeOff[0]);
    expect(teamPayroll(loaded, t1.id)).toBe(beforeOff[1]);

    // Mirror add/remove in place: hire appends a row; departure removes it without disturbing counters.
    const extra = { ...s.people[2], id: "extra-mirror-row", name: "Extra Person", founder: false, salary: 2222, morale: 70 };
    s.people.push(extra);
    t1.members.push(extra.id);
    FEATURES.workforceCutover = false;
    const addedOff = [teamPayroll(s, t0.id), teamPayroll(s, t1.id)];
    FEATURES.workforceCutover = true;
    expect([teamPayroll(s, t0.id), teamPayroll(s, t1.id)]).toEqual(addedOff);
    expect([columnTeamCapacity(s, t0), columnTeamCapacity(s, t1)]).toEqual([referenceCapacity(s, t0), referenceCapacity(s, t1)]);
    s.people = s.people.filter((p) => p.id !== extra.id);
    t1.members = t1.members.filter((id) => id !== extra.id);
    FEATURES.workforceCutover = false;
    const removedOff = [teamPayroll(s, t0.id), teamPayroll(s, t1.id)];
    FEATURES.workforceCutover = true;
    expect([teamPayroll(s, t0.id), teamPayroll(s, t1.id)]).toEqual(removedOff);
    expect([columnTeamCapacity(s, t0), columnTeamCapacity(s, t1)]).toEqual([referenceCapacity(s, t0), referenceCapacity(s, t1)]);
  });

  it("works before company registration (founder salary counted once) and on a save/reload", () => {
    const s = newGame(77, "mad", "PreCo", 2012);
    const before = teamPayroll(s, "t0");
    FEATURES.workforceCutover = true;
    expect(teamPayroll(s, "t0")).toBe(before);
    expect(before).toBe(0); // founder has salary 0 before registration in a fresh game
    s.people[0].salary = 1500;
    expect(teamPayroll(s, "t0")).toBe(1500);
    const beforeOff = teamPayroll(s, "t0");
    FEATURES.workforceCutover = false;
    expect(teamPayroll(s, "t0")).toBe(beforeOff);
  });

  it("keeps team capacity and organization plans bit-identical with the flag off or on", () => {
    const s = fixture(80);
    const orgs = s.orgs ?? [];
    expect(orgs.length).toBeGreaterThan(0);
    s.people[2].morale = 91.23456789;
    s.people[3].morale = 12.5;
    const mapping = workforceMappingFor(s),
      refOff = orgs.map((o) => [...planOrg(s, o)]);
    for (const t of s.teams) {
      const ref = referenceCapacity(s, t);
      expect(workforceTeamCapacity(mapping, t)).toBe(ref);
      expect(columnTeamCapacity(s, t)).toBe(ref);
    }
    FEATURES.workforceCutover = true;
    for (const t of s.teams) expect(columnTeamCapacity(s, t)).toBe(referenceCapacity(s, t));
    orgs.forEach((o, i) => expect([...planOrg(s, o)]).toEqual(refOff[i]));
    // Reordering team members keeps the same member-order sum and matches the reference.
    const team = s.teams[0];
    team.members = [...team.members].reverse();
    const ref = referenceCapacity(s, team);
    expect(columnTeamCapacity(s, team)).toBe(ref);
    expect(workforceTeamCapacity(workforceMappingFor(s), team)).toBe(ref);
    // Saved/loaded state behaves identically.
    const loaded = deserialize(serialize(s));
    expect(columnTeamCapacity(loaded, loaded.teams[0])).toBe(referenceCapacity(loaded, loaded.teams[0]));
  });

  it("keeps 10 simulated days identical between flag states", () => {
    const s = fixture(40);
    s.savings += 1000;
    registerNow(s, "CutCo", "llc");
    act(s, { t: "bank" });
    const base = deserialize(serialize(s)),
      a = deserialize(serialize(base)),
      b = deserialize(serialize(base));
    for (let d = 0; d < 10; d++) {
      FEATURES.workforceCutover = false;
      tick(a);
      FEATURES.workforceCutover = true;
      tick(b);
    }
    FEATURES.workforceCutover = false;
    expect(JSON.parse(serialize(b))).toEqual(JSON.parse(serialize(a)));
  });
});
