// [#321] Stage 3 workforce chunk snapshots: encode/decode exact Workforce state, delta chunk writes and archive copy.
import { describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";
import {
  exportChunkArchive,
  importChunkArchive,
  readChunkSnapshot,
  writeChunkSnapshot,
  type ChunkBackend,
  type ChunkManifest,
} from "./chunkSave";
import { workforceFromGame } from "./workforceAdapter";
import { workforceChunkSnapshot, workforceFromChunkSnapshot } from "./workforceSnapshot";

class MemoryBackend implements ChunkBackend {
  manifests = new Map<string, ChunkManifest>();
  chunks = new Map<string, Map<string, Uint8Array>>();
  async getManifest(gameId: string) {
    return this.manifests.get(gameId) ?? null;
  }
  async putChunk(gameId: string, hash: string, bytes: Uint8Array) {
    let game = this.chunks.get(gameId);
    if (!game) this.chunks.set(gameId, (game = new Map()));
    game.set(hash, bytes.slice());
  }
  async getChunk(gameId: string, hash: string) {
    return this.chunks.get(gameId)?.get(hash) ?? null;
  }
  async commitManifest(manifest: ChunkManifest, expectedRevision: number) {
    const current = this.manifests.get(manifest.gameId);
    if ((current?.revision ?? 0) !== expectedRevision || manifest.revision <= (current?.revision ?? 0)) return false;
    this.manifests.set(manifest.gameId, structuredClone(manifest));
    return true;
  }
}

const bucketMap = (m: Map<number, { count: number; salary: number }>) => [...m].sort((a, b) => a[0] - b[0]);

describe("[#321] workforce chunk snapshots", () => {
  it("round-trips exact Workforce state, ids, skills, entities, flags and derived indexes", () => {
    const s = fixture(80),
      mapping = workforceFromGame(s, 5, "float64"),
      w = mapping.workforce;
    // include a departed slot and a later rehire to prove stable IDs and gaps survive the round-trip
    const ids = [...mapping.rowById.values()];
    w.remove(ids[3]);
    w.setSalary(ids[4], 7777);
    w.setTeam(ids[4], (w.getExtended(ids[4])!.team + 1) % 4);
    w.setEntity(ids[4], (w.getExtended(ids[4])!.entity + 1) % 5);
    w.setFlags(ids[4], 69);
    w.setSkills(ids[4], [42.123456789, ...Array.from({ length: 12 }, (_, i) => i + 0.25)]);
    w.setFamilySkills(ids[4], [61.123456789, 22.25, 33.5, 44.75]);
    const added = w.add({
      role: 1,
      team: 2,
      office: 3,
      entity: 0,
      salary: 3100,
      status: 1,
      flags: 4,
      externalId: "extra-hire",
      skills: [9.5, 8.5, 7.5, 6.5],
    });
    expect(w.getExtended(ids[3])).toBeUndefined();

    const snap = workforceChunkSnapshot(w, { gameId: "g", day: 42, meta: { name: "SnapCo", yr: 1996 } });
    const restored = workforceFromChunkSnapshot(snap);
    expect(restored.chunkSize).toBe(5);
    expect(restored.skillEncoding).toBe("float64");
    expect(restored.count).toBe(w.count);
    expect(restored.capacityUsed).toBe(w.capacityUsed);
    expect(restored.chunkCount).toBe(w.chunkCount);
    expect(restored.totalSalary).toBe(w.totalSalary);
    expect(restored.approxBytes()).toBe(w.approxBytes());
    expect(restored.extraBytes()).toBe(w.extraBytes());
    expect(restored.indexBytes()).toBe(w.indexBytes());
    expect(restored.reconcile()).toEqual({ ok: true, errors: [] });
    for (const dim of ["role", "team", "office"] as const) expect(bucketMap(restored.buckets(dim))).toEqual(bucketMap(w.buckets(dim)));
    expect(bucketMap(restored.entityBuckets())).toEqual(bucketMap(w.entityBuckets()));
    expect(restored.indexedDimensions).toEqual(w.indexedDimensions);
    expect(restored.getExtended(ids[3])).toBeUndefined();
    expect(restored.externalIdOf(ids[3])).toBe(w.externalIdOf(ids[3]));
    expect(restored.rowOfId(w.externalIdOf(ids[3])!)).toBe(ids[3]);
    for (const id of [...ids, added]) expect(restored.rowSnapshot(id)).toEqual(w.rowSnapshot(id));
    expect(restored.rowSnapshot(added)!.skills).toEqual([9.5, 8.5, 7.5, 6.5, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(restored.rowSnapshot(ids[4])!.familySkills).toEqual([61.123456789, 22.25, 33.5, 44.75]);
  });

  it("writes only changed column chunks on a salary delta and keeps all operations working after reload", async () => {
    const s = fixture(40),
      mapping = workforceFromGame(s, 4, "float32"),
      w = mapping.workforce,
      backend = new MemoryBackend();
    const firstSnap = workforceChunkSnapshot(w, { gameId: "g", day: 1 });
    const first = await writeChunkSnapshot(backend, firstSnap);
    expect(first.committed).toBe(true);
    expect(first.written).toBe(Object.keys(firstSnap.chunks).length);

    const id = [...mapping.rowById.values()].find((x) => w.getExtended(x))!;
    w.setSalary(id, w.getExtended(id)!.salary + 100);
    const deltaSnap = workforceChunkSnapshot(w, { gameId: "g", day: 2 });
    const delta = await writeChunkSnapshot(backend, deltaSnap);
    expect(delta).toMatchObject({ committed: true, written: 1, reused: first.written - 1 });
    expect(delta.manifest.entries.find((e) => e.key.endsWith(".salary"))?.hash).not.toBe(
      first.manifest.entries.find((e) => e.key.endsWith(".salary"))?.hash,
    );

    const loadedSnap = await readChunkSnapshot(backend, "g");
    const loaded = workforceFromChunkSnapshot(loadedSnap!.snapshot);
    expect(loaded.skillEncoding).toBe("float32");
    expect(loaded.getExtended(id)!.salary).toBe(w.getExtended(id)!.salary);
    expect(loaded.reconcile()).toEqual({ ok: true, errors: [] });
    // mutating after load works with all derived indexes
    loaded.setTeam(id, (loaded.getExtended(id)!.team + 1) % 6);
    loaded.remove(id);
    expect(loaded.reconcile()).toEqual({ ok: true, errors: [] });

    // streamed archive copy decodes to the exact same workforce
    const frames: Uint8Array[] = [];
    for await (const f of exportChunkArchive(backend, "g")) frames.push(f);
    const copyBackend = new MemoryBackend();
    await importChunkArchive(
      (async function* () {
        for (const f of frames) yield f;
      })(),
      copyBackend,
      { gameId: "copy" },
    );
    const copied = workforceFromChunkSnapshot((await readChunkSnapshot(copyBackend, "copy"))!.snapshot);
    expect(copied.totalSalary).toBe(w.totalSalary);
    expect(copied.reconcile()).toEqual({ ok: true, errors: [] });
    expect(() => workforceFromChunkSnapshot({ chunks: { "bad/meta": new Uint8Array([1, 2]) } })).toThrow(/meta/);
  });
});
