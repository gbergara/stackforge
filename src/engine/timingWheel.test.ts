// [#321] Stage 3 due-date timing wheel: ring wrap, overflow heap, stable tie order and cancellation generations.
import { describe, expect, it } from "vitest";
import { TimingWheel, type DueEntry } from "./timingWheel";

function oracleCase(size: number) {
  const wheel = new TimingWheel<string>({ size }),
    entries: DueEntry<string>[] = [],
    generations = new Map<number, number>();
  let seed = 12345,
    now = 0,
    seq = 0;
  const next = (n: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % n;
  };
  for (let step = 0; step < 400; step++) {
    const action = next(4);
    if (action <= 1) {
      const owner = next(25),
        due = now + 1 + next(80),
        payload = `s${step}`;
      const entry = wheel.schedule(owner, due, payload);
      entries.push({ ...entry, seq: seq++ });
    } else if (action === 2) {
      const owner = next(25);
      wheel.invalidate(owner);
      generations.set(owner, (generations.get(owner) ?? 0) + 1);
    } else {
      const target = now + next(18);
      const want = entries
        .filter((e) => e.due <= target && e.generation === (generations.get(e.owner) ?? 0))
        .sort((a, b) => a.due - b.due || a.seq - b.seq);
      const got = wheel.drain(target);
      expect(
        got.map((e) => e.payload),
        `size=${size} step=${step} target=${target}`,
      ).toEqual(want.map((e) => e.payload));
      for (let i = 0; i < got.length; i++) {
        expect(got[i].due).toBe(want[i].due);
        expect(got[i].seq).toBe(want[i].seq);
        expect(got[i].generation).toBe(want[i].generation);
      }
      now = target;
      for (let i = entries.length - 1; i >= 0; i--) if (entries[i].due <= target) entries.splice(i, 1);
    }
  }
}

describe("[#321] timing wheel", () => {
  it("matches a sorted oracle across ring wrap, overflow promotion, invalidations and advances", () => {
    oracleCase(4);
    oracleCase(7);
    oracleCase(64);
  });

  it("keeps stable schedule order for equal due ticks, including overflow promotion", () => {
    const wheel = new TimingWheel<string>({ size: 4 });
    const first = wheel.schedule(1, 10, "a");
    wheel.schedule(2, 2, "b");
    void first;
    wheel.drain(6); // promotes the far entry into the ring while still 4 ticks away
    wheel.schedule(3, 10, "c");
    wheel.schedule(4, 10, "d");
    const due = wheel.drain(10);
    expect(due.map((e) => e.payload)).toEqual(["a", "c", "d"]);
    expect(due.map((e) => e.seq)).toEqual([0, 2, 3]);
    expect(wheel.pending).toBe(0);
    expect(wheel.nowTick).toBe(10);
  });

  it("cancels old generations in O(1) and lets the owner schedule again", () => {
    const wheel = new TimingWheel<number>({ size: 8 });
    wheel.schedule(7, 3, 1);
    wheel.schedule(7, 5, 2);
    expect(wheel.generation(7)).toBe(0);
    expect(wheel.invalidate(7)).toBe(1);
    wheel.schedule(7, 5, 3);
    expect(wheel.drain(5).map((e) => e.payload)).toEqual([3]);
    expect(wheel.pending).toBe(0);
    // stale entries already in the overflow heap are skipped too
    wheel.schedule(8, 100, 4);
    wheel.invalidate(8);
    wheel.schedule(8, 100, 5);
    expect(wheel.drain(100).map((e) => e.payload)).toEqual([5]);
  });

  it("streams due entries with forEachDue and rejects invalid ticks", () => {
    const wheel = new TimingWheel<number>({ size: 4 });
    for (let i = 1; i <= 6; i++) wheel.schedule(i, i * 2, i);
    const seen: number[] = [];
    expect(wheel.forEachDue(12, (e) => seen.push(e.payload))).toBe(6);
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
    expect(wheel.pending).toBe(0);

    expect(() => new TimingWheel({ size: 1 })).toThrow(/size/);
    expect(() => new TimingWheel({ size: 70000 })).toThrow(/size/);
    expect(() => wheel.schedule(1, 12, 9)).toThrow(/after now/);
    expect(() => wheel.schedule(1, 13.5, 9)).toThrow(/safe integer/);
    expect(() => wheel.drain(11)).toThrow(/not before/);
  });

  it("handles a large stream of events across a year within the ring and overflow", () => {
    const wheel = new TimingWheel<number>({ size: 1024 });
    const n = 100_000;
    for (let i = 0; i < n; i++) wheel.schedule(i, 1 + (i % 365), i);
    let count = 0,
      sum = 0;
    wheel.forEachDue(365, (e) => {
      count++;
      sum += e.payload;
    });
    expect(count).toBe(n);
    expect(sum).toBe((n * (n - 1)) / 2);
    expect(wheel.pending).toBe(0);
  });
});
