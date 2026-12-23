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
const DB = "stackforge",
  STORE = "games";
let dbp: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      if (typeof indexedDB === "undefined") return res(null);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "gameId" });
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
const tx = <T>(mode: IDBTransactionMode, f: (st: IDBObjectStore) => IDBRequest<T>): Promise<T | null> =>
  within(db(), 2000, null).then((d) =>
    d
      ? within(
          new Promise<T | null>((res) => {
            try {
              const t = d.transaction(STORE, mode),
                q = f(t.objectStore(STORE));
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

/** Store this game's latest state. Never goes backwards: an older day of the same game doesn't replace a newer one,
 *  unless it's an explicit choice (a load or a new start resets `force`). */
export async function dbPut(s: DbSave, force = false): Promise<boolean> {
  const cur = await tx<DbSave | undefined>("readonly", (st) => st.get(s.gameId));
  if (cur && cur.day > s.day && !force) return true; // keep the further-along copy
  return (await tx("readwrite", (st) => st.put(s))) !== null;
}
export const dbAll = async (): Promise<DbSave[]> =>
  ((await tx<DbSave[]>("readonly", (st) => st.getAll())) ?? []).sort((a, b) => b.at - a.at);
/** [M137] Only when the player deletes a game themselves, from the landing page (with a confirm click). */
export const dbDelete = (id: string) => tx("readwrite", (st) => st.delete(id)).then((x) => x !== null);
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
