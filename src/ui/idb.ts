// [M127] Saves also go to IndexedDB (W3C Indexed Database API 3.0): a quota of a share of the disk instead of localStorage's ~5 MB.
// One record per game (key = gameId), so a game never writes over another one, and nothing here is ever deleted by the game.
// navigator.storage.persist() (WHATWG Storage Standard) asks the browser not to clear it under storage pressure.
import { isNewerVersion } from "./versions";

export interface DbSave {
  gameId: string;
  day: number;
  name: string;
  at: number;
  data: string /** [M142] the player's name and the game year, for the saves list */;
  who?: string;
  yr?: number;
  /** [#187] app version that wrote this save */
  app?: string;
}
/** [#322] Listing games must not transfer every multi-MB save body through IndexedDB. Metadata lives in its own store. */
export type DbMeta = Omit<DbSave, "data"> & { size: number };
const DB = "stackforge",
  STORE = "games",
  META = "gameMeta";
const metaOf = (s: DbSave): DbMeta => ({
  gameId: s.gameId,
  day: s.day,
  name: s.name,
  at: s.at,
  who: s.who,
  yr: s.yr,
  app: s.app,
  size: s.data.length,
});
let dbp: Promise<IDBDatabase | null> | null = null,
  dbr: IDBDatabase | null = null;
const ready = new Set<() => void>();
/** [#322] Notify UI/listeners when a previously blocked upgrade finally opens (or the database becomes ready). */
export function onDbReady(f: () => void): () => void {
  ready.add(f);
  if (dbr) queueMicrotask(f);
  return () => ready.delete(f);
}
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      if (typeof indexedDB === "undefined") return res(null);
      const r = indexedDB.open(DB, 2);
      r.onupgradeneeded = () => {
        const db = r.result,
          tx = r.transaction,
          hadGames = db.objectStoreNames.contains(STORE);
        if (!hadGames) db.createObjectStore(STORE, { keyPath: "gameId" });
        if (!db.objectStoreNames.contains(META)) {
          const meta = db.createObjectStore(META, { keyPath: "gameId" });
          // old (v1) databases kept only full records: carry their metadata over once
          if (hadGames && tx) {
            const cur = tx.objectStore(STORE).openCursor();
            cur.onsuccess = () => {
              const c = cur.result;
              if (!c) return;
              meta.put(metaOf(c.value as DbSave));
              c.continue();
            };
          }
        }
      };
      r.onsuccess = () => {
        dbr = r.result;
        dbr.onversionchange = () => {
          dbr?.close();
          dbr = null;
          dbp = null;
        };
        res(dbr);
        for (const f of ready) f();
      };
      r.onerror = () => res(null);
      // Do not resolve on blocked: an older tab may close shortly and this open will still succeed. Callers still
      // have their own deadline (`within`) so a genuinely stuck upgrade reports unavailable rather than hanging.
      r.onblocked = () => {};
    } catch {
      res(null);
    }
  });
  return dbp;
}
/** The database is a safety net, never a blocker: anything slower than this counts as "not available". */
const within = <T>(p: Promise<T>, ms: number, dflt: T): Promise<T> =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(dflt), ms))]);
/** Run one transaction and resolve only when it commits (or null on timeout/setup/abort failure). */
const txRun = <T>(stores: string[], mode: IDBTransactionMode, setup: (t: IDBTransaction, set: (v: T) => void) => void): Promise<T | null> =>
  within(db(), 2000, null).then((d) => {
    if (!d) return null;
    return new Promise<T | null>((resolve) => {
      let tx: IDBTransaction | null = null,
        out: T | null = null,
        has = false,
        done = false,
        timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (v: T | null) => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        resolve(v);
      };
      try {
        tx = d.transaction(stores, mode);
      } catch {
        return finish(null);
      }
      timer = setTimeout(() => {
        try {
          tx?.abort();
        } catch {
          /* already closed */
        }
        finish(null);
      }, 3000);
      tx.oncomplete = () => finish(has ? out : null);
      tx.onerror = () => finish(null);
      tx.onabort = () => finish(null);
      try {
        setup(tx, (v) => {
          out = v;
          has = true;
        });
      } catch {
        try {
          tx.abort();
        } catch {
          /* already closed */
        }
        finish(null);
      }
    });
  });

/** Store this game's latest state. Compare and write in one readwrite transaction so concurrent saves cannot go
 *  backwards and success means the transaction committed. */
export async function dbPut(s: DbSave, force = false): Promise<boolean> {
  const ok = await txRun<boolean>([STORE, META], "readwrite", (t, set) => {
    const games = t.objectStore(STORE),
      meta = t.objectStore(META),
      q = meta.get(s.gameId);
    q.onerror = () => {
      try {
        t.abort();
      } catch {
        /* closed */
      }
    };
    q.onsuccess = () => {
      const cur = q.result as DbMeta | undefined;
      // [#187] a save written by a newer version is never overwritten by an older build
      if (cur && (cur.day > s.day || isNewerVersion(cur.app, s.app)) && !force) {
        set(true); // older copy: leave both records untouched and let the transaction commit
        return;
      }
      games.put(s);
      meta.put(metaOf(s));
      set(true);
    };
  });
  return ok === true;
}
/** [#322] list only small metadata rows; null means the read failed (distinct from an empty database). */
export const dbMetaAll = async (): Promise<DbMeta[] | null> => {
  const rows = await txRun<DbMeta[]>([META], "readonly", (t, set) => {
    const q = t.objectStore(META).getAll();
    q.onsuccess = () => set(q.result as DbMeta[]);
  });
  return rows ? [...rows].sort((a, b) => b.at - a.at) : null;
};
/** [M137] Only when the player deletes a game themselves, from the landing page (with a confirm click). */
export async function dbDelete(id: string): Promise<boolean> {
  const ok = await txRun<boolean>([STORE, META], "readwrite", (t, set) => {
    t.objectStore(STORE).delete(id);
    t.objectStore(META).delete(id);
    set(true);
  });
  return ok === true;
}
/** Load a save body. Null means absent or failed; callers compare the decoded gameId/day before accepting it. */
export const dbGet = (id: string): Promise<DbSave | null> =>
  txRun<DbSave | undefined>([STORE], "readonly", (t, set) => {
    const q = t.objectStore(STORE).get(id);
    q.onsuccess = () => set(q.result as DbSave | undefined);
  }).then((x) => x ?? null);
export const dbOk = async () => !!(await within(db(), 2000, null));

export async function persist(): Promise<boolean | null> {
  try {
    const st = navigator.storage;
    if (!st?.persist) return null;
    if (await st.persisted?.()) return true;
    return await st.persist();
  } catch {
    return null;
  }
}
export async function usage(): Promise<{ used: number; quota: number; persisted: boolean } | null> {
  try {
    const st = navigator.storage;
    if (!st?.estimate) return null;
    const e = await st.estimate();
    return { used: e.usage ?? 0, quota: e.quota ?? 0, persisted: !!(await st.persisted?.()) };
  } catch {
    return null;
  }
}
