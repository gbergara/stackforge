// [#321] Stage 3 incremental totals over an org/team/entity tree. Leaves hold their own counters; updates
// propagate deltas up the parent chain in O(depth), and hierarchy/policy changes rebuild from the leaves.
// Pure engine prototype: not wired into GameState.
import type { GameState } from "./types";
import type { WorkforceMapping } from "./workforceAdapter";

export interface OrgMetrics {
  count: number;
  payroll: number;
  capacity: number;
  work: number;
}

export interface OrgNode {
  id: string;
  parent?: string | null;
}

export const zeroOrgMetrics = (): OrgMetrics => ({ count: 0, payroll: 0, capacity: 0, work: 0 });
const copyMetrics = (m: OrgMetrics): OrgMetrics => ({ count: m.count, payroll: m.payroll, capacity: m.capacity, work: m.work });

export class OrgTotals {
  private readonly parent = new Map<string, string | null>();
  private readonly children = new Map<string, Set<string>>();
  private readonly own = new Map<string, OrgMetrics>();
  private readonly totals = new Map<string, OrgMetrics>();

  constructor(nodes: readonly OrgNode[] = []) {
    for (const node of nodes) this.insertNode(node.id, node.parent ?? null);
    this.rebuild();
  }

  get size(): number {
    return this.parent.size;
  }

  has(id: string): boolean {
    return this.parent.has(id);
  }

  parentOf(id: string): string | null | undefined {
    return this.parent.get(id);
  }

  addNode(id: string, parent: string | null = null): void {
    this.insertNode(id, parent);
    this.own.set(id, zeroOrgMetrics());
    this.totals.set(id, zeroOrgMetrics());
  }

  /** Move a subtree to another parent and rebuild totals (used when the org tree or policy mapping changes). */
  setParent(id: string, parent: string | null): void {
    if (!this.parent.has(id)) throw new Error(`Unknown org node: ${id}`);
    if (parent !== null && !this.parent.has(parent)) throw new Error(`Unknown parent node: ${parent}`);
    const old = this.parent.get(id) ?? null;
    if (old === parent) return;
    if (parent !== null) {
      // Reject cycles before changing anything.
      for (let cur: string | null = parent; cur !== null; cur = this.parent.get(cur) ?? null)
        if (cur === id) throw new Error(`Moving ${id} under ${parent} creates a cycle`);
      if (old !== null) this.children.get(old)?.delete(id);
      this.children.get(parent)?.add(id);
    } else if (old !== null) this.children.get(old)?.delete(id);
    this.parent.set(id, parent);
    this.rebuild();
  }

  /** Replace a node's own values and propagate only the changed delta to its ancestors. */
  setOwn(id: string, next: Partial<OrgMetrics>): void {
    const cur = this.own.get(id);
    if (!cur) throw new Error(`Unknown org node: ${id}`);
    const target: OrgMetrics = {
      count: next.count ?? cur.count,
      payroll: next.payroll ?? cur.payroll,
      capacity: next.capacity ?? cur.capacity,
      work: next.work ?? cur.work,
    };
    for (const key of ["count", "payroll", "capacity", "work"] as const)
      if (!Number.isFinite(target[key])) throw new Error(`Invalid ${key} for ${id}`);
    const delta: Partial<OrgMetrics> = {};
    for (const key of ["count", "payroll", "capacity", "work"] as const) {
      const d = target[key] - cur[key];
      if (d !== 0) delta[key] = d;
    }
    this.own.set(id, target);
    this.propagate(id, delta);
  }

  /** Add a delta to a leaf/node's own values and propagate it up to the root. */
  addDelta(id: string, delta: Partial<OrgMetrics>): void {
    const cur = this.own.get(id);
    if (!cur) throw new Error(`Unknown org node: ${id}`);
    const next: OrgMetrics = {
      count: cur.count + (delta.count ?? 0),
      payroll: cur.payroll + (delta.payroll ?? 0),
      capacity: cur.capacity + (delta.capacity ?? 0),
      work: cur.work + (delta.work ?? 0),
    };
    this.setOwn(id, next);
  }

  /** Node's own values (before children). */
  ownOf(id: string): OrgMetrics | undefined {
    const m = this.own.get(id);
    return m ? copyMetrics(m) : undefined;
  }

  /** Subtree totals including descendants. */
  totalsOf(id: string): OrgMetrics | undefined {
    const m = this.totals.get(id);
    return m ? copyMetrics(m) : undefined;
  }

  /** Recompute all subtree totals from own values bottom-up. */
  rebuild(): void {
    this.totals.clear();
    for (const [id, m] of this.own) this.totals.set(id, copyMetrics(m));
    const depths = this.depths();
    const ids = [...depths.keys()].sort((a, b) => depths.get(b)! - depths.get(a)!);
    for (const id of ids) {
      const parent = this.parent.get(id) ?? null;
      if (parent === null) continue;
      const child = this.totals.get(id)!,
        up = this.totals.get(parent)!;
      up.count += child.count;
      up.payroll += child.payroll;
      up.capacity += child.capacity;
      up.work += child.work;
    }
  }

  /** Verify every subtree total against a fresh bottom-up sum from own values and a valid tree. */
  reconcile(): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    let depths: Map<string, number>;
    try {
      depths = this.depths();
    } catch (e) {
      return { ok: false, errors: [String((e as Error)?.message ?? e)] };
    }
    const expected = new Map<string, OrgMetrics>();
    for (const [id, m] of this.own) expected.set(id, copyMetrics(m));
    const ids = [...depths.keys()].sort((a, b) => depths.get(b)! - depths.get(a)!);
    for (const id of ids) {
      const parent = this.parent.get(id) ?? null;
      if (parent === null) continue;
      const child = expected.get(id)!,
        up = expected.get(parent)!;
      up.count += child.count;
      up.payroll += child.payroll;
      up.capacity += child.capacity;
      up.work += child.work;
    }
    for (const [id, want] of expected) {
      const got = this.totals.get(id);
      if (!got) {
        errors.push(`${id}: missing totals`);
        continue;
      }
      for (const key of ["count", "payroll", "capacity", "work"] as const) {
        if (Math.abs(got[key] - want[key]) > 1e-9) errors.push(`${id}.${key} ${got[key]} != ${want[key]} (oracle)`);
      }
    }
    for (const id of this.totals.keys()) if (!this.parent.has(id)) errors.push(`${id}: stale totals row`);
    return { ok: errors.length === 0, errors };
  }

  private insertNode(id: string, parent: string | null): void {
    if (!id) throw new Error("Org node id must not be empty");
    if (this.parent.has(id)) throw new Error(`Duplicate org node: ${id}`);
    if (parent !== null && !this.parent.has(parent)) throw new Error(`Unknown parent node: ${parent}`);
    this.parent.set(id, parent);
    this.children.set(id, new Set());
    if (parent !== null) this.children.get(parent)!.add(id);
    if (!this.own.has(id)) this.own.set(id, zeroOrgMetrics());
    if (!this.totals.has(id)) this.totals.set(id, zeroOrgMetrics());
  }

  private propagate(id: string, delta: Partial<OrgMetrics>): void {
    const keys = ["count", "payroll", "capacity", "work"] as const;
    let cur: string | null = id;
    const seen = new Set<string>();
    while (cur !== null) {
      if (seen.has(cur)) throw new Error(`Cycle in org tree at ${cur}`);
      seen.add(cur);
      const t = this.totals.get(cur);
      if (!t) throw new Error(`Missing totals row for ${cur}`);
      for (const key of keys) if (delta[key]) t[key] += delta[key]!;
      cur = this.parent.get(cur) ?? null;
    }
  }

  private depths(): Map<string, number> {
    const out = new Map<string, number>();
    for (const id of this.parent.keys()) {
      let depth = 0;
      const seen = new Set<string>();
      let cur: string | null = id;
      while (cur !== null) {
        if (seen.has(cur)) throw new Error(`Cycle in org tree at ${cur}`);
        seen.add(cur);
        depth++;
        cur = this.parent.get(cur) ?? null;
      }
      out.set(id, depth);
    }
    return out;
  }
}

export const ORG_ROOT = "__company__";
export const teamNodeId = (team: string) => `team:${team}`;

/**
 * Build the company tree from the current GameState orgs and team buckets in the Workforce adapter:
 * root → organization → team, with team counts/payroll as leaf own values.
 */
export function orgTreeFromGame(
  s: GameState,
  mapping: WorkforceMapping,
): {
  tree: OrgTotals;
  teamNode: (teamId: string) => string;
  orgNode: (orgId: string) => string;
} {
  const nodes: OrgNode[] = [{ id: ORG_ROOT, parent: null }],
    orgIds = new Set((s.orgs ?? []).map((o) => o.id)),
    teamOrg = new Map<string, string>();
  for (const org of s.orgs ?? []) {
    nodes.push({ id: org.id, parent: ORG_ROOT });
    for (const team of org.teams) teamOrg.set(team, org.id);
  }
  const tree = new OrgTotals(nodes);
  for (const t of s.teams) {
    const id = teamNodeId(t.id),
      parent = teamOrg.get(t.id) && orgIds.has(teamOrg.get(t.id)!) ? teamOrg.get(t.id)! : ORG_ROOT;
    tree.addNode(id, parent);
    const code = mapping.teams.code(t.id),
      bucket = mapping.workforce.buckets("team").get(code);
    if (bucket) tree.setOwn(id, { count: bucket.count, payroll: bucket.salary, capacity: 0, work: 0 });
  }
  // A team dictionary may include an unassigned bucket (empty team id).
  const unassignedCode = mapping.teams.code(""),
    unassigned = mapping.workforce.buckets("team").get(unassignedCode);
  if (unassigned?.count) {
    const id = teamNodeId("");
    if (!tree.has(id)) {
      tree.addNode(id, ORG_ROOT);
      tree.setOwn(id, { count: unassigned.count, payroll: unassigned.salary, capacity: 0, work: 0 });
    }
  }
  tree.rebuild();
  return { tree, teamNode: teamNodeId, orgNode: (id) => id };
}
