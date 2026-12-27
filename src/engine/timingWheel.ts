// [#321] Stage 3 due-date scheduler: a calendar timing wheel (ring of near ticks) plus a binary min-heap for dates
// past the ring horizon. Entries keep a per-owner generation so invalidating a person/contract is O(1) and stale
// entries are discarded lazily when due. Stable ties are ordered by schedule sequence. Pure engine code; not wired
// into GameState yet. Timing-wheel design follows Varghese & Lauck (1997), hashed and hierarchical timing wheels.
export interface DueEntry<T> {
  owner: number;
  generation: number;
  due: number;
  seq: number;
  payload: T;
}

export interface TimingWheelOptions {
  /** Ring slots in ticks (days). Default 1024. Dates further than `size` ticks use the overflow heap. */
  size?: number;
}

const DEFAULT_SIZE = 1024;

function earlier<T>(a: DueEntry<T>, b: DueEntry<T>): boolean {
  return a.due < b.due || (a.due === b.due && a.seq < b.seq);
}

export class TimingWheel<T> {
  readonly size: number;
  private now = 0;
  private seq = 0;
  private readonly ring: DueEntry<T>[][];
  private readonly future: DueEntry<T>[] = [];
  private readonly generations = new Map<number, number>();
  private ringCount = 0;
  private futureCount = 0;

  constructor(options: TimingWheelOptions = {}) {
    const size = options.size ?? DEFAULT_SIZE;
    if (!Number.isInteger(size) || size < 2 || size > 65536) throw new Error("Invalid timing wheel size");
    this.size = size;
    this.ring = Array.from({ length: size }, () => []);
  }

  get nowTick(): number {
    return this.now;
  }
  /** Entries stored in the ring or overflow heap, including entries later invalidated. */
  get pending(): number {
    return this.ringCount + this.futureCount;
  }
  get ringEntries(): number {
    return this.ringCount;
  }
  get overflowEntries(): number {
    return this.futureCount;
  }

  /** Current cancellation generation for an owner. */
  generation(owner: number): number {
    return this.generations.get(owner) ?? 0;
  }

  /** Invalidate every previously scheduled entry for this owner in O(1); later schedules use the new generation. */
  invalidate(owner: number): number {
    const next = this.generation(owner) + 1;
    this.generations.set(owner, next);
    return next;
  }

  /** Schedule payload at an integer tick strictly after now. Ties are delivered in schedule order. */
  schedule(owner: number, due: number, payload: T): DueEntry<T> {
    if (!Number.isSafeInteger(owner)) throw new RangeError("Owner must be a safe integer");
    if (!Number.isSafeInteger(due) || due <= this.now) throw new RangeError("Due tick must be a safe integer after now");
    const entry: DueEntry<T> = {
      owner,
      generation: this.generation(owner),
      due,
      seq: this.seq++,
      payload,
    };
    if (due - this.now <= this.size) {
      this.ring[due % this.size].push(entry);
      this.ringCount++;
    } else {
      this.heapPush(entry);
      this.futureCount++;
    }
    return entry;
  }

  /** Advance to `target` and visit every live due entry in (due, seq) order without allocating a result array. */
  forEachDue(target: number, visit: (entry: DueEntry<T>) => void): number {
    if (!Number.isSafeInteger(target) || target < this.now) throw new RangeError("Target tick must be an integer not before now");
    let delivered = 0;
    while (this.now < target) {
      const tick = this.now + 1;
      const bucket = this.ring[tick % this.size];
      if (bucket.length) {
        this.ringCount -= bucket.length;
        const live: DueEntry<T>[] = [];
        for (const entry of bucket) if (entry.generation === this.generation(entry.owner)) live.push(entry);
        bucket.length = 0;
        if (live.length > 1) live.sort((a, b) => a.seq - b.seq);
        for (const entry of live) {
          visit(entry);
          delivered++;
        }
      }
      this.now = tick;
      this.promote();
    }
    return delivered;
  }

  /** Advance to `target` and return live due entries in (due, seq) order. */
  drain(target: number): DueEntry<T>[] {
    const out: DueEntry<T>[] = [];
    this.forEachDue(target, (entry) => out.push(entry));
    return out;
  }

  private promote(): void {
    const horizon = this.now + this.size;
    while (this.future.length && this.future[0].due <= horizon) {
      const entry = this.heapPop();
      this.futureCount--;
      this.ring[entry.due % this.size].push(entry);
      this.ringCount++;
    }
  }

  private heapPush(entry: DueEntry<T>): void {
    const heap = this.future;
    heap.push(entry);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!earlier(heap[i], heap[parent])) break;
      [heap[i], heap[parent]] = [heap[parent], heap[i]];
      i = parent;
    }
  }

  private heapPop(): DueEntry<T> {
    const heap = this.future,
      top = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1,
          right = left + 1;
        let best = i;
        if (left < heap.length && earlier(heap[left], heap[best])) best = left;
        if (right < heap.length && earlier(heap[right], heap[best])) best = right;
        if (best === i) break;
        [heap[i], heap[best]] = [heap[best], heap[i]];
        i = best;
      }
    }
    return top;
  }
}
