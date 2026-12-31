// [#322] Deterministic save-ordering regressions: delayed autosave after a manual load, and rollback token ordering.
import { newGame } from "../testPlay";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serialize } from "../engine";

const h = vi.hoisted(() => ({
  games: new Map<string, { gameId: string; day: number; name: string; at: number; who?: string; yr?: number; data: string }>(),
  calls: [] as { gameId: string; day: number; force: boolean }[],
}));

vi.mock("./idb", () => ({
  dbOk: async () => true,
  onDbReady: () => () => {},
  dbPut: async (s: { gameId: string; day: number; data: string }, force = false) => {
    h.calls.push({ gameId: s.gameId, day: s.day, force });
    const cur = h.games.get(s.gameId);
    if (cur && cur.day > s.day && !force) return true; // real dbPut keeps the further-along copy
    h.games.set(s.gameId, { ...s, name: s.gameId, at: Date.now() });
    return true;
  },
  dbGet: async (id: string) => h.games.get(id) ?? null,
  dbMetaAll: async () =>
    [...h.games.values()]
      .map((g) => ({ gameId: g.gameId, day: g.day, name: g.name, at: g.at, who: g.who, yr: g.yr, size: g.data.length }))
      .sort((a, b) => b.at - a.at),
  dbDelete: async (id: string) => h.games.delete(id),
  persist: async () => true,
  usage: async () => ({ used: 0, quota: 1e9, persisted: true }),
}));

const RealCS = globalThis.CompressionStream;
class DelayedCS {
  static pending: DelayedCS[] = [];
  release!: () => void;
  private gate = new Promise<void>((r) => (this.release = r));
  readonly writable: WritableStream<Uint8Array>;
  readonly readable: ReadableStream<Uint8Array>;
  constructor(format: CompressionFormat = "gzip") {
    const real = new RealCS(format);
    const delay = new TransformStream<Uint8Array, Uint8Array>({
      transform: async (chunk, controller) => {
        await this.gate;
        controller.enqueue(chunk);
      },
    });
    void real.readable.pipeTo(delay.writable);
    this.writable = real.writable;
    this.readable = delay.readable;
    DelayedCS.pending.push(this);
  }
  static releaseAll() {
    for (const d of DelayedCS.pending.splice(0)) d.release();
  }
}

let mem: Map<string, string>;
let store: typeof import("./store");
const flush = () => new Promise((r) => setTimeout(r, 20));

function saveJson(gameId: string, day: number, big = false) {
  const s = newGame(7, "mad", "Test", 2012);
  s.gameId = gameId;
  s.day = day;
  if (big) (s as unknown as { pad: string }).pad = "x".repeat(1_600_000);
  return serialize(s);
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
  vi.stubGlobal("CompressionStream", DelayedCS as unknown as typeof CompressionStream);
});
afterAll(() => {
  vi.unstubAllGlobals();
  DelayedCS.pending = [];
});

beforeEach(async () => {
  mem.clear();
  h.games.clear();
  h.calls.length = 0;
  DelayedCS.pending = [];
  vi.resetModules();
  store = await import("./store");
});
afterEach(() => DelayedCS.releaseAll());

describe("[#322] save ordering", () => {
  it("a delayed autosave cannot restore an older day after a manual load and rollback", async () => {
    const id = "same-game";
    store.importSave(saveJson(id, 3));
    await flush(); // day 3 AUTO is in the DB
    store.save(store.SLOTS[1][0]); // manual day 3
    await flush();

    const g = store.game();
    g.day = 10;
    (g as unknown as { pad: string }).pad = "x".repeat(1_600_000);
    DelayedCS.pending = [];
    // Queue the day-10 AUTO before loading; the delayed stream is registered in constructor below.
    store.save(store.SLOTS[0][0]);
    await flush();
    const delayed = DelayedCS.pending[0];
    expect(delayed).toBeDefined();

    await store.loadSlot(store.SLOTS[1][0]); // explicit manual rollback to day 3
    store.game().day = 4;
    store.save(store.SLOTS[1][0]); // manual day 4
    await flush();
    expect(h.games.get(id)?.day).toBe(4);

    delayed.release();
    await flush();
    expect(h.games.get(id)?.day).toBe(4);
    await expect(store.latestSave()).resolves.toMatchObject({ day: 4 });
  });

  it("does not spend one rollback permission twice across queued snapshots", async () => {
    const id = "rollback-game";
    store.importSave(saveJson(id, 3));
    await flush(); // day-3 AUTO commits and consumes the rollback token
    const g = store.game();
    g.day = 4;
    (g as unknown as { pad: string }).pad = "x".repeat(1_600_000);
    DelayedCS.pending = [];
    store.save(store.SLOTS[1][0]); // compressed manual day 4, still holding the old token
    await flush();
    const delayed = DelayedCS.pending[0];
    expect(delayed).toBeDefined();

    // Another tab commits a much newer save before the manual compression finishes.
    const newer = { ...h.games.get(id)!, day: 20, data: saveJson(id, 20) };
    h.games.set(id, newer);
    h.calls.length = 0;

    delayed.release();
    await flush();
    expect(h.games.get(id)?.day).toBe(20);
    const last = h.calls[h.calls.length - 1];
    expect(last).toMatchObject({ gameId: id, day: 4, force: false });
  });
});
