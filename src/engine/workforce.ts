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
  /** first 13 named skill values (0–100); storage precision follows `WorkforceOptions.skillEncoding` (default bytes) */
  skills?: readonly number[];
  /** 4 primary family skills [code, design, ops, sales] (0–100), stored with the same precision setting */
  familySkills?: readonly number[];
  /** current morale (0–100, exact float64) */
  morale?: number;
  /** stable engine/UI identifier (e.g. Person.id); unique for the life of the store and lookup-indexed */
  externalId?: string;
  /** legal entity / employer code (dictionary-encoded; totals maintained incrementally) */
  entity?: number;
  /** 16-bit status flag mask (e.g. founder, manager, on notice, on leave) */
  flags?: number;
}

export interface EmployeeRow extends Omit<Required<EmployeeInput>, "externalId" | "entity" | "flags" | "familySkills" | "morale"> {
  id: number;
  skills: number[];
}

export interface EmployeeRowExtended extends EmployeeRow {
  externalId?: string;
  entity: number;
  flags: number;
  familySkills: number[];
  morale: number;
}

export const EMPLOYEE_FLAGS = {
  founder: 1,
  manager: 2,
  onNotice: 4,
  onLeave: 8,
  remote: 16,
  contractor: 32,
  eor: 64,
} as const;

export interface WorkforceRowSnapshot {
  id: number;
  salary: number;
  role: number;
  team: number;
  office: number;
  entity: number;
  status: number;
  flags: number;
  externalId?: string;
  skills: number[];
  familySkills: number[];
  morale: number;
}

export type WorkforceChange =
  | { kind: "add"; id: number; next: WorkforceRowSnapshot }
  | { kind: "remove"; id: number; prev: WorkforceRowSnapshot }
  | { kind: "update"; id: number; prev: WorkforceRowSnapshot; next: WorkforceRowSnapshot };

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
export const WORKFORCE_FAMILY_SKILLS = 4;
export type SkillEncoding = "byte" | "float32" | "float64";

export interface WorkforceOptions {
  /** Dimensions with incremental member linked lists. Defaults to role, team and office. */
  indexedDims?: readonly WorkforceDimension[];
  /** Skill precision: byte = rounded 0–100 (default), float32 = 4-byte approximate, float64 = exact doubles. */
  skillEncoding?: SkillEncoding;
}

export interface WorkforceChunkMeta {
  format: 1;
  chunkSize: number;
  rows: number;
  skillEncoding: SkillEncoding;
  indexedDims: WorkforceDimension[];
  idNames: string[];
}

interface Chunk {
  salary: Float64Array;
  role: Uint32Array;
  team: Uint32Array;
  office: Uint32Array;
  status: Uint8Array;
  active: Uint8Array;
  skills: Uint8Array;
  skillsF32?: Float32Array;
  skillsF64?: Float64Array;
  family?: Uint8Array;
  familyF32?: Float32Array;
  familyF64?: Float64Array;
}

interface IndexChunk {
  prev: Int32Array;
  next: Int32Array;
}
interface Membership {
  head: number;
  tail: number;
}
interface DimIndex {
  heads: Map<number, Membership>;
  chunks: IndexChunk[];
}
interface ExtraChunk {
  idCode: Uint32Array;
  entity: Uint32Array;
  flags: Uint16Array;
  morale?: Float64Array;
}
const emptyIndexChunk = (chunk: number): IndexChunk => {
  const prev = new Int32Array(chunk),
    next = new Int32Array(chunk);
  prev.fill(-1);
  next.fill(-1);
  return { prev, next };
};
const emptyExtraChunk = (chunk: number): ExtraChunk => ({
  idCode: new Uint32Array(chunk),
  entity: new Uint32Array(chunk),
  flags: new Uint16Array(chunk),
});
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
  namesList(): string[] {
    return [...this.names];
  }
}

const emptyChunk = (chunk: number, encoding: SkillEncoding): Chunk => ({
  salary: new Float64Array(chunk),
  role: new Uint32Array(chunk),
  team: new Uint32Array(chunk),
  office: new Uint32Array(chunk),
  status: new Uint8Array(chunk),
  active: new Uint8Array(chunk),
  skills: encoding === "byte" ? new Uint8Array(chunk * WORKFORCE_SKILLS) : new Uint8Array(0),
  skillsF32: encoding === "float32" ? new Float32Array(chunk * WORKFORCE_SKILLS) : undefined,
  skillsF64: encoding === "float64" ? new Float64Array(chunk * WORKFORCE_SKILLS) : undefined,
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
  readonly skillEncoding: SkillEncoding;
  private readonly chunks: Chunk[] = [];
  private rows = 0;
  private activeCount = 0;
  private payroll = 0;
  private readonly dimensions: Record<WorkforceDimension, Map<number, Bucket>> = {
    role: new Map(),
    team: new Map(),
    office: new Map(),
  };
  private readonly indexedDims: readonly WorkforceDimension[];
  private readonly indexes = new Map<WorkforceDimension, DimIndex>();
  private readonly extras: ExtraChunk[] = [];
  private readonly idDictionary = new CodeDictionary();
  private readonly idRows = new Map<string, number>();
  private readonly listeners = new Set<(change: WorkforceChange) => void>();
  private readonly entityTotals = new Map<number, Bucket>();

  constructor(chunkSize = WORKFORCE_CHUNK, options: WorkforceOptions = {}) {
    if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > 65535) throw new Error("Invalid workforce chunk size");
    const encoding = options.skillEncoding ?? "byte";
    if (encoding !== "byte" && encoding !== "float32" && encoding !== "float64")
      throw new Error(`Unknown skill encoding: ${String(encoding)}`);
    this.chunkSize = chunkSize;
    this.skillEncoding = encoding;
    const dims = options.indexedDims ?? (["role", "team", "office"] as const);
    for (const dim of dims) {
      if (dim !== "role" && dim !== "team" && dim !== "office") throw new Error(`Unknown workforce dimension: ${String(dim)}`);
      if (!this.indexes.has(dim)) this.indexes.set(dim, { heads: new Map(), chunks: [] });
    }
    this.indexedDims = [...this.indexes.keys()];
  }
  /** Dimensions that maintain an O(1) member linked list. */
  get indexedDimensions(): readonly WorkforceDimension[] {
    return this.indexedDims;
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

  /** Subscribe to row add/remove/update events (used by incremental derived rules/indexes). */
  subscribe(listener: (change: WorkforceChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  add(input: EmployeeInput): number {
    if (!Number.isSafeInteger(input.salary) || input.salary < 0) throw new Error("Salary must be a non-negative safe integer");
    if (!Number.isSafeInteger(this.payroll + input.salary)) throw new Error("Salary total exceeds exact safe integer range");
    if (!isCode(input.role) || !isCode(input.team) || !isCode(input.office)) throw new Error("Dictionary code out of Uint32 range");
    if (input.status !== undefined && (!Number.isInteger(input.status) || input.status < 0 || input.status > 255))
      throw new Error("Status must be an integer between 0 and 255");
    const entity = input.entity ?? 0;
    if (!isCode(entity)) throw new Error("Dictionary code out of Uint32 range");
    const flags = input.flags ?? 0;
    if (!Number.isInteger(flags) || flags < 0 || flags > 0xffff) throw new Error("Flags must be an integer between 0 and 65535");
    if (input.morale !== undefined && !Number.isFinite(input.morale)) throw new Error("Morale must be finite");
    if (input.externalId !== undefined) {
      if (typeof input.externalId !== "string" || !input.externalId) throw new Error("External id must be a non-empty string");
      if (this.idRows.has(input.externalId)) throw new Error(`Duplicate external id: ${input.externalId}`);
    }
    const id = this.rows++;
    const ci = Math.floor(id / this.chunkSize),
      off = id % this.chunkSize;
    const c = (this.chunks[ci] ??= emptyChunk(this.chunkSize, this.skillEncoding)),
      extra = (this.extras[ci] ??= emptyExtraChunk(this.chunkSize));
    if (input.externalId !== undefined) {
      // code 0 means no external id, so dictionary codes start at 1 in this column
      extra.idCode[off] = this.idDictionary.code(input.externalId) + 1;
      this.idRows.set(input.externalId, id);
    }
    extra.entity[off] = entity;
    extra.flags[off] = flags;
    if (input.morale !== undefined) this.writeMorale(extra, off, input.morale);
    this.bumpMap(this.entityTotals, entity, 1, input.salary);
    c.salary[off] = input.salary;
    c.role[off] = input.role;
    c.team[off] = input.team;
    c.office[off] = input.office;
    c.status[off] = input.status ?? 0;
    c.active[off] = 1;
    if (input.skills) this.writeSkills(c, off, input.skills);
    if (input.familySkills) this.writeFamily(c, off, input.familySkills);
    this.activeCount++;
    this.payroll += input.salary;
    this.bump("role", input.role, 1, input.salary);
    this.bump("team", input.team, 1, input.salary);
    this.bump("office", input.office, 1, input.salary);
    for (const dim of this.indexedDims) this.linkIndex(dim, input[dim], id);
    if (this.listeners.size) this.emit({ kind: "add", id, next: this.snapshot(id)! });
    return id;
  }

  remove(id: number): boolean {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const old = c.chunk.salary[c.off],
      role = c.chunk.role[c.off],
      team = c.chunk.team[c.off],
      office = c.chunk.office[c.off];
    for (const dim of this.indexedDims) this.unlinkIndex(dim, dim === "role" ? role : dim === "team" ? team : office, id);
    const extra = this.extras[Math.floor(id / this.chunkSize)];
    c.chunk.active[c.off] = 0;
    this.activeCount--;
    this.payroll -= old;
    this.bump("role", role, -1, -old);
    this.bump("team", team, -1, -old);
    this.bump("office", office, -1, -old);
    this.bumpMap(this.entityTotals, extra.entity[c.off], -1, -old);
    if (this.listeners.size) this.emit({ kind: "remove", id, prev: this.snapshotFrom(role, team, office, extra, c, id)! });
    return true;
  }

  /** Update a salary and all incremental totals; returns the change in monthly payroll. */
  setSalary(id: number, salary: number): number {
    if (!Number.isSafeInteger(salary) || salary < 0) throw new Error("Salary must be a non-negative safe integer");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return 0;
    const delta = salary - c.chunk.salary[c.off];
    if (!Number.isSafeInteger(this.payroll + delta)) throw new Error("Salary total exceeds exact safe integer range");
    const prev = this.listeners.size && delta !== 0 ? this.snapshot(id) : undefined;
    c.chunk.salary[c.off] = salary;
    this.payroll += delta;
    this.bump("role", c.chunk.role[c.off], 0, delta);
    this.bump("team", c.chunk.team[c.off], 0, delta);
    this.bump("office", c.chunk.office[c.off], 0, delta);
    this.bumpMap(this.entityTotals, this.extras[Math.floor(id / this.chunkSize)].entity[c.off], 0, delta);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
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
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.unlinkIndex("team", old, id);
    this.bump("team", old, -1, -salary);
    c.chunk.team[c.off] = team;
    this.bump("team", team, 1, salary);
    this.linkIndex("team", team, id);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  setRole(id: number, role: number): boolean {
    if (!isCode(role)) throw new Error("Dictionary code out of Uint32 range");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const old = c.chunk.role[c.off];
    if (old === role) return false;
    const salary = c.chunk.salary[c.off];
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.unlinkIndex("role", old, id);
    this.bump("role", old, -1, -salary);
    c.chunk.role[c.off] = role;
    this.bump("role", role, 1, salary);
    this.linkIndex("role", role, id);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  setOffice(id: number, office: number): boolean {
    if (!isCode(office)) throw new Error("Dictionary code out of Uint32 range");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const old = c.chunk.office[c.off];
    if (old === office) return false;
    const salary = c.chunk.salary[c.off];
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.unlinkIndex("office", old, id);
    this.bump("office", old, -1, -salary);
    c.chunk.office[c.off] = office;
    this.bump("office", office, 1, salary);
    this.linkIndex("office", office, id);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  /** Change a row's legal entity/employer code and keep entity totals incremental. */
  setEntity(id: number, entity: number): boolean {
    if (!isCode(entity)) throw new Error("Dictionary code out of Uint32 range");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const extra = this.extras[Math.floor(id / this.chunkSize)],
      old = extra.entity[c.off];
    if (old === entity) return false;
    const salary = c.chunk.salary[c.off];
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.bumpMap(this.entityTotals, old, -1, -salary);
    extra.entity[c.off] = entity;
    this.bumpMap(this.entityTotals, entity, 1, salary);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  /** Replace the 16-bit status flag mask for a row (see EMPLOYEE_FLAGS). */
  setFlags(id: number, flags: number): boolean {
    if (!Number.isInteger(flags) || flags < 0 || flags > 0xffff) throw new Error("Flags must be an integer between 0 and 65535");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const extra = this.extras[Math.floor(id / this.chunkSize)];
    if (extra.flags[c.off] === flags) return false;
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    extra.flags[c.off] = flags;
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  setMorale(id: number, morale: number): boolean {
    if (!Number.isFinite(morale)) throw new Error("Morale must be finite");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const extra = this.extras[Math.floor(id / this.chunkSize)];
    if (extra.morale?.[c.off] === morale) return false;
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.writeMorale(extra, c.off, morale);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  /** Active or departed row bound to a stable external ID (e.g. Person.id). */
  rowOfId(externalId: string): number | undefined {
    return this.idRows.get(externalId);
  }

  externalIdOf(row: number): string | undefined {
    const c = this.locate(row);
    if (!c) return undefined;
    const code = this.extras[Math.floor(row / this.chunkSize)]?.idCode[c.off] ?? 0;
    return code ? this.idDictionary.name(code - 1) : undefined;
  }

  flagsOf(id: number): number | undefined {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return undefined;
    return this.extras[Math.floor(id / this.chunkSize)].flags[c.off];
  }

  salaryOf(id: number): number | undefined {
    const c = this.locate(id);
    return c?.chunk.active[c.off] ? c.chunk.salary[c.off] : undefined;
  }

  moraleOf(id: number): number | undefined {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return undefined;
    return this.extras[Math.floor(id / this.chunkSize)].morale?.[c.off] ?? 0;
  }

  entityOf(id: number): number | undefined {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return undefined;
    return this.extras[Math.floor(id / this.chunkSize)].entity[c.off];
  }

  /** Incremental headcount/salary totals by legal entity/employer code. */
  entityBuckets(): Map<number, Bucket> {
    return copyBuckets(this.entityTotals);
  }

  setStatus(id: number, status: number): boolean {
    if (!Number.isInteger(status) || status < 0 || status > 255) throw new Error("Status must be an integer between 0 and 255");
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    if (c.chunk.status[c.off] === status) return true;
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    c.chunk.status[c.off] = status;
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  setSkills(id: number, skills: readonly number[]): boolean {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.writeSkills(c.chunk, c.off, skills);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  setFamilySkills(id: number, familySkills: readonly number[]): boolean {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return false;
    const prev = this.listeners.size ? this.snapshot(id) : undefined;
    this.writeFamily(c.chunk, c.off, familySkills);
    if (prev) this.emit({ kind: "update", id, prev, next: this.snapshot(id)! });
    return true;
  }

  /** Materialise one employee row on demand; screens should call this only for visible rows. */
  get(id: number): EmployeeRow | undefined {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return undefined;
    const skills: number[] = [];
    const src = this.skillEncoding === "byte" ? c.chunk.skills : this.skillEncoding === "float32" ? c.chunk.skillsF32! : c.chunk.skillsF64!;
    for (let k = 0; k < WORKFORCE_SKILLS; k++) skills.push(src[c.off * WORKFORCE_SKILLS + k]);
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

  /** Full row snapshot for incremental subscribers and derived rules. */
  rowSnapshot(id: number): WorkforceRowSnapshot | undefined {
    return this.snapshot(id);
  }

  /** Materialise a row with identity, legal entity and status flags included. */
  getExtended(id: number): EmployeeRowExtended | undefined {
    const base = this.get(id);
    if (!base) return undefined;
    const c = this.locate(id)!,
      extra = this.extras[Math.floor(id / this.chunkSize)],
      externalId = extra.idCode[c.off] ? this.idDictionary.name(extra.idCode[c.off] - 1) : undefined;
    return {
      ...base,
      ...(externalId ? { externalId } : {}),
      entity: extra.entity[c.off],
      flags: extra.flags[c.off],
      familySkills: this.readFamily(c.chunk, c.off),
      morale: extra.morale?.[c.off] ?? 0,
    };
  }

  /** Incremental per-dimension totals (copies, safe for callers to read). */
  buckets(dim: WorkforceDimension): Map<number, Bucket> {
    return copyBuckets(this.dimensions[dim]);
  }

  /** Iterate the active row IDs of one team/role/office in insertion order (O(members), not O(roster)). */
  *members(dim: WorkforceDimension, code: number): Generator<number> {
    const idx = this.indexes.get(dim);
    if (!idx) throw new Error(`${dim} index is not enabled`);
    let row = idx.heads.get(code)?.head ?? -1,
      steps = 0;
    while (row !== -1) {
      if (++steps > this.activeCount) throw new Error(`${dim} index cycle at row ${row}`);
      yield row;
      row = this.indexNext(idx, row);
    }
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

  /** Check that every incremental bucket, member index and the payroll total match full scans. */
  reconcile(): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    const scan = this.scanSalary();
    if (scan.count !== this.activeCount) errors.push(`headcount ${this.activeCount} != scan ${scan.count}`);
    if (scan.salary !== this.payroll) errors.push(`payroll ${this.payroll} != scan ${scan.salary}`);
    const scans = {} as Record<WorkforceDimension, Map<number, Bucket>>;
    for (const dim of ["role", "team", "office"] as const) {
      const expected = (scans[dim] = this.scan(dim)),
        actual = this.dimensions[dim];
      if (expected.size !== actual.size) errors.push(`${dim} keys ${actual.size} != scan ${expected.size}`);
      for (const [code, want] of expected) {
        const got = actual.get(code);
        if (!got || got.count !== want.count || got.salary !== want.salary)
          errors.push(`${dim}[${code}] ${got ? `${got.count}/${got.salary}` : "missing"} != ${want.count}/${want.salary}`);
      }
      for (const code of actual.keys()) if (!expected.has(code)) errors.push(`${dim}[${code}] only in incremental totals`);
    }
    for (const dim of this.indexedDims) {
      const idx = this.indexes.get(dim)!,
        expected = scans[dim],
        seen = new Uint8Array(this.rows);
      for (const [code, want] of expected) {
        const m = idx.heads.get(code);
        if (!m) {
          errors.push(`${dim} index missing members for ${code}`);
          continue;
        }
        let row = m.head,
          prev = -1,
          count = 0,
          salary = 0,
          guard = 0;
        while (row !== -1) {
          if (!Number.isInteger(row) || row < 0 || row >= this.rows) {
            errors.push(`${dim} index[${code}] invalid row ${row}`);
            break;
          }
          if (++guard > this.activeCount) {
            errors.push(`${dim} index[${code}] cycle at row ${row}`);
            break;
          }
          if (seen[row]) {
            errors.push(`${dim} index[${code}] duplicate row ${row}`);
            break;
          }
          const at = this.locate(row)!;
          if (!at.chunk.active[at.off] || at.chunk[dim][at.off] !== code) {
            errors.push(`${dim} index[${code}] stale row ${row}`);
            break;
          }
          const link = this.indexAt(idx, row);
          if (link.prev !== prev) errors.push(`${dim} index[${code}] bad prev at row ${row}`);
          seen[row] = 1;
          count++;
          salary += at.chunk.salary[at.off];
          prev = row;
          row = link.next;
        }
        if (m.tail !== prev) errors.push(`${dim} index[${code}] tail ${m.tail} != ${prev}`);
        if (count !== want.count || salary !== want.salary)
          errors.push(`${dim} index[${code}] ${count}/${salary} != ${want.count}/${want.salary}`);
      }
      for (const code of idx.heads.keys()) if (!expected.has(code)) errors.push(`${dim} index[${code}] only in member lists`);
      // Verify that every active row is present in the index.
      let rowId = 0;
      for (const c of this.chunks) {
        for (let i = 0; i < this.chunkSize; i++, rowId++) if (c.active[i] && !seen[rowId]) errors.push(`${dim} index missing row ${rowId}`);
      }
    }
    // Verify legal-entity totals against a full scan of the extra entity column.
    const expectedEntities = new Map<number, Bucket>();
    let extraRow = 0;
    for (const c of this.chunks) {
      const extra = this.extras[Math.floor(extraRow / this.chunkSize)];
      for (let i = 0; i < this.chunkSize; i++, extraRow++) if (c.active[i]) this.bumpMap(expectedEntities, extra.entity[i], 1, c.salary[i]);
    }
    for (const [code, want] of expectedEntities) {
      const got = this.entityTotals.get(code);
      if (!got || got.count !== want.count || got.salary !== want.salary)
        errors.push(`entity[${code}] ${got ? `${got.count}/${got.salary}` : "missing"} != ${want.count}/${want.salary}`);
    }
    for (const code of this.entityTotals.keys()) if (!expectedEntities.has(code)) errors.push(`entity[${code}] only in incremental totals`);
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
        c.skills.byteLength +
        (c.skillsF32?.byteLength ?? 0) +
        (c.skillsF64?.byteLength ?? 0) +
        (c.family?.byteLength ?? 0) +
        (c.familyF32?.byteLength ?? 0) +
        (c.familyF64?.byteLength ?? 0);
    return bytes;
  }

  /** Resident bytes of the member-index linked lists (prev/next columns), excluding map heads. */
  indexBytes(): number {
    let bytes = 0;
    for (const idx of this.indexes.values()) for (const c of idx.chunks) bytes += c.prev.byteLength + c.next.byteLength;
    return bytes;
  }

  /** Resident bytes of identity/entity/flag columns. */
  extraBytes(): number {
    let bytes = 0;
    for (const c of this.extras) bytes += c.idCode.byteLength + c.entity.byteLength + c.flags.byteLength;
    return bytes;
  }

  /** Resident bytes of all column arrays, including member indexes and extra columns. */
  totalBytes(): number {
    return this.approxBytes() + this.indexBytes() + this.extraBytes();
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

  /** Serialize all row/chunk columns to per-chunk byte arrays plus a JSON meta object (indexes are rebuilt on load). */
  exportChunks(): { meta: WorkforceChunkMeta; chunks: Record<string, Uint8Array> } {
    const chunks: Record<string, Uint8Array> = {};
    for (let ci = 0; ci < this.chunks.length; ci++) {
      const c = this.chunks[ci],
        p = `c${ci}.`,
        used = Math.min(this.chunkSize, this.rows - ci * this.chunkSize),
        put = (key: string, arr: ArrayBufferView) => {
          // Only the used tail of the last chunk is stored; padding rows in full chunks are never persisted.
          const byteLength = (arr.byteLength / this.chunkSize) * used;
          chunks[key] = new Uint8Array(arr.buffer, arr.byteOffset, byteLength).slice();
        };
      put(p + "salary", c.salary);
      put(p + "role", c.role);
      put(p + "team", c.team);
      put(p + "office", c.office);
      put(p + "status", c.status);
      put(p + "active", c.active);
      if (this.skillEncoding === "byte") put(p + "skills", c.skills);
      else if (this.skillEncoding === "float32") put(p + "skillsF32", c.skillsF32!);
      else put(p + "skillsF64", c.skillsF64!);
      if (c.family) put(p + "family", c.family);
      if (c.familyF32) put(p + "familyF32", c.familyF32);
      if (c.familyF64) put(p + "familyF64", c.familyF64);
      const extra = this.extras[ci];
      put(p + "idCode", extra.idCode);
      put(p + "entity", extra.entity);
      put(p + "flags", extra.flags);
      if (extra.morale) put(p + "morale", extra.morale);
    }
    return {
      meta: {
        format: 1,
        chunkSize: this.chunkSize,
        rows: this.rows,
        skillEncoding: this.skillEncoding,
        indexedDims: [...this.indexedDims],
        idNames: this.idDictionary.namesList(),
      },
      chunks,
    };
  }

  /** Rebuild a Workforce from exported chunk bytes (validates sizes and reconciles derived totals/indexes). */
  static fromChunks(meta: WorkforceChunkMeta, chunks: Record<string, Uint8Array>): Workforce {
    if (meta?.format !== 1) throw new Error("Unsupported workforce chunk format");
    if (!Number.isInteger(meta.chunkSize) || meta.chunkSize < 1 || meta.chunkSize > 65535) throw new Error("Invalid workforce chunk size");
    if (!Number.isSafeInteger(meta.rows) || meta.rows < 0) throw new Error("Invalid workforce row count");
    if (!Array.isArray(meta.idNames) || meta.idNames.some((x) => typeof x !== "string" || !x))
      throw new Error("Invalid workforce id names");
    const w = new Workforce(meta.chunkSize, { skillEncoding: meta.skillEncoding, indexedDims: meta.indexedDims }),
      cc = Math.ceil(meta.rows / meta.chunkSize);
    for (const key of Object.keys(chunks)) {
      const m = /^c(\d+)\./.exec(key);
      if (m && Number(m[1]) >= cc) throw new Error(`Unexpected workforce chunk ${key}`);
    }
    for (let ci = 0; ci < cc; ci++) {
      const c = (w.chunks[ci] = emptyChunk(meta.chunkSize, meta.skillEncoding)),
        extra = (w.extras[ci] = emptyExtraChunk(meta.chunkSize)),
        p = `c${ci}.`,
        used = Math.min(meta.chunkSize, meta.rows - ci * meta.chunkSize),
        bytes = (key: string, arr: ArrayBufferView) => {
          const b = chunks[p + key],
            expected = (arr.byteLength / meta.chunkSize) * used;
          if (!(b instanceof Uint8Array) || b.byteLength !== expected) throw new Error(`Missing or invalid workforce chunk ${p + key}`);
          return b;
        },
        copy = (key: string, arr: ArrayBufferView) => {
          const b = bytes(key, arr);
          new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength).set(b);
        };
      copy("salary", c.salary);
      copy("role", c.role);
      copy("team", c.team);
      copy("office", c.office);
      copy("status", c.status);
      copy("active", c.active);
      if (meta.skillEncoding === "byte") copy("skills", c.skills);
      else if (meta.skillEncoding === "float32") copy("skillsF32", c.skillsF32!);
      else copy("skillsF64", c.skillsF64!);
      const famKey = meta.skillEncoding === "byte" ? "family" : meta.skillEncoding === "float32" ? "familyF32" : "familyF64";
      if (chunks[p + famKey] instanceof Uint8Array) {
        if (meta.skillEncoding === "byte") copy("family", (c.family = new Uint8Array(meta.chunkSize * WORKFORCE_FAMILY_SKILLS)));
        else if (meta.skillEncoding === "float32")
          copy("familyF32", (c.familyF32 = new Float32Array(meta.chunkSize * WORKFORCE_FAMILY_SKILLS)));
        else copy("familyF64", (c.familyF64 = new Float64Array(meta.chunkSize * WORKFORCE_FAMILY_SKILLS)));
      }
      copy("idCode", extra.idCode);
      copy("entity", extra.entity);
      copy("flags", extra.flags);
      if (chunks[p + "morale"] instanceof Uint8Array) {
        extra.morale = new Float64Array(meta.chunkSize);
        copy("morale", extra.morale);
      }
    }
    w.rows = meta.rows;
    for (const name of meta.idNames) w.idDictionary.code(name);
    for (let id = 0; id < meta.rows; id++) {
      const ci = Math.floor(id / meta.chunkSize),
        off = id % meta.chunkSize,
        c = w.chunks[ci],
        extra = w.extras[ci],
        idCode = extra.idCode[off];
      if (idCode) {
        const name = w.idDictionary.name(idCode - 1);
        if (!name) throw new Error(`Invalid workforce external id code ${idCode} at row ${id}`);
        w.idRows.set(name, id);
      }
      if (!c.active[off]) continue;
      w.activeCount++;
      w.payroll += c.salary[off];
      w.bump("role", c.role[off], 1, c.salary[off]);
      w.bump("team", c.team[off], 1, c.salary[off]);
      w.bump("office", c.office[off], 1, c.salary[off]);
      w.bumpMap(w.entityTotals, extra.entity[off], 1, c.salary[off]);
      for (const dim of w.indexedDims) w.linkIndex(dim, dim === "role" ? c.role[off] : dim === "team" ? c.team[off] : c.office[off], id);
    }
    const rec = w.reconcile();
    if (!rec.ok) throw new Error(`Restored workforce failed reconciliation: ${rec.errors.slice(0, 3).join("; ")}`);
    return w;
  }

  private locate(id: number): { chunk: Chunk; off: number } | undefined {
    if (!Number.isInteger(id) || id < 0 || id >= this.rows) return undefined;
    const ci = Math.floor(id / this.chunkSize);
    return { chunk: this.chunks[ci], off: id % this.chunkSize };
  }

  private emit(change: WorkforceChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }

  private snapshot(id: number): WorkforceRowSnapshot | undefined {
    const c = this.locate(id);
    if (!c?.chunk.active[c.off]) return undefined;
    const extra = this.extras[Math.floor(id / this.chunkSize)];
    return this.snapshotFrom(c.chunk.role[c.off], c.chunk.team[c.off], c.chunk.office[c.off], extra, c, id);
  }

  private snapshotFrom(
    role: number,
    team: number,
    office: number,
    extra: ExtraChunk,
    c: { chunk: Chunk; off: number },
    id: number,
  ): WorkforceRowSnapshot {
    const skills: number[] = [],
      src = this.skillEncoding === "byte" ? c.chunk.skills : this.skillEncoding === "float32" ? c.chunk.skillsF32! : c.chunk.skillsF64!,
      base = c.off * WORKFORCE_SKILLS;
    for (let k = 0; k < WORKFORCE_SKILLS; k++) skills.push(src[base + k]);
    const idCode = extra.idCode[c.off],
      externalId = idCode ? this.idDictionary.name(idCode - 1) : undefined;
    return {
      id,
      salary: c.chunk.salary[c.off],
      role,
      team,
      office,
      entity: extra.entity[c.off],
      status: c.chunk.status[c.off],
      flags: extra.flags[c.off],
      ...(externalId ? { externalId } : {}),
      skills,
      familySkills: this.readFamily(c.chunk, c.off),
      morale: extra.morale?.[c.off] ?? 0,
    };
  }

  private ensureIndexChunk(idx: DimIndex, ci: number): IndexChunk {
    return (idx.chunks[ci] ??= emptyIndexChunk(this.chunkSize));
  }

  private indexAt(idx: DimIndex, row: number): { prev: number; next: number } {
    const ci = Math.floor(row / this.chunkSize),
      off = row % this.chunkSize,
      c = idx.chunks[ci];
    return c ? { prev: c.prev[off], next: c.next[off] } : { prev: -1, next: -1 };
  }

  private indexPrev(idx: DimIndex, row: number): number {
    return idx.chunks[Math.floor(row / this.chunkSize)]?.prev[row % this.chunkSize] ?? -1;
  }

  private indexNext(idx: DimIndex, row: number): number {
    return idx.chunks[Math.floor(row / this.chunkSize)]?.next[row % this.chunkSize] ?? -1;
  }

  private setIndexLink(idx: DimIndex, row: number, prev: number, next: number): void {
    const ci = Math.floor(row / this.chunkSize),
      off = row % this.chunkSize,
      c = this.ensureIndexChunk(idx, ci);
    c.prev[off] = prev;
    c.next[off] = next;
  }

  private linkIndex(dim: WorkforceDimension, code: number, row: number): void {
    const idx = this.indexes.get(dim);
    if (!idx) return;
    let m = idx.heads.get(code);
    if (!m) {
      m = { head: row, tail: row };
      idx.heads.set(code, m);
    } else {
      const tail = m.tail;
      this.setIndexLink(idx, row, tail, -1);
      this.setIndexLink(idx, tail, this.indexPrev(idx, tail), row);
      m.tail = row;
      return;
    }
    this.setIndexLink(idx, row, -1, -1);
  }

  private unlinkIndex(dim: WorkforceDimension, code: number, row: number): void {
    const idx = this.indexes.get(dim);
    if (!idx) return;
    const m = idx.heads.get(code);
    if (!m) return;
    const prev = this.indexPrev(idx, row),
      next = this.indexNext(idx, row);
    if (prev !== -1) this.setIndexLink(idx, prev, this.indexPrev(idx, prev), next);
    else m.head = next;
    if (next !== -1) this.setIndexLink(idx, next, prev, this.indexNext(idx, next));
    else m.tail = prev;
    if (m.head === -1) idx.heads.delete(code);
    else if (m.tail === -1) idx.heads.delete(code);
    this.setIndexLink(idx, row, -1, -1);
  }

  private writeMorale(extra: ExtraChunk, off: number, morale: number): void {
    const arr = (extra.morale ??= new Float64Array(this.chunkSize));
    arr[off] = morale;
  }

  private readFamily(c: Chunk, off: number): number[] {
    const out = new Array<number>(WORKFORCE_FAMILY_SKILLS).fill(0),
      src = this.skillEncoding === "byte" ? c.family : this.skillEncoding === "float32" ? c.familyF32 : c.familyF64;
    if (!src) return out;
    const base = off * WORKFORCE_FAMILY_SKILLS;
    for (let k = 0; k < WORKFORCE_FAMILY_SKILLS; k++) out[k] = src[base + k];
    return out;
  }

  private writeFamily(c: Chunk, off: number, values: readonly number[]): void {
    const size = this.chunkSize * WORKFORCE_FAMILY_SKILLS;
    if (this.skillEncoding === "byte") {
      const dst = (c.family ??= new Uint8Array(size)),
        base = off * WORKFORCE_FAMILY_SKILLS;
      for (let k = 0; k < WORKFORCE_FAMILY_SKILLS; k++) {
        const v = values[k] ?? 0;
        dst[base + k] = Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
      }
      return;
    }
    const dst = this.skillEncoding === "float32" ? (c.familyF32 ??= new Float32Array(size)) : (c.familyF64 ??= new Float64Array(size)),
      base = off * WORKFORCE_FAMILY_SKILLS;
    for (let k = 0; k < WORKFORCE_FAMILY_SKILLS; k++) {
      const v = values[k] ?? 0;
      dst[base + k] = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
    }
  }

  private writeSkills(c: Chunk, off: number, values: readonly number[]): void {
    const base = off * WORKFORCE_SKILLS;
    if (this.skillEncoding === "byte") {
      for (let k = 0; k < WORKFORCE_SKILLS; k++) {
        const v = values[k] ?? 0;
        c.skills[base + k] = Math.max(0, Math.min(100, Math.round(v)));
      }
      return;
    }
    const dst = this.skillEncoding === "float32" ? c.skillsF32! : c.skillsF64!;
    for (let k = 0; k < WORKFORCE_SKILLS; k++) {
      const v = values[k] ?? 0;
      dst[base + k] = Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
    }
  }

  private bump(dim: WorkforceDimension, code: number, dCount: number, dSalary: number): void {
    this.bumpMap(this.dimensions[dim], code, dCount, dSalary);
  }

  private bumpMap(map: Map<number, Bucket>, code: number, dCount: number, dSalary: number): void {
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
