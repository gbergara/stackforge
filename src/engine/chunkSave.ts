// [#321] Stage 3 chunked-save codec and durable revision manifest (prototype; not wired into store/IndexedDB yet).
// A manifest names whole column chunks by content hash. A save writes only changed chunks, then atomically commits
// the next revision; interrupted writes leave orphan chunks that no committed manifest references. Reads verify the
// manifest checksum and every chunk hash before returning data, so a damaged or incomplete save never loads silently.
export const CHUNK_SAVE_FORMAT = "stackforge.chunks/1";
export const LEGACY_JSON_CHUNK = "legacy/json";

export type ChunkMetaValue = string | number | boolean | null;
export type ChunkMeta = Record<string, ChunkMetaValue>;

export interface ChunkEntry {
  key: string;
  /** lowercase SHA-256 hex of `bytes` */
  hash: string;
  bytes: number;
}

export interface ChunkManifest {
  format: typeof CHUNK_SAVE_FORMAT;
  gameId: string;
  revision: number;
  day: number;
  meta: ChunkMeta;
  /** sorted by key for canonical hashing */
  entries: ChunkEntry[];
  /** SHA-256 hex of the canonical manifest without this field */
  checksum: string;
}

export interface ChunkSnapshot {
  gameId: string;
  day: number;
  meta: ChunkMeta;
  chunks: Record<string, Uint8Array>;
}

/**
 * Durable backend contract. `commitManifest` must be an atomic compare-and-swap: it stores the manifest only when
 * the current committed revision equals `expectedRevision` (0 when there is none), returning false otherwise.
 */
export interface ChunkBackend {
  getManifest(gameId: string): Promise<ChunkManifest | null>;
  putChunk(gameId: string, hash: string, bytes: Uint8Array): Promise<void>;
  getChunk(gameId: string, hash: string): Promise<Uint8Array | null>;
  commitManifest(manifest: ChunkManifest, expectedRevision: number): Promise<boolean>;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** SHA-256 (FIPS 180-4) via Web Crypto, available in browsers and Node. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return hex(digest);
}

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  return value;
};

function baseManifest(m: Omit<ChunkManifest, "checksum">): Omit<ChunkManifest, "checksum"> {
  return {
    format: m.format,
    gameId: m.gameId,
    revision: m.revision,
    day: m.day,
    meta: m.meta,
    entries: m.entries.map((e) => ({ key: e.key, hash: e.hash, bytes: e.bytes })),
  };
}

export async function manifestChecksum(m: Omit<ChunkManifest, "checksum">): Promise<string> {
  return sha256Hex(encoder.encode(JSON.stringify(canonical(baseManifest(m)))));
}

function validMeta(meta: unknown): meta is ChunkMeta {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return false;
  return Object.values(meta as Record<string, unknown>).every(
    (v) => v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)),
  );
}

/** Validate structure, sort entries and verify the manifest checksum. Throws on any problem. */
export async function validateChunkManifest(value: unknown): Promise<ChunkManifest> {
  if (!value || typeof value !== "object") throw new Error("Chunk manifest is not an object");
  const m = value as Partial<ChunkManifest>;
  if (m.format !== CHUNK_SAVE_FORMAT) throw new Error(`Unsupported chunk manifest format: ${String(m.format)}`);
  if (typeof m.gameId !== "string" || !m.gameId) throw new Error("Chunk manifest has no gameId");
  if (!Number.isSafeInteger(m.revision) || (m.revision ?? 0) < 1) throw new Error("Chunk manifest revision must be a positive integer");
  if (!Number.isSafeInteger(m.day) || (m.day ?? -1) < 0) throw new Error("Chunk manifest day must be a non-negative integer");
  if (!validMeta(m.meta)) throw new Error("Chunk manifest meta must contain only JSON primitives");
  if (!Array.isArray(m.entries)) throw new Error("Chunk manifest entries must be an array");
  const seen = new Set<string>(),
    entries: ChunkEntry[] = [];
  for (const raw of m.entries) {
    if (!raw || typeof raw !== "object") throw new Error("Invalid chunk entry");
    const e = raw as Partial<ChunkEntry>;
    if (typeof e.key !== "string" || !e.key) throw new Error("Chunk entry has no key");
    if (seen.has(e.key)) throw new Error(`Duplicate chunk key: ${e.key}`);
    if (typeof e.hash !== "string" || !/^[0-9a-f]{64}$/.test(e.hash)) throw new Error(`Invalid chunk hash for ${e.key}`);
    if (!Number.isSafeInteger(e.bytes) || (e.bytes ?? -1) < 0) throw new Error(`Invalid chunk size for ${e.key}`);
    seen.add(e.key);
    entries.push({ key: e.key, hash: e.hash, bytes: e.bytes! });
  }
  entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const base = baseManifest({
    format: CHUNK_SAVE_FORMAT,
    gameId: m.gameId!,
    revision: m.revision!,
    day: m.day!,
    meta: { ...(m.meta as ChunkMeta) },
    entries,
  });
  if (typeof m.checksum !== "string" || m.checksum !== (await manifestChecksum(base))) throw new Error("Chunk manifest checksum mismatch");
  return { ...base, checksum: m.checksum };
}

function validateSnapshot(snapshot: ChunkSnapshot): void {
  if (typeof snapshot.gameId !== "string" || !snapshot.gameId) throw new Error("Snapshot has no gameId");
  if (!Number.isSafeInteger(snapshot.day) || snapshot.day < 0) throw new Error("Snapshot day must be a non-negative integer");
  if (!validMeta(snapshot.meta)) throw new Error("Snapshot meta must contain only JSON primitives");
  for (const [key, bytes] of Object.entries(snapshot.chunks)) {
    if (!key) throw new Error("Snapshot has an empty chunk key");
    if (!(bytes instanceof Uint8Array)) throw new Error(`Snapshot chunk ${key} must be a Uint8Array`);
  }
}

export interface ChunkWriteResult {
  committed: boolean;
  reason?: "stale";
  manifest: ChunkManifest;
  /** chunks whose bytes were newly written */
  written: number;
  /** chunks reused from the previous committed manifest */
  reused: number;
  bytesWritten: number;
  bytesTotal: number;
}

/**
 * Write a snapshot as changed chunks plus the next manifest revision. The manifest is committed with CAS on the
 * revision read at the start; a concurrent newer commit wins and this call returns `committed: false` without
 * overwriting it. Late chunks stay unreferenced and harmless.
 */
export async function writeChunkSnapshot(backend: ChunkBackend, snapshot: ChunkSnapshot): Promise<ChunkWriteResult> {
  validateSnapshot(snapshot);
  const keys = Object.keys(snapshot.chunks).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hashed = await Promise.all(
    keys.map(async (key) => {
      const bytes = snapshot.chunks[key];
      return { key, bytes, hash: await sha256Hex(bytes), size: bytes.byteLength };
    }),
  );
  const previous = await backend.getManifest(snapshot.gameId);
  if (previous) await validateChunkManifest(previous);
  const prevByKey = new Map(previous?.entries.map((e) => [e.key, e]) ?? []);
  let written = 0,
    reused = 0,
    bytesWritten = 0,
    bytesTotal = 0;
  const entries: ChunkEntry[] = [];
  for (const { key, bytes, hash, size } of hashed) {
    bytesTotal += size;
    const prior = prevByKey.get(key);
    if (prior && prior.hash === hash && prior.bytes === size) reused++;
    else {
      await backend.putChunk(snapshot.gameId, hash, bytes);
      written++;
      bytesWritten += size;
    }
    entries.push({ key, hash, bytes: size });
  }
  const base = baseManifest({
    format: CHUNK_SAVE_FORMAT,
    gameId: snapshot.gameId,
    revision: (previous?.revision ?? 0) + 1,
    day: snapshot.day,
    meta: { ...snapshot.meta },
    entries,
  });
  const manifest: ChunkManifest = { ...base, checksum: await manifestChecksum(base) };
  const committed = await backend.commitManifest(manifest, previous?.revision ?? 0);
  return {
    committed,
    ...(committed ? {} : { reason: "stale" as const }),
    manifest,
    written,
    reused,
    bytesWritten,
    bytesTotal,
  };
}

export interface LoadedChunkSnapshot {
  manifest: ChunkManifest;
  snapshot: ChunkSnapshot;
}

/** Load the latest committed snapshot, verifying its manifest and every chunk hash before returning bytes. */
export async function readChunkSnapshot(backend: ChunkBackend, gameId: string): Promise<LoadedChunkSnapshot | null> {
  const raw = await backend.getManifest(gameId);
  if (!raw) return null;
  const manifest = await validateChunkManifest(raw);
  if (manifest.gameId !== gameId) throw new Error(`Manifest is for ${manifest.gameId}, not ${gameId}`);
  const chunks: Record<string, Uint8Array> = {};
  for (const entry of manifest.entries) {
    const bytes = await backend.getChunk(gameId, entry.hash);
    if (!bytes) throw new Error(`Missing chunk ${entry.key} (${entry.hash.slice(0, 12)}…)`);
    if (bytes.byteLength !== entry.bytes) throw new Error(`Chunk ${entry.key} size mismatch`);
    if ((await sha256Hex(bytes)) !== entry.hash) throw new Error(`Chunk ${entry.key} checksum mismatch`);
    chunks[entry.key] = bytes;
  }
  return { manifest, snapshot: { gameId, day: manifest.day, meta: { ...manifest.meta }, chunks } };
}

/** Wrap an old JSON save as a single legacy chunk; the existing deserializer can later import it unchanged. */
export function legacyJsonSnapshot(json: string, gameId: string, day: number, meta: ChunkMeta = {}): ChunkSnapshot {
  return { gameId, day, meta, chunks: { [LEGACY_JSON_CHUNK]: encoder.encode(json) } };
}

/** Recover the exact legacy JSON text from an imported snapshot. */
export function legacyJsonOf(snapshot: ChunkSnapshot): string {
  const bytes = snapshot.chunks[LEGACY_JSON_CHUNK];
  if (!bytes) throw new Error("Snapshot has no legacy JSON chunk");
  return decoder.decode(bytes);
}

// Streamed archive: frame = kind(1 byte) | length(u32 LE) | payload. Kind 0 = manifest JSON, kind 1 = chunk:
// payload = keyLength(u32 LE) | key UTF-8 | chunk bytes. Chunks follow manifest entries in order.
const KIND_MANIFEST = 0;
const KIND_CHUNK = 1;

function frame(kind: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  out[0] = kind;
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(1, payload.length, true);
  out.set(payload, 5);
  return out;
}

function chunkPayload(key: string, bytes: Uint8Array): Uint8Array {
  const k = encoder.encode(key),
    out = new Uint8Array(4 + k.length + bytes.length);
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(0, k.length, true);
  out.set(k, 4);
  out.set(bytes, 4 + k.length);
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

async function* readFrames(input: AsyncIterable<Uint8Array>): AsyncGenerator<{ kind: number; payload: Uint8Array }> {
  let buf = new Uint8Array(0);
  for await (const part of input) {
    if (!(part instanceof Uint8Array)) throw new Error("Archive stream yielded a non-Uint8Array");
    buf = concat(buf, part);
    while (buf.length >= 5) {
      const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength),
        kind = buf[0],
        len = view.getUint32(1, true);
      if (buf.length < 5 + len) break;
      yield { kind, payload: buf.slice(5, 5 + len) };
      buf = buf.slice(5 + len);
    }
  }
  if (buf.length) throw new Error("Truncated archive frame");
}

/** Stream the committed snapshot as manifest + chunk frames, loading one chunk at a time. */
export async function* exportChunkArchive(backend: ChunkBackend, gameId: string): AsyncGenerator<Uint8Array> {
  const raw = await backend.getManifest(gameId);
  if (!raw) throw new Error(`No saved snapshot for ${gameId}`);
  const manifest = await validateChunkManifest(raw);
  if (manifest.gameId !== gameId) throw new Error(`Manifest is for ${manifest.gameId}, not ${gameId}`);
  yield frame(KIND_MANIFEST, encoder.encode(JSON.stringify(manifest)));
  for (const entry of manifest.entries) {
    const bytes = await backend.getChunk(gameId, entry.hash);
    if (!bytes) throw new Error(`Missing chunk ${entry.key}`);
    if (bytes.byteLength !== entry.bytes) throw new Error(`Chunk ${entry.key} size mismatch`);
    if ((await sha256Hex(bytes)) !== entry.hash) throw new Error(`Chunk ${entry.key} checksum mismatch`);
    yield frame(KIND_CHUNK, chunkPayload(entry.key, bytes));
  }
}

/**
 * Import a streamed archive into a backend destination. Chunks are verified and written as they arrive; the manifest
 * is committed only after the complete stream is valid. Refuses to overwrite an existing save at the destination.
 */
export async function importChunkArchive(
  frames: AsyncIterable<Uint8Array>,
  backend: ChunkBackend,
  options: { gameId?: string } = {},
): Promise<ChunkManifest> {
  let manifest: ChunkManifest | null = null,
    entryIndex = 0,
    destination = "";
  for await (const { kind, payload } of readFrames(frames)) {
    if (kind === KIND_MANIFEST) {
      if (manifest) throw new Error("Archive contains more than one manifest");
      manifest = await validateChunkManifest(JSON.parse(decoder.decode(payload)) as unknown);
      destination = options.gameId ?? manifest.gameId;
      if (!destination) throw new Error("Import destination has no gameId");
      if (await backend.getManifest(destination)) throw new Error(`Destination ${destination} already has a save`);
      continue;
    }
    if (kind !== KIND_CHUNK) throw new Error(`Unknown archive frame kind ${kind}`);
    if (!manifest) throw new Error("Archive chunk arrived before the manifest");
    if (entryIndex >= manifest.entries.length) throw new Error("Archive has more chunks than the manifest lists");
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    if (payload.length < 4) throw new Error("Invalid archive chunk frame");
    const keyLen = view.getUint32(0, true);
    if (keyLen > payload.length - 4) throw new Error("Invalid archive chunk key length");
    const key = decoder.decode(payload.subarray(4, 4 + keyLen)),
      bytes = payload.slice(4 + keyLen),
      entry = manifest.entries[entryIndex++];
    if (key !== entry.key) throw new Error(`Archive chunk order mismatch: expected ${entry.key}, got ${key}`);
    if (bytes.byteLength !== entry.bytes) throw new Error(`Chunk ${key} size mismatch`);
    if ((await sha256Hex(bytes)) !== entry.hash) throw new Error(`Chunk ${key} checksum mismatch`);
    await backend.putChunk(destination, entry.hash, bytes);
  }
  if (!manifest) throw new Error("Archive has no manifest");
  if (entryIndex !== manifest.entries.length) throw new Error("Archive ended before all chunks arrived");
  const base = baseManifest({
    format: CHUNK_SAVE_FORMAT,
    gameId: destination,
    revision: destination === manifest.gameId ? manifest.revision : 1,
    day: manifest.day,
    meta: { ...manifest.meta },
    entries: manifest.entries,
  });
  const out: ChunkManifest = { ...base, checksum: await manifestChecksum(base) };
  if (!(await backend.commitManifest(out, 0))) throw new Error(`Destination ${destination} changed during import`);
  return out;
}
