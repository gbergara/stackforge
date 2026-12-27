// [#321] Stage 3 GameState chunk snapshot: existing JSON saves split into Workforce chunks + exact side chunks,
// delta write one changed column chunk, restore deep-equal and old JSON import via the existing deserializer.
import { describe, expect, it } from "vitest";
import { fixture } from "../../scripts/perfFixture";
import { deserialize, serialize } from "./index";
import {
  gameStateFromChunkSnapshot,
  gameStateToChunkSnapshot,
  legacyGameJsonToChunkSnapshot,
  GAME_CORE_CHUNK,
  GAME_PEOPLE_SIDE_CHUNK,
} from "./gameChunks";
import { readChunkSnapshot, writeChunkSnapshot, type ChunkBackend, type ChunkManifest } from "./chunkSave";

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

const stateJson = (s: ReturnType<typeof fixture>) => JSON.parse(serialize(s)) as ReturnType<typeof fixture>;

describe("[#321] GameState chunk snapshots", () => {
  it("splits people into hot columns + exact side chunks and restores the exact state", () => {
    const s = fixture(70);
    // keep an explicit field shape in a couple of records
    s.people[2].log = [{ d: 1, k: "pay", t: "Pay", sal: 2000 } as never];
    const snap = gameStateToChunkSnapshot(s, { meta: { name: "ChunkCo", yr: 1996 } });
    const core = JSON.parse(new TextDecoder().decode(snap.chunks[GAME_CORE_CHUNK])) as { people: unknown[] };
    expect(core.people).toEqual([]);
    const sideText = new TextDecoder().decode(snap.chunks[GAME_PEOPLE_SIDE_CHUNK]);
    expect(sideText).not.toContain('"salary"');
    expect(sideText).not.toContain('"sk"');
    expect(sideText).toContain("log");

    const restored = gameStateFromChunkSnapshot(snap);
    expect(stateJson(restored)).toEqual(stateJson(s));
    expect(restored.people.length).toBe(s.people.length);
    expect(restored.people[2].log).toEqual(s.people[2].log);
  });

  it("writes a one-chunk delta when only one person's salary changes", async () => {
    const s = fixture(50);
    const backend = new MemoryBackend(),
      firstSnap = gameStateToChunkSnapshot(s),
      first = await writeChunkSnapshot(backend, firstSnap);
    expect(first.committed).toBe(true);
    s.people[5].salary += 250;
    const deltaSnap = gameStateToChunkSnapshot(s),
      delta = await writeChunkSnapshot(backend, deltaSnap);
    expect(delta).toMatchObject({ committed: true, written: 1, reused: first.written - 1 });
    expect(delta.manifest.entries.find((e) => e.key === ("c1.salary" as string) || e.key.endsWith(".salary"))?.hash).toBeDefined();
    const loaded = await readChunkSnapshot(backend, s.gameId);
    expect(stateJson(gameStateFromChunkSnapshot(loaded!.snapshot))).toEqual(stateJson(s));
  });

  it("imports an old JSON save through deserialize and round-trips it through chunk storage", async () => {
    const s = fixture(30),
      legacyJson = serialize(s),
      upgraded = deserialize(legacyJson);
    const snap = legacyGameJsonToChunkSnapshot(legacyJson, { name: "Old", yr: 1996 });
    expect(stateJson(gameStateFromChunkSnapshot(snap))).toEqual(stateJson(upgraded));
    const backend = new MemoryBackend();
    await writeChunkSnapshot(backend, snap);
    const loaded = await readChunkSnapshot(backend, snap.gameId);
    expect(stateJson(gameStateFromChunkSnapshot(loaded!.snapshot))).toEqual(stateJson(upgraded));
  });
});
