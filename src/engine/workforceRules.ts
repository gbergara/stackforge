// [#321] Stage 3 grouped routine rules: keep per-group counts/values for a rule whose contribution is evaluated per
// person (preserving rounding/caps), route exceptions to an exact individual map, split groups at rule thresholds,
// and update incrementally from Workforce change events. Bulk policy changes call setPolicy()/rebuild().
import type { Workforce, WorkforceChange, WorkforceRowSnapshot } from "./workforce";

export type GroupColumn = "role" | "team" | "office" | "entity" | "status" | "flags";

export interface GroupedRuleOptions {
  /** Columns whose values form the routine group key. */
  columns: readonly GroupColumn[];
  /** Bits used when `flags` is a group column (default all 16 bits). */
  flagsMask?: number;
  /** Rule-boundary segment (e.g. salary threshold band); members in different segments never share a group. */
  split?: (row: WorkforceRowSnapshot) => number;
  /** Keep these rows on the exact individual path instead of a routine group. */
  exception?: (row: WorkforceRowSnapshot) => boolean;
  /** Per-person contribution, including any rounding and caps, evaluated per changed row. */
  contribution: (row: WorkforceRowSnapshot) => number;
}

export interface GroupBucket {
  count: number;
  value: number;
}

export interface GroupedRuleResult {
  ok: boolean;
  errors: string[];
}

interface RowState {
  key: string;
  value: number;
  exception: boolean;
}

const sameNumber = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

export class GroupedRule {
  private options: GroupedRuleOptions;
  private readonly rows = new Map<number, RowState>();
  private readonly groups = new Map<string, GroupBucket>();
  private readonly exceptions = new Map<number, number>();
  private unsubscribe: (() => void) | null;

  constructor(
    private readonly workforce: Workforce,
    options: GroupedRuleOptions,
  ) {
    this.options = { ...options, columns: [...options.columns] };
    this.unsubscribe = workforce.subscribe((change) => this.onChange(change));
    this.rebuild();
  }

  get activeRows(): number {
    return this.rows.size;
  }
  get groupCount(): number {
    return this.groups.size;
  }
  get exceptionCount(): number {
    return this.exceptions.size;
  }
  get grandTotal(): number {
    let total = 0;
    for (const g of this.groups.values()) total += g.value;
    for (const v of this.exceptions.values()) total += v;
    return total;
  }

  groupsCopy(): Map<string, GroupBucket> {
    const out = new Map<string, GroupBucket>();
    for (const [key, g] of this.groups) out.set(key, { count: g.count, value: g.value });
    return out;
  }
  exceptionsCopy(): Map<number, number> {
    return new Map(this.exceptions);
  }

  /** Replace the rule/keys/thresholds (global policy change) and rebuild from the current roster. */
  setPolicy(options: GroupedRuleOptions): void {
    this.options = { ...options, columns: [...options.columns] };
    this.rebuild();
  }

  /** Rebuild all group and exception totals from the workforce (explicit policy/hierarchy rebuild path). */
  rebuild(): void {
    this.rows.clear();
    this.groups.clear();
    this.exceptions.clear();
    for (let id = 0; id < this.workforce.capacityUsed; id++) {
      const row = this.workforce.rowSnapshot(id);
      if (row) this.addRow(row);
    }
  }

  /** Verify group and exception totals against a fresh per-person reference scan of the roster. */
  reconcile(): GroupedRuleResult {
    const errors: string[] = [];
    const wantGroups = new Map<string, GroupBucket>(),
      wantExceptions = new Map<number, number>();
    let wantTotal = 0;
    const ctx = this.options;
    for (let id = 0; id < this.workforce.capacityUsed; id++) {
      const row = this.workforce.rowSnapshot(id);
      if (!row) continue;
      const value = ctx.contribution(row);
      wantTotal += value;
      if (ctx.exception?.(row)) {
        wantExceptions.set(id, value);
        continue;
      }
      const key = this.keyOf(row, ctx),
        bucket = wantGroups.get(key);
      if (bucket) {
        bucket.count++;
        bucket.value += value;
      } else wantGroups.set(key, { count: 1, value });
    }
    if (this.groups.size !== wantGroups.size) errors.push(`groups ${this.groups.size} != ${wantGroups.size}`);
    for (const [key, want] of wantGroups) {
      const got = this.groups.get(key);
      if (!got) errors.push(`missing group ${key}`);
      else {
        if (got.count !== want.count) errors.push(`group[${key}].count ${got.count} != ${want.count}`);
        if (!sameNumber(got.value, want.value)) errors.push(`group[${key}].value ${got.value} != ${want.value}`);
      }
    }
    for (const key of this.groups.keys()) if (!wantGroups.has(key)) errors.push(`stale group ${key}`);
    if (this.exceptions.size !== wantExceptions.size) errors.push(`exceptions ${this.exceptions.size} != ${wantExceptions.size}`);
    for (const [id, want] of wantExceptions) {
      const got = this.exceptions.get(id);
      if (got == null) errors.push(`missing exception row ${id}`);
      else if (!sameNumber(got, want)) errors.push(`exception[${id}] ${got} != ${want}`);
    }
    for (const id of this.exceptions.keys()) if (!wantExceptions.has(id)) errors.push(`stale exception row ${id}`);
    if (!sameNumber(this.grandTotal, wantTotal)) errors.push(`grand total ${this.grandTotal} != ${wantTotal}`);
    let active = 0;
    for (let id = 0; id < this.workforce.capacityUsed; id++) if (this.workforce.rowSnapshot(id)) active++;
    if (this.rows.size !== active) errors.push(`tracked rows ${this.rows.size} != active ${active}`);
    return { ok: errors.length === 0, errors };
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private onChange(change: WorkforceChange): void {
    if (change.kind === "add") this.addRow(change.next);
    else if (change.kind === "remove") this.removeRow(change.id);
    else {
      this.removeRow(change.id);
      this.addRow(change.next);
    }
  }

  private addRow(row: WorkforceRowSnapshot): void {
    const value = this.options.contribution(row),
      exception = !!this.options.exception?.(row);
    if (exception) {
      this.rows.set(row.id, { key: "", value, exception: true });
      this.exceptions.set(row.id, value);
      return;
    }
    const key = this.keyOf(row, this.options);
    this.rows.set(row.id, { key, value, exception: false });
    const bucket = this.groups.get(key);
    if (bucket) {
      bucket.count++;
      bucket.value += value;
    } else this.groups.set(key, { count: 1, value });
  }

  private removeRow(id: number): void {
    const state = this.rows.get(id);
    if (!state) return;
    this.rows.delete(id);
    if (state.exception) {
      this.exceptions.delete(id);
      return;
    }
    const bucket = this.groups.get(state.key);
    if (!bucket) return;
    bucket.count--;
    bucket.value -= state.value;
    if (bucket.count <= 0) this.groups.delete(state.key);
  }

  private keyOf(row: WorkforceRowSnapshot, options: GroupedRuleOptions): string {
    const parts = options.columns.map((col) => (col === "flags" ? row.flags & (options.flagsMask ?? 0xffff) : row[col]));
    return `${options.split?.(row) ?? 0}|${parts.join("|")}`;
  }
}
