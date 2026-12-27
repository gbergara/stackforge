// [#321] Stage 3 chunked-save codec: delta writes, durable manifest CAS, interrupted writes, rollback, reload,
// streamed archive export/import and legacy JSON import.
import { describe, expect, it } from "vitest";
import {
  CHUNK_SAVE_FORMAT,
  importChunkArchive,
  legacyJsonOf,
  legacyJsonSnapshot,
  exportChunkArchive,
  readChunkSnapshot,
  sha256Hex,
  validateChunkManifest,
  writeChunkSnapshot,
  type ChunkBackend,
  type ChunkManifest,
  type ChunkSnapshot,
} from "./chunkSave";

const enc = new TextEncoder();
const bytes = (text: string) => enc.encode(text);

class MemoryBackend implements ChunkBackend {
  manifests = new Map<string, ChunkManifest>();
  chunks = new Map<string, Map<string, Uint8Array>>();
  puts = 0;
  commits = 0;
  onPut?: (gameId: string, hash: string, index: number, bytes: Uint8Array) => unknown;
  onCommit?: (manifest: ChunkManifest, expectedRevision: number, index: number) => unknown;

  async getManifest(gameId: string): Promise<ChunkManifest | null> {
    const m = this.manifests.get(gameId);
    return m ? structuredClone(m) : null;
  }
  async putChunk(gameId: string, hash: string, data: Uint8Array): Promise<void> {
    this.puts++;
    await this.onPut?.(gameId, hash, this.puts, data);
    let game = this.chunks.get(gameId);
    if (!game) this.chunks.set(gameId, (game = new Map()));
    game.set(hash, data.slice());
  }
  async getChunk(gameId: string, hash: string): Promise<Uint8Array | null> {
    const data = this.chunks.get(gameId)?.get(hash);
    return data ? data.slice() : null;
  }
  async commitManifest(manifest: ChunkManifest, expectedRevision: number): Promise<boolean> {
    this.commits++;
    const hook = await this.onCommit?.(manifest, expectedRevision, this.commits);
    if (typeof hook === "boolean") return hook;
    const current = this.manifests.get(manifest.gameId);
    if ((current?.revision ?? 0) !== expectedRevision) return false;
    if (manifest.revision <= (current?.revision ?? 0)) return false;
    this.manifests.set(manifest.gameId, structuredClone(manifest));
    return true;
  }
}

const snapshot = (
  gameId: string,
  day: number,
  chunks: Record<string, string | Uint8Array>,
  meta: ChunkSnapshot["meta"] = {},
): ChunkSnapshot => ({
  gameId,
  day,
  meta,
  chunks: Object.fromEntries(Object.entries(chunks).map(([k, v]) => [k, typeof v === "string" ? bytes(v) : v])),
});

describe("[#321] chunked saves", () => {
  it("writes only changed chunks, keeps manifests canonical and reloads exact bytes", async () => {
    const backend = new MemoryBackend();
    const first = await writeChunkSnapshot(
      backend,
      snapshot("g1", 10, { team: "t0", role: "r0", salary: "s0" }, { name: "Acme", day: 10 }),
    );
    expect(first).toMatchObject({ committed: true, written: 3, reused: 0, bytesTotal: 6, bytesWritten: 6 });
    expect(first.manifest).toMatchObject({ format: CHUNK_SAVE_FORMAT, gameId: "g1", revision: 1, day: 10, checksum: expect.any(String) });
    expect(first.manifest.entries.map((e) => e.key)).toEqual(["role", "salary", "team"]);
    expect(await validateChunkManifest(first.manifest)).toEqual(first.manifest);

    const second = await writeChunkSnapshot(backend, snapshot("g1", 11, { role: "r0", salary: "s1 changed", team2: "new" }));
    expect(second).toMatchObject({ committed: true, written: 2, reused: 1 });
    expect(second.manifest.revision).toBe(2);
    expect(second.manifest.entries.map((e) => e.key)).toEqual(["role", "salary", "team2"]);
    expect(backend.puts).toBe(5);

    const third = await writeChunkSnapshot(backend, snapshot("g1", 12, { role: "r0", salary: "s1 changed", team2: "new" }));
    expect(third).toMatchObject({ committed: true, written: 0, reused: 3, bytesWritten: 0 });
    expect(third.manifest.revision).toBe(3);

    const loaded = await readChunkSnapshot(backend, "g1");
    expect(loaded?.manifest.revision).toBe(3);
    expect(new TextDecoder().decode(loaded!.snapshot.chunks.salary)).toBe("s1 changed");
    expect(new TextDecoder().decode(loaded!.snapshot.chunks.team2)).toBe("new");
    expect(loaded!.snapshot.meta).toEqual({});
    expect(await readChunkSnapshot(backend, "missing")).toBeNull();
  });

  it("keeps the previous revision after an interrupted chunk write or failed manifest commit", async () => {
    const backend = new MemoryBackend();
    await writeChunkSnapshot(backend, snapshot("g", 1, { a: "one", b: "two" }));
    const before = await readChunkSnapshot(backend, "g");
    let patch = 0;
    backend.onPut = () => {
      if (++patch === 2) throw new Error("disk full");
    };
    await expect(writeChunkSnapshot(backend, snapshot("g", 2, { a: "changed", b: "changed2" }))).rejects.toThrow(/disk full/);
    backend.onPut = undefined;
    expect(await readChunkSnapshot(backend, "g")).toEqual(before);
    expect((await backend.getManifest("g"))?.revision).toBe(1);

    backend.onCommit = () => {
      throw new Error("manifest write interrupted");
    };
    await expect(writeChunkSnapshot(backend, snapshot("g", 3, { a: "late" }))).rejects.toThrow(/interrupted/);
    backend.onCommit = undefined;
    expect((await backend.getManifest("g"))?.revision).toBe(1);

    // Recovery: the next valid save commits revision 2 and references only its own chunks.
    const recovered = await writeChunkSnapshot(backend, snapshot("g", 4, { a: "final", b: "two" }));
    expect(recovered).toMatchObject({ committed: true, written: 1, reused: 1 });
    expect(recovered.manifest.revision).toBe(2);
    const loaded = await readChunkSnapshot(backend, "g");
    expect(new TextDecoder().decode(loaded!.snapshot.chunks.a)).toBe("final");
  });

  it("rejects a delayed stale commit and never overwrites a newer save or another game", async () => {
    const backend = new MemoryBackend();
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      backend.onPut = async (gameId, _hash, _i, data) => {
        if (gameId === "same" && new TextDecoder().decode(data).startsWith("slow")) {
          resolve();
          await new Promise<void>((done) => {
            releaseFirst = done;
          });
        }
      };
    });
    const slow = writeChunkSnapshot(backend, snapshot("same", 20, { state: "slow newer" }));
    await firstStarted;
    const fast = await writeChunkSnapshot(backend, snapshot("same", 22, { state: "fast newer" }));
    expect(fast.committed).toBe(true);
    expect(fast.manifest.revision).toBe(1);
    releaseFirst();
    const late = await slow;
    expect(late).toMatchObject({ committed: false, reason: "stale" });
    const current = await readChunkSnapshot(backend, "same");
    expect(current?.manifest.revision).toBe(1);
    expect(new TextDecoder().decode(current!.snapshot.chunks.state)).toBe("fast newer");
    expect(backend.manifests.size).toBe(1);

    // Another game committing while a write is delayed does not interfere with either game's manifest.
    let releaseOther!: () => void;
    const otherStarted = new Promise<void>((resolve) => {
      backend.onPut = async (gameId, _hash, _i, data) => {
        if (gameId === "game-a" && new TextDecoder().decode(data) === "A1") {
          resolve();
          await new Promise<void>((done) => {
            releaseOther = done;
          });
        }
      };
    });
    const writeA = writeChunkSnapshot(backend, snapshot("game-a", 1, { state: "A1" }));
    await otherStarted;
    const writeB = await writeChunkSnapshot(backend, snapshot("game-b", 99, { state: "B1" }));
    expect(writeB.committed).toBe(true);
    releaseOther();
    expect((await writeA).committed).toBe(true);
    expect(new TextDecoder().decode((await readChunkSnapshot(backend, "game-a"))!.snapshot.chunks.state)).toBe("A1");
    expect(new TextDecoder().decode((await readChunkSnapshot(backend, "game-b"))!.snapshot.chunks.state)).toBe("B1");
  });

  it("streams archive export/import with split frames, verifies hashes and refuses overwrites or truncation", async () => {
    const source = new MemoryBackend(),
      sink = new MemoryBackend();
    const binary = Uint8Array.from({ length: 256 }, (_, i) => i);
    await writeChunkSnapshot(
      source,
      snapshot("orig", 45, { roles: "backend,support", bytes: binary, empty: new Uint8Array(0) }, { name: "Ñandú", yr: 1996, ok: true }),
    );
    const frames: Uint8Array[] = [];
    for await (const f of exportChunkArchive(source, "orig")) frames.push(f);
    expect(frames.length).toBe(4);
    // split each frame into irregular pieces to exercise streaming reassembly
    async function* stream(list: Uint8Array[], cut = 3): AsyncGenerator<Uint8Array> {
      for (const f of list) for (let i = 0; i < f.length; i += cut) yield f.slice(i, i + cut);
    }
    const imported = await importChunkArchive(stream(frames, 5), sink, { gameId: "copy" });
    expect(imported).toMatchObject({ gameId: "copy", revision: 1, day: 45, meta: { name: "Ñandú", yr: 1996, ok: true } });
    expect(imported.checksum).not.toBe((await source.getManifest("orig"))!.checksum);
    const loaded = await readChunkSnapshot(sink, "copy");
    expect(loaded!.snapshot.chunks.bytes).toEqual(binary);
    expect(new TextDecoder().decode(loaded!.snapshot.chunks.roles)).toBe("backend,support");
    expect(loaded!.snapshot.chunks.empty.byteLength).toBe(0);

    // Importing over an existing save is refused and leaves it intact.
    const existing = await readChunkSnapshot(sink, "copy");
    await expect(importChunkArchive(stream(frames), sink, { gameId: "copy" })).rejects.toThrow(/already has a save/);
    expect(await readChunkSnapshot(sink, "copy")).toEqual(existing);

    // A truncated stream writes no manifest.
    const partial = frames.slice(0, -1);
    await expect(importChunkArchive(stream(partial), sink, { gameId: "partial" })).rejects.toThrow(/ended before all chunks/);
    expect(await sink.getManifest("partial")).toBeNull();
    expect(await readChunkSnapshot(sink, "partial")).toBeNull();

    // A corrupted chunk frame is rejected by its hash.
    const bad = frames.map((f) => f.slice());
    const last = bad[bad.length - 1];
    last[last.length - 1] ^= 0xff;
    await expect(importChunkArchive(stream(bad), sink, { gameId: "bad" })).rejects.toThrow(/checksum/);
    expect(await sink.getManifest("bad")).toBeNull();
  });

  it("imports old JSON saves byte-exact and rejects damaged manifests or chunks", async () => {
    const backend = new MemoryBackend();
    const json = JSON.stringify({ gameId: "old", day: 77, name: "Viejo", text: "ñ€", nested: [1, 2, 3] });
    const legacy = legacyJsonSnapshot(json, "old", 77, { name: "Viejo", yr: 1996, app: "0.100.0" });
    const res = await writeChunkSnapshot(backend, legacy);
    expect(res.manifest.entries).toEqual([{ key: "legacy/json", hash: await sha256Hex(bytes(json)), bytes: bytes(json).byteLength }]);
    const loaded = await readChunkSnapshot(backend, "old");
    expect(legacyJsonOf(loaded!.snapshot)).toBe(json);

    // Re-export/import keeps the legacy text intact.
    const copy = new MemoryBackend();
    const frames: Uint8Array[] = [];
    for await (const f of exportChunkArchive(backend, "old")) frames.push(f);
    async function* once() {
      for (const f of frames) yield f;
    }
    await importChunkArchive(once(), copy, { gameId: "old-copy" });
    expect(legacyJsonOf((await readChunkSnapshot(copy, "old-copy"))!.snapshot)).toBe(json);
    expect(() => legacyJsonOf(snapshot("x", 0, { other: "x" }))).toThrow(/legacy JSON/);

    // Tampering with the manifest checksum or chunk bytes is detected on read.
    const manifest = (await backend.getManifest("old"))!;
    await expect(validateChunkManifest({ ...manifest, checksum: "0".repeat(64) })).rejects.toThrow(/checksum/);
    await expect(validateChunkManifest({ ...manifest, format: "other" })).rejects.toThrow(/format/);
    const entry = manifest.entries[0];
    await backend.putChunk("old", entry.hash, bytes("tampered"));
    await expect(readChunkSnapshot(backend, "old")).rejects.toThrow(/size mismatch|checksum/);
    backend.chunks.get("old")!.delete(entry.hash);
    await expect(readChunkSnapshot(backend, "old")).rejects.toThrow(/Missing chunk/);
  });
});
