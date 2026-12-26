// [#321] Optional Rust/WASM challenger for the columnar workforce prototype.
// The TypeScript Workforce stays the reference implementation. Callers opt in through FEATURES.rustWorkforce or the
// benchmark flag; normal game play never loads this module. No Node or browser APIs are used here.
import type { Bucket, EmployeeInput, EmployeeRow, WorkforceDimension } from "./workforce";
import { WORKFORCE_CHUNK } from "./workforce";

export interface RustWorkforceStore {
  readonly chunkSize: number;
  readonly count: number;
  readonly capacityUsed: number;
  readonly totalSalary: number;
  readonly chunkCount: number;
  add(input: EmployeeInput): number;
  remove(id: number): boolean;
  setSalary(id: number, salary: number): number;
  setTeam(id: number, team: number): boolean;
  setRole(id: number, role: number): boolean;
  setStatus(id: number, status: number): boolean;
  setSkills(id: number, skills: readonly number[]): boolean;
  get(id: number): EmployeeRow | undefined;
  buckets(dim: WorkforceDimension): Map<number, Bucket>;
  scan(dim: WorkforceDimension): Map<number, Bucket>;
  scanSalary(): { count: number; salary: number };
  reconcile(): { ok: boolean; errors: string[] };
  approxBytes(): number;
  dispose(): void;
}

export interface RustWorkforceKernel {
  /** One-shot scan: copies inputs into Wasm memory, scans and frees them. */
  scanSalary(active: Uint8Array, salaries: Float64Array): { count: number; salary: number };
  scanGrouped(
    active: Uint8Array,
    codes: Uint32Array,
    salaries: Float64Array,
    groups: number,
  ): { count: number; counts: Uint32Array; salaries: Float64Array };
  /** Keep copied columns in Wasm memory across repeated scans (steady-state kernel benchmark). */
  createColumns(active: Uint8Array, codes: Uint32Array, salaries: Float64Array, groups: number): RustWorkforceColumns;
  /** Full Rust challenger for the isolated Workforce store, keeping its columns and maps in Wasm memory. */
  createWorkforce(chunkSize?: number): RustWorkforceStore;
  /** Current size of the Wasm module's resident linear memory. */
  memoryBytes(): number;
}

export interface RustWorkforceColumns {
  readonly length: number;
  readonly groups: number;
  scanSalary(): { count: number; salary: number };
  scanGrouped(): { count: number; counts: Uint32Array; salaries: Float64Array };
  dispose(): void;
}

interface Exports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  free(ptr: number, len: number): void;
  scan_salary(active: number, salaries: number, len: number, outSalary: number): number;
  scan_grouped(active: number, codes: number, salaries: number, len: number, groups: number, outCount: number, outSalary: number): number;
  store_new(chunkSize: number): number;
  store_free(store: number): void;
  store_add(store: number, role: number, team: number, office: number, salary: number, status: number, skills: number): number;
  store_remove(store: number, id: number): number;
  store_set_salary(store: number, id: number, salary: number): number;
  store_set_team(store: number, id: number, team: number): number;
  store_set_role(store: number, id: number, role: number): number;
  store_set_status(store: number, id: number, status: number): number;
  store_set_skills(store: number, id: number, skills: number): number;
  store_get(store: number, id: number): number;
  store_row_ptr(store: number): number;
  store_count(store: number): number;
  store_capacity_used(store: number): number;
  store_total_salary(store: number): number;
  store_chunk_count(store: number): number;
  store_approx_bytes(store: number): number;
  store_export_buckets(store: number, dim: number): number;
  store_export_scan(store: number, dim: number): number;
  store_out_codes_ptr(store: number): number;
  store_out_counts_ptr(store: number): number;
  store_out_salaries_ptr(store: number): number;
  store_scan_salary(store: number): number;
  store_reconcile(store: number): number;
}

const BAD_GROUP = 0xffffffff;
const MAX_CODE = 0xffffffff;
const isCode = (v: number) => Number.isInteger(v) && v >= 0 && v <= MAX_CODE;
const dimIndex = (dim: WorkforceDimension) => (dim === "role" ? 0 : dim === "team" ? 1 : dim === "office" ? 2 : -1);
const SKILLS = 13;

export async function instantiateRustWorkforce(source: WebAssembly.Module | BufferSource): Promise<RustWorkforceKernel> {
  const instance =
    source instanceof WebAssembly.Module
      ? await WebAssembly.instantiate(source, {})
      : (await WebAssembly.instantiate(source as BufferSource, {})).instance;
  const ex = instance.exports as unknown as Exports;
  const mem = () => ex.memory.buffer;

  const makeColumns = (active: Uint8Array, codes: Uint32Array, salaries: Float64Array, groups: number): RustWorkforceColumns => {
    const n = active.length;
    if (codes.length !== n || salaries.length !== n) throw new Error("Column lengths differ");
    if (!Number.isInteger(groups) || groups < 0) throw new Error("Invalid group count");
    const bytes = {
      active: n,
      codes: n * 4,
      salaries: n * 8,
      outCount: groups * 4,
      outSalaries: groups * 8,
      outSalary: 8,
    };
    const ptr = {
      active: ex.alloc(bytes.active),
      codes: ex.alloc(bytes.codes),
      salaries: ex.alloc(bytes.salaries),
      outCount: ex.alloc(bytes.outCount),
      outSalaries: ex.alloc(bytes.outSalaries),
      outSalary: ex.alloc(bytes.outSalary),
    };
    // Allocate every buffer before making views: an allocation may grow memory and detach earlier views.
    new Uint8Array(mem(), ptr.active, n).set(active);
    new Uint32Array(mem(), ptr.codes, n).set(codes);
    new Float64Array(mem(), ptr.salaries, n).set(salaries);
    let disposed = false;
    const live = () => {
      if (disposed) throw new Error("Rust workforce columns already disposed");
    };
    return {
      length: n,
      groups,
      scanSalary() {
        live();
        const count = ex.scan_salary(ptr.active, ptr.salaries, n, ptr.outSalary);
        return { count, salary: new Float64Array(mem(), ptr.outSalary, 1)[0] };
      },
      scanGrouped() {
        live();
        const total = ex.scan_grouped(ptr.active, ptr.codes, ptr.salaries, n, groups, ptr.outCount, ptr.outSalaries);
        // WebAssembly i32 exports arrive signed in JS: u32::MAX is -1 here.
        if (total >>> 0 === BAD_GROUP) throw new Error("Rust workforce: group code out of range");
        return {
          count: total >>> 0,
          counts: new Uint32Array(mem(), ptr.outCount, groups).slice(),
          salaries: new Float64Array(mem(), ptr.outSalaries, groups).slice(),
        };
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        ex.free(ptr.active, bytes.active);
        ex.free(ptr.codes, bytes.codes);
        ex.free(ptr.salaries, bytes.salaries);
        ex.free(ptr.outCount, bytes.outCount);
        ex.free(ptr.outSalaries, bytes.outSalaries);
        ex.free(ptr.outSalary, bytes.outSalary);
      },
    };
  };

  return {
    scanSalary(active, salaries) {
      if (salaries.length !== active.length) throw new Error("Column lengths differ");
      const n = active.length,
        a = ex.alloc(n),
        s = ex.alloc(n * 8),
        out = ex.alloc(8);
      try {
        new Uint8Array(mem(), a, n).set(active);
        new Float64Array(mem(), s, n).set(salaries);
        const count = ex.scan_salary(a, s, n, out);
        return { count, salary: new Float64Array(mem(), out, 1)[0] };
      } finally {
        ex.free(a, n);
        ex.free(s, n * 8);
        ex.free(out, 8);
      }
    },
    scanGrouped(active, codes, salaries, groups) {
      const columns = makeColumns(active, codes, salaries, groups);
      try {
        return columns.scanGrouped();
      } finally {
        columns.dispose();
      }
    },
    createColumns: makeColumns,
    createWorkforce(chunkSize = WORKFORCE_CHUNK) {
      if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > 65535) throw new Error("Invalid workforce chunk size");
      const store = ex.store_new(chunkSize) >>> 0;
      let disposed = false;
      const live = () => {
        if (disposed) throw new Error("Rust workforce store already disposed");
      };
      const validId = (id: number) => Number.isInteger(id) && id >= 0 && id <= MAX_CODE;
      const readOutMap = (len: number) => {
        const out = new Map<number, Bucket>();
        if (!len) return out;
        const ptrCodes = ex.store_out_codes_ptr(store) >>> 0,
          ptrCounts = ex.store_out_counts_ptr(store) >>> 0,
          ptrSalaries = ex.store_out_salaries_ptr(store) >>> 0;
        const codes = new Uint32Array(mem(), ptrCodes, len),
          counts = new Uint32Array(mem(), ptrCounts, len),
          salaries = new Float64Array(mem(), ptrSalaries, len);
        for (let i = 0; i < len; i++) out.set(codes[i], { count: counts[i], salary: salaries[i] });
        return out;
      };
      return {
        chunkSize,
        get count() {
          live();
          return ex.store_count(store) >>> 0;
        },
        get capacityUsed() {
          live();
          return ex.store_capacity_used(store) >>> 0;
        },
        get totalSalary() {
          live();
          return ex.store_total_salary(store);
        },
        get chunkCount() {
          live();
          return ex.store_chunk_count(store) >>> 0;
        },
        add(input) {
          live();
          if (!Number.isSafeInteger(input.salary) || input.salary < 0) throw new Error("Salary must be a non-negative safe integer");
          if (!isCode(input.role) || !isCode(input.team) || !isCode(input.office)) throw new Error("Dictionary code out of Uint32 range");
          if (input.status !== undefined && (!Number.isInteger(input.status) || input.status < 0 || input.status > 255))
            throw new Error("Status must be an integer between 0 and 255");
          let sp = 0;
          if (input.skills) {
            sp = ex.alloc(SKILLS * 8) >>> 0;
            const vals = new Float64Array(mem(), sp, SKILLS);
            for (let k = 0; k < SKILLS; k++) vals[k] = input.skills[k] ?? 0;
          }
          let id: number;
          try {
            id = ex.store_add(store, input.role, input.team, input.office, input.salary, input.status ?? 0, sp);
          } finally {
            if (sp) ex.free(sp, SKILLS * 8);
          }
          if (id < 0) {
            if (id === -1) throw new Error("Salary must be a non-negative safe integer");
            if (id === -2) throw new Error("Salary total exceeds exact safe integer range");
            if (id === -3) throw new Error("Status must be an integer between 0 and 255");
            throw new Error("Workforce row could not be added");
          }
          return id;
        },
        remove(id) {
          live();
          if (!validId(id)) return false;
          return ex.store_remove(store, id) >>> 0 === 1;
        },
        setSalary(id, salary) {
          live();
          if (!Number.isSafeInteger(salary) || salary < 0) throw new Error("Salary must be a non-negative safe integer");
          if (!validId(id)) return 0;
          const delta = ex.store_set_salary(store, id, salary);
          if (Number.isNaN(delta)) throw new Error("Salary total exceeds exact safe integer range");
          return delta;
        },
        setTeam(id, team) {
          live();
          if (!isCode(team)) throw new Error("Dictionary code out of Uint32 range");
          if (!validId(id)) return false;
          return ex.store_set_team(store, id, team) >>> 0 === 1;
        },
        setRole(id, role) {
          live();
          if (!isCode(role)) throw new Error("Dictionary code out of Uint32 range");
          if (!validId(id)) return false;
          return ex.store_set_role(store, id, role) >>> 0 === 1;
        },
        setStatus(id, status) {
          live();
          if (!Number.isInteger(status) || status < 0 || status > 255) throw new Error("Status must be an integer between 0 and 255");
          if (!validId(id)) return false;
          return ex.store_set_status(store, id, status) >>> 0 === 1;
        },
        setSkills(id, skills) {
          live();
          if (!validId(id)) return false;
          const sp = ex.alloc(SKILLS * 8) >>> 0;
          try {
            const vals = new Float64Array(mem(), sp, SKILLS);
            for (let k = 0; k < SKILLS; k++) vals[k] = skills[k] ?? 0;
            return ex.store_set_skills(store, id, sp) >>> 0 === 1;
          } finally {
            ex.free(sp, SKILLS * 8);
          }
        },
        get(id) {
          live();
          if (!validId(id)) return undefined;
          if (ex.store_get(store, id) >>> 0 === 0) return undefined;
          const ptr = ex.store_row_ptr(store) >>> 0,
            dv = new DataView(mem(), ptr),
            skills = Array.from(new Uint8Array(mem(), ptr + 21, SKILLS));
          return {
            id,
            salary: dv.getFloat64(0, true),
            role: dv.getUint32(8, true),
            team: dv.getUint32(12, true),
            office: dv.getUint32(16, true),
            status: dv.getUint8(20),
            skills,
          };
        },
        buckets(dim) {
          live();
          const d = dimIndex(dim);
          if (d < 0) throw new Error("Unknown workforce dimension");
          return readOutMap(ex.store_export_buckets(store, d) >>> 0);
        },
        scan(dim) {
          live();
          const d = dimIndex(dim);
          if (d < 0) throw new Error("Unknown workforce dimension");
          return readOutMap(ex.store_export_scan(store, d) >>> 0);
        },
        scanSalary() {
          live();
          const count = ex.store_scan_salary(store) >>> 0,
            ptr = ex.store_row_ptr(store) >>> 0;
          return { count, salary: new DataView(mem(), ptr).getFloat64(0, true) };
        },
        reconcile() {
          live();
          const errors = ex.store_reconcile(store) >>> 0;
          return errors ? { ok: false, errors: [`${errors} reconciliation mismatch(es)`] } : { ok: true, errors: [] };
        },
        approxBytes() {
          live();
          return ex.store_approx_bytes(store);
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          ex.store_free(store);
        },
      };
    },
    memoryBytes: () => ex.memory.buffer.byteLength,
  };
}
