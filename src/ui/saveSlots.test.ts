// [#165] Saves in this browser: a slot can be deleted (store → localStorage → the list the Saves panel reads), only
// that slot, and never the slot of the game being played.
import { beforeAll, describe, expect, it } from "vitest";

const mem = new Map<string, string>();
beforeAll(() => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
    clear: () => mem.clear(),
  };
});

describe("[#165] deleting a save slot", () => {
  it("removes only the chosen slot, and refuses the game being played", async () => {
    const store = await import("./store");
    const [[auto], [mine], [aside]] = store.SLOTS;
    await store.startNew();
    const playing = store.currentGameId();
    mem.set(auto, JSON.stringify({ gameId: playing, start: "1996-01-01", day: 5 }));
    mem.set(mine, JSON.stringify({ gameId: "old-game", start: "1996-01-01", day: 900 }));
    mem.set(aside, JSON.stringify({ gameId: "old-game", start: "1996-01-01", day: 800 }));
    expect(store.slotInfo(mine)?.gameId).toBe("old-game");
    expect(store.deleteSlot(mine)).toBe(true);
    expect(mem.has(mine)).toBe(false);
    expect(mem.has(aside)).toBe(true); // the same game in another slot is untouched
    expect(store.deleteSlot(auto)).toBe(false); // the game being played
    expect(mem.has(auto)).toBe(true);
    expect(store.deleteSlot("not-a-slot")).toBe(false);
  });
});
