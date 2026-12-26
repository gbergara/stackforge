// [#321] Foundation for the five-million-employee workforce model: stable row IDs, chunked typed columns,
// dictionary-encoded repeated values, per-dimension incremental totals and lazy row materialisation.
// This module is pure engine code. It is deliberately not wired into GameState yet: the current Person[] engine stays
// the reference oracle while the columnar model is proven at 10k → 100k → 1m → 5m. See docs/engine-architecture.html.
export interface EmployeeInput {
  /** dictionary code for the role, team and office */
  role: number;
  team: number;
  office: number;
  /** monthly salary in whole currency units (a non-negative safe integer), kept in Float64 to preserve exact sums */
  salary: number;
  /** employment / presence status code (0–255; active, leave, notice, …) */
  status?: number;
  /** first 13 skill values (0–100), stored as coarse bytes in the prototype. Fractional-skill fidelity is an open
   *  decision before this column can replace the engine's authoritative skill values. */
  skills?: readonly number[];
}

export interface EmployeeRow extends Required<EmployeeInput> {
  id: number;
  skills: number[];
}

export interface Bucket {
  count: number;
  salary: number;
}

export type WorkforceDimension = "role" | "team" | "office";

/** Contiguous copies of the prototype columns for the optional Rust/WASM challenger and cross-checks. */
export interface WorkforceColumns {
  active: Uint8Array;
  salary: Float64Array;
  role: Uint32Array;
  team: Uint32Array;
  office: Uint32Array;
}

export interface WorkforceTotals {
  count: number;
  salary: number;
  byRole: Map<number, Bucket>;
  byTeam: Map<number, Bucket>;
  byOffice: Map<number, Bucket>;
}

export const WORKFORCE_CHUNK = 4096;
export const WORKFORCE_SKILLS = 13;

interface Chunk {
  salary: Float64Array;
  role: Uint32Array;
  team: Uint32Array;
  office: Uint32Array;
  status: Uint8Array;
  active: Uint8Array;
  skills: Uint8Array;
}
const MAX_CODE = 0xffffffff;
const isCode = (v: number): boolean => Number.isInteger(v) && v >= 0 && v <= MAX_CODE;

/** Compact code book: store a repeated string once and keep numeric dictionary codes in the columns. */
export class CodeDictionary {
  private readonly codes = new Map<string, number>();
  private readonly names: string[] = [];

  code(name: string): number {
    let c = this.codes.get(name);
    if (c === undefined) {
      c = this.names.length;
      if (c > MAX_CODE) throw new Error("Dictionary code out of Uint32 range");
      this.codes.set(name, c);
      this.names.push(name);
    }
    return c;
  }
  name(code: number): string | undefined {
    return this.names[code];
  }
  get size(): number {
    return this.names.length;
  }
}

const emptyChunk = (chunk: number): Chunk => ({
  salary: new Float64Array(chunk),
  role: new Uint32Array(chunk),
  team: new Uint32Array(chunk),
  office: new Uint32Array(chunk),
  status: new Uint8Array(chunk),
  active: new Uint8Array(chunk),
  skills: new Uint8Array(chunk * WORKFORCE_SKILLS),
});

const copyBuckets = (src: Map<number, Bucket>): Map<number, Bucket> => {
  const out = new Map<number, Bucket>();
  for (const [k, v] of src) out.set(k, { count: v.count, salary: v.salary });
  return out;
};

/**
 * Columnar employee store. Every column is split into fixed-size typed-array chunks; no JS object is created per
 * employee. Employee IDs are stable row slots and are never reused, so references from contracts and history stay
 * valid after a departure. Only `get(id)` creates a row object when a screen asks for it.
 */
export class Workforce {
  readonly chunkSize: number;
  private readonly chunks: Chunk[] = [];
  private rows = 0;
  private activeCount = 0;
  private payroll = 0;
  private readonly dimensions: Record<WorkforceDimension, Map<number, Bucket>> = {
    role: new Map(),
    team: new Map(),
    office: new Map(),
  };

  constructor(chunkSize = WORKFORCE_CHUNK) {
    if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > 65535) throw new Error("Invalid workforce chunk size");
    this.chunkSize = chunkSize;
  }

  get count(): number {
    return this.activeCount;
  }
  /** IDs ever allocated (including departed employees). */
  get capacityUsed(): number {
    return this.rows;
  }
  get totalSalary(): number {
    return this.payroll;
  }
  get chunkCount(): number {
    return this.chunks.length;
  }

  add(input: EmployeeInput): number {
    if (!Number.isSafeInteger(input.salary) || input.salary < 0) throw new Error("Salary must be a non-negative safe integer");
    if (!Number.isSafeInteger(this.payroll + input.salary)) throw new Error("Salary total exceeds exact safe integer range");
    if (!isCode(input.role) || !isCode(input.team) || !isCode(input.office)) throw new Error("Dictionary code out of Uint32 range");
    if (input.status !== undefined && (!Number.isInteger(input.status) || input.status < 0 || input.status > 255))
      throw new Error("Status must be an integer between 0 and 255");
    const id = this.rows++;
    const ci = Math.floor(id / this.chunkSize),
      off = id % this.chunkSize;
    const c = (this.chunks[ci] ??= emptyChunk(this.chunkSize));
    c.salary[off] = input.salary;
    c.role[off] = input.role;
    c.team[off] = input.team;
    c.office[off] = input.office;
    c.status[off] = input.status ?? 0;
    c.active[off] = 1;
    if (input.skills) this.writeSkills(c, off, input.skills);
    this.activeCount++;
    this.payroll += input.salary;
    this.bump("role", input.role, 1, input.salary);
    this.bump("team", input.team, 1, input.salary);
    this.bump("office", input.office, 1, input.salary);
    return id;
  }

  remove(id: number): boolean {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const old = c.chunk.salary[c.off];
    c.chunk.active[c.off] = 0;
    this.activeCount--;
    this.payroll -= old;
    this.bump("role", c.chunk.role[c.off], -1, -old);
    this.bump("team", c.chunk.team[c.off], -1, -old);
    this.bump("office", c.chunk.office[c.off], -1, -old);
    return true;
  }

  /** Update a salary and all incremental totals; returns the change in monthly payroll. */
  setSalary(id: number, salary: number): number {
    if (!Number.isSafeInteger(salary) || salary < 0) throw new Error("Salary must be a non-negative safe integer");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return 0;
    const delta = salary - c.chunk.salary[c.off];
    if (!Number.isSafeInteger(this.payroll + delta)) throw new Error("Salary total exceeds exact safe integer range");
    c.chunk.salary[c.off] = salary;
    this.payroll += delta;
    this.bump("role", c.chunk.role[c.off], 0, delta);
    this.bump("team", c.chunk.team[c.off], 0, delta);
    this.bump("office", c.chunk.office[c.off], 0, delta);
    return delta;
  }

  /** Move a person to another team, updating both team buckets. */
  setTeam(id: number, team: number): boolean {
    if (!isCode(team)) throw new Error("Dictionary code out of Uint32 range");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const old = c.chunk.team[c.off];
    if (old === team) return false;
    const salary = c.chunk.salary[c.off];
    this.bump("team", old, -1, -salary);
    c.chunk.team[c.off] = team;
    this.bump("team", team, 1, salary);
    return true;
  }

  setRole(id: number, role: number): boolean {
    if (!isCode(role)) throw new Error("Dictionary code out of Uint32 range");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const old = c.chunk.role[c.off];
    if (old === role) return false;
    const salary = c.chunk.salary[c.off];
    this.bump("role", old, -1, -salary);
    c.chunk.role[c.off] = role;
    this.bump("role", role, 1, salary);
    return true;
  }

  setStatus(id: number, status: number): boolean {
    if (!Number.isInteger(status) || status < 0 || status > 255) throw new Error("Status must be an integer between 0 and 255");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    c.chunk.status[c.off] = status;
    return true;
  }

  setSkills(id: number, skills: readonly number[]): boolean {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    this.writeSkills(c.chunk, c.off, skills);
    return true;
  }

  /** Materialise one employee row on demand; screens should call this only for visible rows. */
  get(id: number): EmployeeRow | undefined {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return undefined;
    const skills: number[] = [];
    for (let k = 0; k < WORKFORCE_SKILLS; k++) skills.push(c.chunk.skills[c.off * WORKFORCE_SKILLS + k]);
    return {
      id,
      salary: c.chunk.salary[c.off],
      role: c.chunk.role[c.off],
      team: c.chunk.team[c.off],
      office: c.chunk.office[c.off],
      status: c.chunk.status[c.off],
      skills,
    };
  }

  /** Incremental per-dimension totals (copies, safe for callers to read). */
  buckets(dim: WorkforceDimension): Map<number, Bucket> {
    return copyBuckets(this.dimensions[dim]);
  }

  /**
   * Exact scan of a column, used to reconcile incremental totals and to measure raw throughput. Does not allocate
   * per-person objects.
   */
  scan(dim: WorkforceDimension): Map<number, Bucket> {
    const out = new Map<number, Bucket>();
    for (const c of this.chunks) {
      const col = c[dim],
        active = c.active,
        salary = c.salary;
      for (let i = 0; i < this.chunkSize; i++)
        if (active[i]) {
          const code = col[i],
            b = out.get(code);
          if (b) {
            b.count++;
            b.salary += salary[i];
          } else out.set(code, { count: 1, salary: salary[i] });
        }
    }
    return out;
  }

  /** Full raw scan of salary and headcount, with no per-row object allocation. */
  scanSalary(): { count: number; salary: number } {
    let count = 0,
      salary = 0;
    for (const c of this.chunks) {
      const active = c.active,
        pay = c.salary;
      for (let i = 0; i < this.chunkSize; i++)
        if (active[i]) {
          count++;
          salary += pay[i];
        }
    }
    return { count, salary };
  }

  /** Check that every incremental bucket matches a full scan and the payroll total is exact. */
  reconcile(): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    const scan = this.scanSalary();
    if (scan.count !== this.activeCount) errors.push(`headcount ${this.activeCount} != scan ${scan.count}`);
    if (scan.salary !== this.payroll) errors.push(`payroll ${this.payroll} != scan ${scan.salary}`);
    for (const dim of ["role", "team", "office"] as const) {
      const expected = this.scan(dim),
        actual = this.dimensions[dim];
      if (expected.size !== actual.size) errors.push(`${dim} keys ${actual.size} != scan ${expected.size}`);
      for (const [code, want] of expected) {
        const got = actual.get(code);
        if (!got || got.count !== want.count || got.salary !== want.salary)
          errors.push(`${dim}[${code}] ${got ? `${got.count}/${got.salary}` : "missing"} != ${want.count}/${want.salary}`);
      }
      for (const code of actual.keys()) if (!expected.has(code)) errors.push(`${dim}[${code}] only in incremental totals`);
    }
    return { ok: errors.length === 0, errors };
  }

  /** Approximate resident bytes of the column arrays (excluding chunk objects, maps and dictionaries). */
  approxBytes(): number {
    let bytes = 0;
    for (const c of this.chunks)
      bytes +=
        c.salary.byteLength +
        c.role.byteLength +
        c.team.byteLength +
        c.office.byteLength +
        c.status.byteLength +
        c.active.byteLength +
        c.skills.byteLength;
    return bytes;
  }

  /** Copy the hot columns into contiguous arrays (used by the Rust/WASM challenger and differential checks).
   * Pass only the dimensions needed by the caller to avoid copying unused columns at multi-million-row scale. */
  columns(dims: readonly WorkforceDimension[] = ["role", "team", "office"]): WorkforceColumns {
    const n = this.rows,
      out: WorkforceColumns = {
        active: new Uint8Array(n),
        salary: new Float64Array(n),
        role: new Uint32Array(dims.includes("role") ? n : 0),
        team: new Uint32Array(dims.includes("team") ? n : 0),
        office: new Uint32Array(dims.includes("office") ? n : 0),
      };
    for (let ci = 0; ci < this.chunks.length; ci++) {
      const c = this.chunks[ci],
        base = ci * this.chunkSize,
        len = Math.min(this.chunkSize, n - base);
      out.active.set(c.active.subarray(0, len), base);
      out.salary.set(c.salary.subarray(0, len), base);
      if (out.role.length) out.role.set(c.role.subarray(0, len), base);
      if (out.team.length) out.team.set(c.team.subarray(0, len), base);
      if (out.office.length) out.office.set(c.office.subarray(0, len), base);
    }
    return out;
  }

  private locate(id: number): { chunk: Chunk; off: number } | undefined {
    if (!Number.isInteger(id) || id < 0 || id >= this.rows) return undefined;
    const ci = Math.floor(id / this.chunkSize);
    return { chunk: this.chunks[ci], off: id % this.chunkSize };
  }

  private writeSkills(c: Chunk, off: number, values: readonly number[]): void {
    const base = off * WORKFORCE_SKILLS;
    for (let k = 0; k < WORKFORCE_SKILLS; k++) {
      const v = values[k] ?? 0;
      c.skills[base + k] = Math.max(0, Math.min(100, Math.round(v)));
    }
  }

  private bump(dim: WorkforceDimension, code: number, dCount: number, dSalary: number): void {
    const map = this.dimensions[dim];
    let b = map.get(code);
    if (!b) {
      if (!dCount && !dSalary) return;
      b = { count: 0, salary: 0 };
      map.set(code, b);
    }
    b.count += dCount;
    b.salary += dSalary;
    if (b.count === 0) map.delete(code);
  }
}

export const workforceTotals = (w: Workforce): WorkforceTotals => ({
  count: w.count,
  salary: w.totalSalary,
  byRole: w.buckets("role"),
  byTeam: w.buckets("team"),
  byOffice: w.buckets("office"),
});
