// [#321] Stage 3 GameState chunk snapshot benchmark: split, first write, one-field delta, reload and restore.
// Usage: npx vite-node scripts/gameChunksBench.ts [people=1000]
import { fixture } from "./perfFixture";
import { gameStateToChunkSnapshot, gameStateFromChunkSnapshot } from "../src/engine/gameChunks";
import { readChunkSnapshot, writeChunkSnapshot, type ChunkBackend, type ChunkManifest } from "../src/engine/chunkSave";

const people = Number(process.argv[2] ?? 1000);

class MemoryBackend implements ChunkBackend {
  manifests = new Map<string, ChunkManifest>();
  chunks = new Map<string, Map<string, Uint8Array>>();
  async getManifest(gameId: string) {
    return this.manifests.get(gameId) ?? null;
  }
  async putChunk(gameId: string, hash: string, data: Uint8Array) {
    let game = this.chunks.get(gameId);
    if (!game) this.chunks.set(gameId, (game = new Map()));
    game.set(hash, data.slice());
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

const s = fixture(people),
  backend = new MemoryBackend();
const t0 = performance.now();
const snap = gameStateToChunkSnapshot(s, { meta: { name: "Bench", yr: 1996 } });
const splitMs = performance.now() - t0;
const keys = Object.keys(snap.chunks),
  totalBytes = keys.reduce((a, k) => a + snap.chunks[k].byteLength, 0),
  largest = keys
    .map((k) => [k, snap.chunks[k].byteLength] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k, b]) => `${k}:${(b / 1024).toFixed(1)}KB`);
const t1 = performance.now();
const first = await writeChunkSnapshot(backend, snap);
const firstMs = performance.now() - t1;

s.people[0].salary += 100;
const t2 = performance.now();
const deltaSnap = gameStateToChunkSnapshot(s, { meta: { name: "Bench", yr: 1996 } });
const deltaSplitMs = performance.now() - t2;
const t3 = performance.now();
const delta = await writeChunkSnapshot(backend, deltaSnap);
const deltaWriteMs = performance.now() - t3;

const t4 = performance.now();
const loaded = await readChunkSnapshot(backend, s.gameId);
const readMs = performance.now() - t4;
const t5 = performance.now();
const restored = gameStateFromChunkSnapshot(loaded!.snapshot);
const restoreMs = performance.now() - t5;
const salariesMatch =
  restored.people.length === s.people.length &&
  restored.people.every((p, i) => p.salary === s.people[i].salary && p.id === s.people[i].id && p.role === s.people[i].role);
const coreBytes = snap.chunks["game/core"]?.byteLength ?? 0,
  sideBytes = snap.chunks["game/people-side"]?.byteLength ?? 0;
console.log(
  JSON.stringify({
    people,
    chunks: keys.length,
    totalMB: +(totalBytes / 1e6).toFixed(2),
    coreKB: +(coreBytes / 1024).toFixed(1),
    sideKB: +(sideBytes / 1024).toFixed(1),
    workforceKB: +((totalBytes - coreBytes - sideBytes - (snap.chunks["game/codebooks"]?.byteLength ?? 0)) / 1024).toFixed(1),
    largest,
    splitMs: +splitMs.toFixed(1),
    firstWriteMs: +firstMs.toFixed(1),
    firstWritten: first.written,
    deltaChunksMs: +deltaSplitMs.toFixed(1),
    deltaWriteMs: +deltaWriteMs.toFixed(1),
    deltaWritten: delta.written,
    deltaReused: delta.reused,
    readMs: +readMs.toFixed(1),
    restoreMs: +restoreMs.toFixed(1),
    restoredDay: restored.day,
    salariesMatch,
  }),
);
if (!first.committed || !delta.committed || delta.written !== 1 || !salariesMatch) process.exitCode = 1;
