// [M127] Saves also go to IndexedDB (W3C Indexed Database API 3.0): a quota of a share of the disk instead of localStorage's ~5 MB.
// One record per game (key = gameId), so a game never writes over another one, and nothing here is ever deleted by the game.
// navigator.storage.persist() (WHATWG Storage Standard) asks the browser not to clear it under storage pressure.
export interface DbSave {
  gameId: string;
  day: number;
  name: string;
  at: number;
  data: string /** [M142] the player's name and the game year, for the saves list */;
  who?: string;
  yr?: number;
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
  size: s.data.length,
});
let dbp: Promise<IDBDatabase | null> | null = null;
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
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch {
      res(null);
    }
  });
  return dbp;
}
/** The database is a safety net, never a blocker: anything slower than this counts as "not available". */
const within = <T>(p: Promise<T>, ms: number, dflt: T): Promise<T> =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(dflt), ms))]);
const txStores = <T>(stores: string[], mode: IDBTransactionMode, f: (t: IDBTransaction) => IDBRequest<T>): Promise<T | null> =>
  within(db(), 2000, null).then((d) =>
    d
      ? within(
          new Promise<T | null>((res) => {
            try {
              const t = d.transaction(stores, mode),
                q = f(t);
              q.onsuccess = () => res(q.result);
              q.onerror = () => res(null);
              t.onabort = () => res(null);
            } catch {
              res(null);
            }
          }),
          3000,
          null,
        )
      : null,
  );
const tx = <T>(mode: IDBTransactionMode, f: (st: IDBObjectStore) => IDBRequest<T>): Promise<T | null> =>
  txStores([STORE], mode, (t) => f(t.objectStore(STORE)));

/** Store this game's latest state. Never goes backwards: an older day of the same game doesn't replace a newer one,
 *  unless it's an explicit choice (a load or a new start resets `force`). */
export async function dbPut(s: DbSave, force = false): Promise<boolean> {
  const cur = await txStores<DbMeta | undefined>([META], "readonly", (t) => t.objectStore(META).get(s.gameId));
  if (cur && cur.day > s.day && !force) return true; // keep the further-along copy
  return (
    (await txStores([STORE, META], "readwrite", (t) => {
      t.objectStore(STORE).put(s);
      return t.objectStore(META).put(metaOf(s));
    })) !== null
  );
}
/** [#322] list only small metadata rows; load a game's body through dbGet when the player opens it. */
export const dbMetaAll = async (): Promise<DbMeta[]> =>
  ((await txStores<DbMeta[]>([META], "readonly", (t) => t.objectStore(META).getAll())) ?? []).sort((a, b) => b.at - a.at);
/** [M137] Only when the player deletes a game themselves, from the landing page (with a confirm click). */
export const dbDelete = (id: string) =>
  txStores([STORE, META], "readwrite", (t) => {
    t.objectStore(STORE).delete(id);
    return t.objectStore(META).delete(id);
  }).then((x) => x !== null);
export const dbGet = (id: string) => tx<DbSave | undefined>("readonly", (st) => st.get(id)).then((x) => x ?? null);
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
