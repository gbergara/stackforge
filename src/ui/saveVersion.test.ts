// [#187] Saves record the app version; a newer save found by an older build is warned about and left untouched.
import { newGame } from "../testPlay";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serialize } from "../engine";

const CURRENT = __APP_VERSION__,
  AUTO = "stackforge.v2.autosave",
  META = "stackforge.v2.meta";
let mem: Map<string, string>;
let store: typeof import("./store");

function savedJson(gameId: string, day: number, app?: string) {
  const g = newGame(7, "mad", "Test", 2012);
  g.gameId = gameId;
  g.day = day;
  if (app) g.app = app;
  return serialize(g);
}
function seedSlot(key: string, raw: string, app: string, day: number, gameId: string) {
  mem.set(key, raw);
  const metas = JSON.parse(mem.get(META) ?? "{}");
  metas[key] = { gameId, day, name: "NewerCo", at: 1700000000000, app };
  mem.set(META, JSON.stringify(metas));
}

beforeAll(() => {
  mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  mem.clear();
  vi.resetModules();
  store = await import("./store");
});

describe("[#187] save version guard", () => {
  it("loads old saves without an app version and stamps the current version when saving", () => {
    const raw = savedJson("old-game", 12);
    mem.set(AUTO, raw);
    mem.set(META, JSON.stringify({ [AUTO]: { gameId: "old-game", day: 12, at: 1 } }));
    return store.latestSave().then((g) => {
      expect(g?.gameId).toBe("old-game");
      expect(g?.app).toBeUndefined();
      expect(store.importSave(raw)).toBe(true);
      const saved = JSON.parse(store.exportSave());
      expect(saved.app).toBe(CURRENT);
      store.save(AUTO);
      expect(JSON.parse(mem.get(AUTO)!).app).toBe(CURRENT);
      expect(JSON.parse(mem.get(META)!)[AUTO].app).toBe(CURRENT);
    });
  });

  it("says why a game from before v0.159.5 doesn't load, and keeps it (#404)", async () => {
    const { format: _, mig: __, ...old } = JSON.parse(savedJson("old-game", 3, "0.155.0"));
    const raw = JSON.stringify(old);
    seedSlot(AUTO, raw, "0.155.0", 3, "old-game");
    expect(await store.openSaved(`slot:${AUTO}`)).toBe(false);
    expect(store.loadProblem()).toContain("before version 0.159.5");
    expect(mem.get(AUTO)).toBe(raw);
  });

  it("refuses to auto-load a newer save and leaves its bytes and metadata untouched", async () => {
    const raw = savedJson("future-game", 50, "999.0.0");
    seedSlot(AUTO, raw, "999.0.0", 50, "future-game");
    const metaBefore = mem.get(META)!;
    expect(await store.latestSave()).toBeNull();
    expect(store.newerSaveBlocked()).toBe(true);
    expect(store.newerSaveBlocked()).toBe(true);
    expect(mem.get(AUTO)).toBe(raw);
    expect(mem.get(META)).toBe(metaBefore);
  });

  it("blocks overwriting a newer slot even after the prompt is dismissed", () => {
    const raw = savedJson("future-game", 50, "999.0.0");
    seedSlot(AUTO, raw, "999.0.0", 50, "future-game");
    const metaBefore = mem.get(META)!;
    return store.latestSave().then(() => {
      store.dismissNewerSave();
      // An older save in this build loads in memory but cannot replace the newer autosave slot.
      expect(store.importSave(savedJson("old-game", 5, CURRENT))).toBe(true);
      store.save(AUTO);
      expect(mem.get(AUTO)).toBe(raw);
      expect(mem.get(META)).toBe(metaBefore);
    });
  });

  it("loads a copy as a new game without touching the newer original", async () => {
    const raw = savedJson("future-game", 50, "999.0.0");
    seedSlot(AUTO, raw, "999.0.0", 50, "future-game");
    expect(await store.latestSave()).toBeNull();
    expect(store.loadNewerCopy()).toBe(true);
    expect(store.newerSaveBlocked()).toBe(false);
    const g = store.game();
    expect(g.gameId).not.toBe("future-game");
    expect(g.gameId.startsWith("future-game-copy-")).toBe(true);
    expect(g.app).toBe(CURRENT);
    expect(mem.get(AUTO)).toBe(raw); // the newer save is still there, byte for byte
  });

  it("warns instead of importing a newer file over the current game", async () => {
    await store.startNew();
    const before = mem.get(AUTO)!;
    expect(store.importSave(savedJson("future-file", 80, "999.0.0"))).toBe(false);
    expect(store.newerSaveBlocked()).toBe(true);
    expect(store.newerSaveBlocked()).toBe(true);
    expect(mem.get(AUTO)).toBe(before);
  });
});
