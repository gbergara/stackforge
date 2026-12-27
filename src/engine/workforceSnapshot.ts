// [#321] Bridge between the columnar Workforce and the chunked-save snapshot format. The JSON meta chunk carries
// schema/chunking/dictionary headers; every typed-array chunk is stored under its own key so a delta save writes only
// the changed column chunks. Index linked lists are derived and rebuilt on load.
import { Workforce, type WorkforceChunkMeta } from "./workforce";
import type { ChunkSnapshot } from "./chunkSave";

const enc = new TextEncoder();
const dec = new TextDecoder();
export const WORKFORCE_META_CHUNK = "workforce/meta";

export function workforceChunkSnapshot(
  workforce: Workforce,
  header: { gameId: string; day: number; meta?: ChunkSnapshot["meta"] },
): ChunkSnapshot {
  const exported = workforce.exportChunks();
  return {
    gameId: header.gameId,
    day: header.day,
    meta: header.meta ?? {},
    chunks: { ...exported.chunks, [WORKFORCE_META_CHUNK]: enc.encode(JSON.stringify(exported.meta)) },
  };
}

export function workforceFromChunkSnapshot(snapshot: Pick<ChunkSnapshot, "chunks">): Workforce {
  const metaBytes = snapshot.chunks[WORKFORCE_META_CHUNK];
  if (!metaBytes) throw new Error("Workforce snapshot has no meta chunk");
  let meta: WorkforceChunkMeta;
  try {
    meta = JSON.parse(dec.decode(metaBytes)) as WorkforceChunkMeta;
  } catch {
    throw new Error("Workforce snapshot meta chunk is not valid JSON");
  }
  const chunks = { ...snapshot.chunks };
  delete chunks[WORKFORCE_META_CHUNK];
  return Workforce.fromChunks(meta, chunks);
}
