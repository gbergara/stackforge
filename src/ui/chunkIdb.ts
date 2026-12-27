// [#321] Browser IndexedDB backend for the Stage 3 chunked-save prototype (not wired to player saves yet).
// Two stores: `manifests` (keyPath gameId) and `chunks` (keyPath [gameId, hash]). The manifest CAS runs inside one
// readwrite transaction, so concurrent tabs/workers serialize and a stale writer cannot replace a newer revision.
import type { ChunkBackend, ChunkManifest } from "../engine/chunkSave";

export interface IdbChunkBackend extends ChunkBackend {
  close(): void;
  readonly name: string;
}

interface ChunkRow {
  gameId: string;
  hash: string;
  bytes: Uint8Array;
}

const openDb = (name: string): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(name, 1);
    } catch (e) {
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("manifests")) db.createObjectStore("manifests", { keyPath: "gameId" });
      if (!db.objectStoreNames.contains("chunks")) db.createObjectStore("chunks", { keyPath: ["gameId", "hash"] });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error("Could not open chunk database"));
    req.onblocked = () => reject(new Error("Chunk database upgrade blocked"));
  });

export async function createIdbChunkBackend(name = "stackforge.chunks"): Promise<IdbChunkBackend> {
  const db = await openDb(name);
  let closed = false;
  const live = () => {
    if (closed) throw new Error("Chunk database is closed");
    return db;
  };
  const done = (tx: IDBTransaction): Promise<void> =>
    new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  const backend: IdbChunkBackend = {
    name,
    close() {
      if (closed) return;
      closed = true;
      db.close();
    },
    async getManifest(gameId: string): Promise<ChunkManifest | null> {
      const tx = live().transaction("manifests", "readonly"),
        q = tx.objectStore("manifests").get(gameId);
      const row = await new Promise<ChunkManifest | undefined>((resolve, reject) => {
        q.onsuccess = () => resolve(q.result as ChunkManifest | undefined);
        q.onerror = () => reject(q.error ?? new Error("Could not read chunk manifest"));
      });
      await done(tx);
      return row ? (structuredClone(row) as ChunkManifest) : null;
    },
    async putChunk(gameId: string, hash: string, bytes: Uint8Array): Promise<void> {
      const tx = live().transaction("chunks", "readwrite"),
        row: ChunkRow = { gameId, hash, bytes: bytes.slice() };
      tx.objectStore("chunks").put(row);
      await done(tx);
    },
    async getChunk(gameId: string, hash: string): Promise<Uint8Array | null> {
      const tx = live().transaction("chunks", "readonly"),
        q = tx.objectStore("chunks").get([gameId, hash]);
      const row = await new Promise<ChunkRow | undefined>((resolve, reject) => {
        q.onsuccess = () => resolve(q.result as ChunkRow | undefined);
        q.onerror = () => reject(q.error ?? new Error("Could not read chunk"));
      });
      await done(tx);
      return row?.bytes ? new Uint8Array(row.bytes) : null;
    },
    async commitManifest(manifest: ChunkManifest, expectedRevision: number): Promise<boolean> {
      const tx = live().transaction("manifests", "readwrite"),
        store = tx.objectStore("manifests"),
        q = store.get(manifest.gameId);
      let wrote = false;
      q.onsuccess = () => {
        const current = q.result as ChunkManifest | undefined;
        if ((current?.revision ?? 0) !== expectedRevision || manifest.revision <= (current?.revision ?? 0)) return;
        store.put(structuredClone(manifest));
        wrote = true;
      };
      q.onerror = () => {
        try {
          tx.abort();
        } catch {
          /* already closed */
        }
      };
      await done(tx);
      return wrote;
    },
  };
  return backend;
}
