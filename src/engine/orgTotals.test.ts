// [#321] Stage 3 org totals: incremental delta propagation up root → organization → team trees and rebuilds.
import { describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";
import { teamOf } from "./core";
import { ORG_ROOT, OrgTotals, orgTreeFromGame, teamNodeId } from "./orgTotals";
import { workforceFromGame } from "./workforceAdapter";

describe("[#321] incremental org tree totals", () => {
  it("propagates own-value deltas to ancestors and reconciles against a fresh bottom-up sum", () => {
    const tree = new OrgTotals([
      { id: "root", parent: null },
      { id: "eng", parent: "root" },
      { id: "sales", parent: "root" },
      { id: "teamA", parent: "eng" },
      { id: "teamB", parent: "eng" },
      { id: "teamC", parent: "sales" },
    ]);
    tree.addDelta("teamA", { count: 2, payroll: 5000, capacity: 15, work: 12 });
    tree.addDelta("teamB", { count: 1, payroll: 3000, capacity: 8, work: 5 });
    tree.addDelta("teamC", { count: 3, payroll: 9000, capacity: 21, work: 20 });
    expect(tree.totalsOf("eng")).toEqual({ count: 3, payroll: 8000, capacity: 23, work: 17 });
    expect(tree.totalsOf("sales")).toEqual({ count: 3, payroll: 9000, capacity: 21, work: 20 });
    expect(tree.totalsOf("root")).toEqual({ count: 6, payroll: 17000, capacity: 44, work: 37 });
    expect(tree.reconcile()).toEqual({ ok: true, errors: [] });

    // setOwn replaces values (including decreases) and propagates only the difference.
    tree.setOwn("teamA", { count: 1, payroll: 2000, capacity: 5, work: 2 });
    expect(tree.totalsOf("eng")).toEqual({ count: 2, payroll: 5000, capacity: 13, work: 7 });
    expect(tree.totalsOf("root")).toEqual({ count: 5, payroll: 14000, capacity: 34, work: 27 });
    tree.addDelta("teamB", { count: -1, payroll: -3000, capacity: -8, work: -5 });
    expect(tree.totalsOf("eng")).toEqual({ count: 1, payroll: 2000, capacity: 5, work: 2 });
    expect(tree.ownOf("eng")).toEqual({ count: 0, payroll: 0, capacity: 0, work: 0 });
    expect(tree.reconcile()).toEqual({ ok: true, errors: [] });
  });

  it("rebuilds totals after reparenting and rejects cycles", () => {
    const tree = new OrgTotals([
      { id: "root", parent: null },
      { id: "eng", parent: "root" },
      { id: "sales", parent: "root" },
      { id: "teamA", parent: "eng" },
      { id: "teamB", parent: "eng" },
      { id: "teamC", parent: "sales" },
    ]);
    tree.setOwn("teamA", { count: 2, payroll: 4000, capacity: 10, work: 10 });
    tree.setOwn("teamB", { count: 3, payroll: 6000, capacity: 20, work: 20 });
    tree.setOwn("teamC", { count: 4, payroll: 8000, capacity: 30, work: 30 });
    tree.setOwn("eng", { count: 1, payroll: 9000, capacity: 5, work: 4 });
    expect(tree.totalsOf("root")).toEqual({ count: 10, payroll: 27000, capacity: 65, work: 64 });

    // Global hierarchy change: move teamB under sales; eng's own value and all ancestors rebuild.
    tree.setParent("teamB", "sales");
    expect(tree.totalsOf("eng")).toEqual({ count: 3, payroll: 13000, capacity: 15, work: 14 });
    expect(tree.totalsOf("sales")).toEqual({ count: 7, payroll: 14000, capacity: 50, work: 50 });
    expect(tree.totalsOf("root")).toEqual({ count: 10, payroll: 27000, capacity: 65, work: 64 });
    expect(tree.reconcile()).toEqual({ ok: true, errors: [] });
    expect(() => tree.setParent("eng", "teamA")).toThrow(/cycle/);
    expect(() => tree.setParent("root", "teamA")).toThrow(/cycle/);
    tree.setParent("eng", null);
    expect(tree.totalsOf("eng")).toEqual({ count: 3, payroll: 13000, capacity: 15, work: 14 });
    expect(tree.totalsOf("root")).toEqual({ count: 7, payroll: 14000, capacity: 50, work: 50 });
    expect(tree.reconcile()).toEqual({ ok: true, errors: [] });
  });

  it("builds the real GameState org → team tree and reconciles against direct roster scans", () => {
    const s = fixture(300),
      m = workforceFromGame(s),
      { tree } = orgTreeFromGame(s, m);
    expect(tree.reconcile()).toEqual({ ok: true, errors: [] });
    expect(tree.totalsOf(ORG_ROOT)).toMatchObject({
      count: s.people.length,
      payroll: s.people.reduce((a, p) => a + p.salary, 0),
    });
    const byOrg = new Map<string, { count: number; payroll: number }>(),
      byTeam = new Map<string, { count: number; payroll: number }>();
    for (const p of s.people) {
      const team = teamOf(s, p.id)?.id ?? "",
        org = (s.orgs ?? []).find((o) => o.teams.includes(team))?.id ?? ORG_ROOT;
      const o = byOrg.get(org) ?? { count: 0, payroll: 0 };
      o.count++;
      o.payroll += p.salary;
      byOrg.set(org, o);
      const t = byTeam.get(team) ?? { count: 0, payroll: 0 };
      t.count++;
      t.payroll += p.salary;
      byTeam.set(team, t);
      expect(tree.totalsOf(teamNodeId(team))).toBeDefined();
    }
    for (const [org, want] of byOrg) expect(tree.totalsOf(org)).toMatchObject(want);
    for (const [team, want] of byTeam) expect(tree.totalsOf(teamNodeId(team))).toMatchObject(want);
    expect((s.orgs ?? []).length).toBeGreaterThan(0);
  });
});
