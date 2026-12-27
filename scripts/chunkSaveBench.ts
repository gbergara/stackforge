// [#321] Stage 3 chunked-save benchmark: first full write, one-changed-chunk delta write and verified reload.
// Usage: npx vite-node scripts/chunkSaveBench.ts [rows=1000000] [chunkRows=4096]
import { readChunkSnapshot, writeChunkSnapshot, type ChunkBackend, type ChunkManifest, type ChunkSnapshot } from "../src/engine/chunkSave";

const rows = Number(process.argv[2] ?? 1_000_000);
const chunkRows = Number(process.argv[3] ?? 4096);
const columns: [string, number][] = [
  ["salary", 8],
  ["role", 4],
  ["team", 4],
  ["office", 4],
  ["status", 1],
  ["active", 1],
  ["skills", 13],
];
const chunks: Record<string, Uint8Array> = {};
let totalBytes = 0;
for (let ci = 0; ci * chunkRows < rows; ci++) {
  const count = Math.min(chunkRows, rows - ci * chunkRows);
  for (const [name, width] of columns) {
    const data = new Uint8Array(count * width);
    data[0] = ci & 0xff;
    data[data.length - 1] = (ci * 31 + width) & 0xff;
    chunks[`c${String(ci).padStart(5, "0")}/${name}`] = data;
    totalBytes += data.length;
  }
}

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
    if ((current?.revision ?? 0) !== expectedRevision) return false;
    if (manifest.revision <= (current?.revision ?? 0)) return false;
    this.manifests.set(manifest.gameId, manifest);
    return true;
  }
}

const backend = new MemoryBackend();
const base: ChunkSnapshot = { gameId: "bench", day: 10, meta: { name: "Bench", yr: 1996 }, chunks };
const t0 = performance.now();
const first = await writeChunkSnapshot(backend, base);
const firstMs = performance.now() - t0;

const changed = { ...chunks, "c00100/team": chunks["c00100/team"].slice() };
changed["c00100/team"][1] ^= 0xff;
const t1 = performance.now();
const delta = await writeChunkSnapshot(backend, { ...base, day: 11, chunks: changed });
const deltaMs = performance.now() - t1;

const t2 = performance.now();
const loaded = await readChunkSnapshot(backend, "bench");
const readMs = performance.now() - t2;
console.log(
  JSON.stringify({
    rows,
    chunkRows,
    chunks: Object.keys(chunks).length,
    totalMB: +(totalBytes / 1e6).toFixed(1),
    firstMs: +firstMs.toFixed(1),
    firstWritten: first.written,
    firstBytesMB: +(first.bytesWritten / 1e6).toFixed(1),
    deltaMs: +deltaMs.toFixed(1),
    deltaWritten: delta.written,
    deltaReused: delta.reused,
    deltaBytes: delta.bytesWritten,
    readMs: +readMs.toFixed(1),
    revision: loaded?.manifest.revision,
    chunksReloaded: loaded ? Object.keys(loaded.snapshot.chunks).length : 0,
  }),
);
if (!first.committed || !delta.committed || delta.written !== 1 || loaded?.manifest.revision !== 2) process.exitCode = 1;
