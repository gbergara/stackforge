// [#321] Columnar workforce foundation: stable IDs, chunk boundaries, incremental totals and exact reconciliation.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FEATURES } from "./features";
import { CodeDictionary, WORKFORCE_SKILLS, Workforce, workforceTotals } from "./workforce";
import { instantiateRustWorkforce } from "./workforceRust";

describe("[#321] columnar workforce", () => {
  it("dictionary-encodes repeated values and allocates typed chunks", () => {
    const roles = new CodeDictionary(),
      teams = new CodeDictionary();
    const backend = roles.code("backend"),
      support = roles.code("support");
    expect(roles.code("backend")).toBe(backend);
    expect(roles.name(support)).toBe("support");
    expect(roles.size).toBe(2);

    const w = new Workforce(4);
    for (let i = 0; i < 10; i++) w.add({ role: i % 2 ? support : backend, team: teams.code(`t${i % 3}`), office: 0, salary: 1000 + i });
    expect(w.chunkCount).toBe(3);
    expect(w.count).toBe(10);
    expect(w.capacityUsed).toBe(10);
    expect(w.totalSalary).toBe(10_045);
    expect(w.buckets("role").get(backend)).toEqual({ count: 5, salary: 5020 });
    expect(w.buckets("role").get(support)).toEqual({ count: 5, salary: 5025 });
    expect(w.reconcile().ok).toBe(true);
  });

  it("keeps ids stable and totals exact across salary changes, moves, skill edits, departures and chunk boundaries", () => {
    const w = new Workforce(7);
    const expected = new Map<number, { salary: number; role: number; team: number; office: number; status: number; skills: number[] }>();
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 500; i++) {
      const row = {
        salary: 1500 + (next() % 4000),
        role: next() % 12,
        team: next() % 40,
        office: next() % 6,
        status: next() % 4,
        skills: Array.from({ length: WORKFORCE_SKILLS }, () => next() % 101),
      };
      const id = w.add(row);
      expect(id).toBe(i);
      expected.set(id, { ...row, skills: [...row.skills] });
    }
    // churn on existing rows, including the first and last rows and a chunk boundary
    for (const id of [0, 6, 7, 13, 250, 499]) {
      const row = expected.get(id)!;
      const delta = (next() % 2000) - 1000;
      expect(w.setSalary(id, row.salary + delta)).toBe(delta);
      row.salary += delta;
      const team = (row.team + 7) % 40;
      expect(w.setTeam(id, team)).toBe(true);
      row.team = team;
      const role = (row.role + 5) % 12;
      expect(w.setRole(id, role)).toBe(true);
      row.role = role;
      row.status = 3;
      w.setStatus(id, 3);
      row.skills[0] = (row.skills[0] + 17) % 101;
      w.setSkills(id, row.skills);
      expect(w.get(id)).toMatchObject({ id, ...row, skills: row.skills });
    }
    for (const id of [2, 9, 14, 15, 100, 498]) {
      expect(w.remove(id)).toBe(true);
      expected.delete(id);
      expect(w.remove(id)).toBe(false);
      expect(w.get(id)).toBeUndefined();
    }
    // a departed slot is never overwritten by the next hire
    expect(w.add({ role: 0, team: 0, office: 0, salary: 900 })).toBe(500);
    expected.set(500, { role: 0, team: 0, office: 0, salary: 900, status: 0, skills: Array(WORKFORCE_SKILLS).fill(0) });

    const scan = w.scanSalary();
    expect(scan.count).toBe(expected.size);
    expect(scan.salary).toBe([...expected.values()].reduce((a, x) => a + x.salary, 0));
    expect(w.reconcile()).toEqual({ ok: true, errors: [] });
    const totals = workforceTotals(w);
    expect(totals.count).toBe(expected.size);
    expect(totals.byTeam).toEqual(w.scan("team"));
    expect(totals.byRole).toEqual(w.scan("role"));
    expect(totals.byOffice).toEqual(w.scan("office"));
  });

  it("accepts 32-bit team codes and keeps fractional or unsafe salaries out", () => {
    const w = new Workforce(3);
    const id = w.add({ role: 1, team: 100_000, office: 20_000, salary: 1500, status: 255 });
    expect(w.get(id)?.team).toBe(100_000);
    expect(w.buckets("team").get(100_000)).toEqual({ count: 1, salary: 1500 });
    expect(() => w.setSalary(id, 1500.5)).toThrow(/Salary/);
    expect(() => w.setTeam(id, 2.5)).toThrow(/range/);
    expect(w.reconcile().ok).toBe(true);
  });

  it("enforces exact safe payroll sums, Uint32 code bounds and reconciliation after removal", () => {
    const w = new Workforce(4);
    const maxId = w.add({ role: 0xffffffff, team: 0xffffffff, office: 0, salary: 0 });
    expect(w.get(maxId)).toMatchObject({ role: 0xffffffff, team: 0xffffffff, salary: 0 });
    expect(() => w.add({ role: 0x100000000, team: 0, office: 0, salary: 0 })).toThrow(/range/);
    expect(() => w.add({ role: 0, team: -1, office: 0, salary: 0 })).toThrow(/range/);

    const empty = new Workforce(2);
    const a = empty.add({ role: 0, team: 0, office: 0, salary: Number.MAX_SAFE_INTEGER });
    expect(empty.totalSalary).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => empty.add({ role: 0, team: 0, office: 0, salary: 1 })).toThrow(/safe integer/);
    const b = empty.add({ role: 0, team: 0, office: 0, salary: 0 });
    expect(empty.count).toBe(2); // failed add did not mutate the roster
    expect(() => empty.setSalary(b, 1)).toThrow(/safe integer/);
    expect(empty.get(b)?.salary).toBe(0); // failed update did not mutate the row
    expect(empty.reconcile().ok).toBe(true);

    const c = empty.add({ role: 0, team: 0, office: 0, salary: 0 });
    expect(empty.remove(a)).toBe(true);
    expect(empty.remove(c)).toBe(true);
    expect(empty.count).toBe(1);
    expect(empty.totalSalary).toBe(0);
    expect(empty.reconcile()).toEqual({ ok: true, errors: [] });
  });
  it("materialises rows lazily and rejects invalid input", () => {
    const w = new Workforce(2);
    w.add({ role: 1, team: 2, office: 3, salary: 1235, skills: [1, 2, 300] });
    expect(w.get(0)).toEqual({
      id: 0,
      salary: 1235,
      role: 1,
      team: 2,
      office: 3,
      status: 0,
      skills: [1, 2, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    });
    expect(() => w.add({ role: 1, team: 2, office: 3, salary: -1 })).toThrow(/Salary/);
    expect(() => w.add({ role: 1, team: 2, office: 3, salary: 1.5 })).toThrow(/Salary/);
    expect(() => w.add({ role: 1.5, team: 2, office: 3, salary: 1 })).toThrow(/range/);
    expect(() => w.add({ role: 1, team: 100_000, office: 3, salary: 1 })).not.toThrow();
    expect(() => w.add({ role: 1, team: 2, office: 3, salary: 1, status: 256 })).toThrow(/Status/);
    expect(() => new Workforce(0)).toThrow(/chunk/);
  });

  it("maintains O(1) team/role/office member indexes through moves, departures and rehires", () => {
    const w = new Workforce(3),
      expected = new Map<number, { role: number; team: number; office: number }>();
    let seed = 7;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 60; i++) {
      const row = { role: next() % 5, team: next() % 7, office: next() % 3 };
      const id = w.add({ ...row, salary: 1000 + i });
      expected.set(id, row);
    }
    for (const id of [0, 9, 15, 31, 59]) {
      const row = expected.get(id)!;
      const team = (row.team + 3) % 7,
        role = (row.role + 2) % 5,
        office = (row.office + 1) % 3;
      expect(w.setTeam(id, team)).toBe(true);
      expect(w.setRole(id, role)).toBe(true);
      expect(w.setOffice(id, office)).toBe(true);
      expected.set(id, { team, role, office });
    }
    for (const id of [2, 8, 14, 27, 43]) {
      expect(w.remove(id)).toBe(true);
      expected.delete(id);
      expect([...w.members("team", expected.get(id)?.team ?? 0)]).not.toContain(id);
    }
    const rehire = w.add({ role: 1, team: 2, office: 0, salary: 1800 });
    expected.set(rehire, { role: 1, team: 2, office: 0 });

    for (const dim of ["role", "team", "office"] as const) {
      const codes = new Set([...expected.values()].map((r) => r[dim]));
      let total = 0;
      for (const code of codes) {
        const want = [...expected].filter(([, r]) => r[dim] === code).map(([id]) => id);
        const got = [...w.members(dim, code)].sort((a, b) => a - b);
        expect(got).toEqual(want);
        total += got.length;
      }
      expect(total).toBe(expected.size);
      expect(w.buckets(dim).size).toBe(codes.size);
    }
    expect(w.indexBytes()).toBeGreaterThan(0);
    expect(w.totalBytes()).toBe(w.approxBytes() + w.indexBytes() + w.extraBytes());
    expect(w.reconcile()).toEqual({ ok: true, errors: [] });

    const teamOnly = new Workforce(2, { indexedDims: ["team"] });
    expect(teamOnly.indexedDimensions).toEqual(["team"]);
    const id = teamOnly.add({ role: 0, team: 4, office: 0, salary: 1200 });
    expect([...teamOnly.members("team", 4)]).toEqual([id]);
    expect(() => [...teamOnly.members("role", 0)]).toThrow(/not enabled/);
    expect(teamOnly.reconcile()).toEqual({ ok: true, errors: [] });
  });

  it("stores stable external ids, legal entities and status flags with incremental entity totals", () => {
    const w = new Workforce(3);
    const a = w.add({ role: 1, team: 2, office: 0, salary: 2000, externalId: "me", entity: 4, flags: 1 | 2 });
    const b = w.add({ role: 1, team: 2, office: 0, salary: 1500, externalId: "p1", entity: 4 });
    const c = w.add({ role: 2, team: 2, office: 0, salary: 1000, externalId: "p2", entity: 9, flags: 16 });
    expect(w.rowOfId("me")).toBe(a);
    expect(w.rowOfId("missing")).toBeUndefined();
    expect(w.externalIdOf(a)).toBe("me");
    expect(w.externalIdOf(b)).toBe("p1");
    expect(w.getExtended(a)).toMatchObject({ id: a, salary: 2000, externalId: "me", entity: 4, flags: 3 });
    expect(w.getExtended(b)).toMatchObject({ externalId: "p1", entity: 4, flags: 0 });
    expect(w.entityOf(a)).toBe(4);
    expect(w.flagsOf(c)).toBe(16);
    expect(w.entityBuckets()).toEqual(
      new Map([
        [4, { count: 2, salary: 3500 }],
        [9, { count: 1, salary: 1000 }],
      ]),
    );

    expect(() => w.add({ role: 0, team: 0, office: 0, salary: 900, externalId: "p1" })).toThrow(/Duplicate external id/);
    expect(w.count).toBe(3);
    expect(w.capacityUsed).toBe(3);
    expect(w.totalSalary).toBe(4500);
    expect(() => w.add({ role: 0, team: 0, office: 0, salary: 900, flags: 65536 })).toThrow(/Flags/);
    expect(() => w.add({ role: 0, team: 0, office: 0, salary: 900, entity: -1 })).toThrow(/range/);

    expect(w.setSalary(b, 1800)).toBe(300);
    expect(w.setEntity(c, 4)).toBe(true);
    expect(w.setEntity(c, 4)).toBe(false);
    expect(w.setFlags(c, 4 | 16)).toBe(true);
    expect(w.setFlags(c, 4 | 16)).toBe(false);
    expect(w.entityBuckets()).toEqual(new Map([[4, { count: 3, salary: 4800 }]]));
    expect(w.setEntity(999, 1)).toBe(false);
    expect(w.reconcile()).toEqual({ ok: true, errors: [] });

    expect(w.remove(a)).toBe(true);
    expect(w.getExtended(a)).toBeUndefined();
    expect(w.entityOf(a)).toBeUndefined();
    expect(w.flagsOf(a)).toBeUndefined();
    expect(w.externalIdOf(a)).toBe("me"); // identity stays reserved and stable after departure
    expect(w.rowOfId("me")).toBe(a);
    expect(() => w.add({ role: 0, team: 0, office: 0, salary: 100, externalId: "me" })).toThrow(/Duplicate external id/);
    expect(w.entityBuckets()).toEqual(new Map([[4, { count: 2, salary: 2800 }]]));
    expect(w.reconcile()).toEqual({ ok: true, errors: [] });
  });

  it("supports byte, float32 and exact float64 skill encodings with honest memory accounting", () => {
    const vals = [42.123456789, 0, 100, 99.999, 50.0004, 12.5, 73.3333333, 0.125, 88.8888, 1.0001, 64.647, 33.3333, 7.77777];
    const byte = new Workforce(2),
      f32 = new Workforce(2, { skillEncoding: "float32" }),
      f64 = new Workforce(2, { skillEncoding: "float64" });
    expect([byte.skillEncoding, f32.skillEncoding, f64.skillEncoding]).toEqual(["byte", "float32", "float64"]);
    for (const w of [byte, f32, f64]) w.add({ role: 1, team: 2, office: 3, salary: 1000, skills: vals });
    expect(f64.get(0)!.skills).toEqual(vals);
    expect(byte.get(0)!.skills).toEqual(vals.map((v) => Math.max(0, Math.min(100, Math.round(v)))));
    const f32Skills = f32.get(0)!.skills;
    expect(f32Skills.some((v, k) => v !== vals[k])).toBe(true);
    expect(Math.max(...f32Skills.map((v, k) => Math.abs(v - vals[k])))).toBeLessThan(1e-4);
    expect([byte.approxBytes(), f32.approxBytes(), f64.approxBytes()]).toEqual([70, 148, 252]); // 2 rows × (base + 13 skill values)
    const next = vals.map((v, k) => (k === 0 ? 11.111111 : v));
    expect(f64.setSkills(0, next)).toBe(true);
    expect(f64.get(0)!.skills).toEqual(next);
    expect(f32.setSkills(0, next)).toBe(true);
    expect(f32.get(0)!.skills[0]).toBeCloseTo(11.111111, 5);
    expect(() => new Workforce(2, { skillEncoding: "nope" as never })).toThrow(/skill encoding/);
  });

  it("stores 4 primary family skills with the same configurable precision", () => {
    const fam = [42.123456789, 0, 100, 50.0004];
    const byte = new Workforce(2),
      f32 = new Workforce(2, { skillEncoding: "float32" }),
      f64 = new Workforce(2, { skillEncoding: "float64" });
    for (const w of [byte, f32, f64]) w.add({ role: 1, team: 2, office: 3, salary: 1000, familySkills: fam });
    expect(f64.getExtended(0)!.familySkills).toEqual(fam);
    expect(byte.getExtended(0)!.familySkills).toEqual([42, 0, 100, 50]);
    const f32Fam = f32.getExtended(0)!.familySkills;
    expect(f32Fam.some((v, k) => v !== fam[k])).toBe(true);
    expect(Math.max(...f32Fam.map((v, k) => Math.abs(v - fam[k])))).toBeLessThan(1e-4);
    expect([byte.approxBytes(), f32.approxBytes(), f64.approxBytes()]).toEqual([78, 180, 316]);
    const next = [1.25, 2.5, 3.75, 4.125];
    expect(f64.setFamilySkills(0, next)).toBe(true);
    expect(f64.getExtended(0)!.familySkills).toEqual(next);
    expect(byte.setFamilySkills(0, next)).toBe(true);
    expect(byte.getExtended(0)!.familySkills).toEqual([1, 3, 4, 4]);
  });

  it("stores only used rows in the tail chunk and restores full chunk capacity", () => {
    const w = new Workforce(5);
    for (let i = 0; i < 7; i++)
      w.add({ role: i, team: i % 2, office: 0, salary: 1000 + i, skills: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] });
    const exported = w.exportChunks();
    expect(exported.chunks["c0.salary"].byteLength).toBe(5 * 8);
    expect(exported.chunks["c1.salary"].byteLength).toBe(2 * 8);
    expect(exported.chunks["c1.role"].byteLength).toBe(2 * 4);
    expect(exported.chunks["c1.skills"].byteLength).toBe(2 * WORKFORCE_SKILLS);
    expect(exported.chunks["c1.flags"].byteLength).toBe(2 * 2);
    const restored = Workforce.fromChunks(exported.meta, exported.chunks);
    expect(restored.capacityUsed).toBe(7);
    expect(restored.chunkCount).toBe(2);
    expect(restored.reconcile()).toEqual({ ok: true, errors: [] });
    for (let i = 0; i < 7; i++) expect(restored.rowSnapshot(i)).toEqual(w.rowSnapshot(i));
  });

  it("[#321] optional Rust/WASM kernel matches the TS reference exactly and stays behind a flag", async () => {
    expect(FEATURES.rustWorkforce).toBe(false);
    const bytes = readFileSync(fileURLToPath(new URL("./rust/workforce_kernel.wasm", import.meta.url)));
    const kernel = await instantiateRustWorkforce(bytes as unknown as BufferSource);
    const w = new Workforce(7),
      groups = 17;
    for (let i = 0; i < 500; i++) w.add({ role: i % 5, team: i % groups, office: i % 3, salary: 1500 + (i % 4000) });
    for (let i = 0; i < 500; i += 13) w.remove(i);
    const cols = w.columns(),
      expectedSalary = w.scanSalary(),
      expectedTeam = w.scan("team");
    expect(kernel.scanSalary(cols.active, cols.salary)).toEqual(expectedSalary);
    const oneShot = kernel.scanGrouped(cols.active, cols.team, cols.salary, groups);
    expect(oneShot.count).toBe(expectedSalary.count);
    const steady = kernel.createColumns(cols.active, cols.team, cols.salary, groups);
    expect(steady.scanSalary()).toEqual(expectedSalary);
    expect(steady.scanGrouped().counts).toEqual(oneShot.counts);
    expect(steady.scanGrouped().salaries).toEqual(oneShot.salaries);
    for (let g = 0; g < groups; g++) {
      expect({ count: oneShot.counts[g], salary: oneShot.salaries[g] }).toEqual(expectedTeam.get(g) ?? { count: 0, salary: 0 });
    }
    steady.dispose();
    expect(() => steady.scanSalary()).toThrow(/disposed/);
    expect(() => kernel.scanGrouped(cols.active, cols.team, cols.salary, 10)).toThrow(/out of range/);
  });

  it("[#321] full Rust/WASM Workforce store matches every TS operation", async () => {
    const bytes = readFileSync(fileURLToPath(new URL("./rust/workforce_kernel.wasm", import.meta.url)));
    const kernel = await instantiateRustWorkforce(bytes as unknown as BufferSource);
    const ts = new Workforce(7),
      rust = kernel.createWorkforce(7);
    const norm = (m: Map<number, { count: number; salary: number }>) => [...m].sort((a, b) => a[0] - b[0]);
    const expectSame = () => {
      expect(rust.count).toBe(ts.count);
      expect(rust.capacityUsed).toBe(ts.capacityUsed);
      expect(rust.totalSalary).toBe(ts.totalSalary);
      expect(rust.chunkCount).toBe(ts.chunkCount);
      expect(rust.approxBytes()).toBe(ts.approxBytes());
      expect(rust.scanSalary()).toEqual(ts.scanSalary());
      for (const dim of ["role", "team", "office"] as const) {
        expect(norm(rust.buckets(dim))).toEqual(norm(ts.buckets(dim)));
        expect(norm(rust.scan(dim))).toEqual(norm(ts.scan(dim)));
      }
      expect(rust.reconcile()).toEqual({ ok: true, errors: [] });
    };
    let seed = 42;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 500; i++) {
      const row = {
        salary: 1500 + (next() % 4000),
        role: next() % 12,
        team: next() % 40,
        office: next() % 6,
        status: next() % 4,
        skills: Array.from({ length: WORKFORCE_SKILLS }, () => next() % 101),
      };
      expect(rust.add(row)).toBe(ts.add(row));
      if (i === 0 || i === 6 || i === 499) expect(rust.get(i)).toEqual(ts.get(i));
    }
    expectSame();
    for (const id of [0, 6, 7, 13, 250, 499]) {
      const row = ts.get(id)!,
        delta = (next() % 2000) - 1000;
      expect(rust.setSalary(id, row.salary + delta)).toBe(ts.setSalary(id, row.salary + delta));
      const team = (row.team + 7) % 40;
      expect(rust.setTeam(id, team)).toBe(ts.setTeam(id, team));
      const role = (row.role + 5) % 12;
      expect(rust.setRole(id, role)).toBe(ts.setRole(id, role));
      expect(rust.setStatus(id, 3)).toBe(ts.setStatus(id, 3));
      const skills = row.skills.map((v, k) => (k === 0 ? Math.min(100, v + 17) : v));
      expect(rust.setSkills(id, skills)).toBe(ts.setSkills(id, skills));
      expect(rust.get(id)).toEqual(ts.get(id));
    }
    for (const id of [2, 9, 14, 15, 100, 498]) {
      expect(rust.remove(id)).toBe(ts.remove(id));
      expect(rust.remove(id)).toBe(ts.remove(id));
      expect(rust.get(id)).toEqual(ts.get(id));
    }
    const extra = { salary: 900, role: 0, team: 0, office: 0 };
    expect(rust.add(extra)).toBe(ts.add(extra));
    expectSame();
    expect(rust.scanSalary()).toEqual({ count: 495, salary: ts.totalSalary });
    expect(() => rust.setSalary(1, 1.5)).toThrow(/Salary/);
    expect(() => rust.setTeam(1, 2.5)).toThrow(/range/);
    expect(() => rust.add({ role: 5e9, team: 0, office: 0, salary: 1 })).toThrow(/range/);
    expect(() => rust.add({ role: 0, team: 0, office: 0, salary: 1, status: 256 })).toThrow(/Status/);
    const huge = kernel.createWorkforce(2);
    expect(huge.add({ role: 0, team: 0, office: 0, salary: Number.MAX_SAFE_INTEGER })).toBe(0);
    expect(() => huge.add({ role: 0, team: 0, office: 0, salary: 1 })).toThrow(/safe integer/);
    expect(huge.reconcile().ok).toBe(true);
    huge.dispose();
    expect(() => huge.count).toThrow(/disposed/);
    rust.dispose();
  });
});
