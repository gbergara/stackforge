// [#321] Optional Rust/WASM challenger for the columnar workforce prototype.
// The TypeScript Workforce stays the reference implementation. Callers opt in through FEATURES.rustWorkforce or the
// benchmark flag; normal game play never loads this module. No Node or browser APIs are used here.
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
}

const BAD_GROUP = 0xffffffff;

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
    memoryBytes: () => ex.memory.buffer.byteLength,
  };
}
