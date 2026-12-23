// Seeded randomness. Every random outcome in the simulation goes through an Rng whose
// 128-bit state is part of the save, so a saved game continues the exact same stream.

/** [M1] SplitMix32 (Steele, Lea & Flood 2014): expands one 32-bit seed into well-mixed state words. */
export function splitmix32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    return (t ^= t >>> 15) >>> 0;
  };
}

export type RngState = [number, number, number, number];

/** [M1] xoshiro128** (Blackman & Vigna 2021). */
export class Rng {
  s: RngState;
  draws = 0;
  constructor(seedOrState: number | RngState) {
    if (typeof seedOrState === "number") {
      const sm = splitmix32(seedOrState);
      this.s = [sm(), sm(), sm(), sm()];
    } else this.s = seedOrState; // shares the array: the game state's rng field stays in sync

  }
  /** Uniform in [0, 1). */
  next(): number {
    const s = this.s;
    const t = s[1] << 9;
    let r = Math.imul(s[1], 5);
    r = Math.imul((r << 7) | (r >>> 25), 9);
    s[2] ^= s[0];
    s[3] ^= s[1];
    s[1] ^= s[2];
    s[0] ^= s[3];
    s[2] ^= t;
    s[3] = (s[3] << 11) | (s[3] >>> 21);
    this.draws++;
    return (r >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + this.next() * (b - a);
  }
  int(a: number, b: number): number {
    return a + Math.floor(this.next() * (b - a + 1));
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.next() * a.length)];
  }
  /** [M2] Normal deviate, Box–Muller transform (1958). */
  gauss(mu = 0, sd = 1): number {
    let u = 0;
    while (u === 0) u = this.next();
    const v = this.next();
    return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  /** Lognormal deviate: e^N(ln median, sigma). */
  lognormal(median: number, sigma: number): number {
    return Math.exp(this.gauss(Math.log(median), sigma));
  }
  /** [M3] Poisson count, Knuth's multiplication method (TAOCP vol. 2 §3.4.1). Normal approximation above λ = 30. */
  poisson(lambda: number): number {
    if (lambda <= 0) return 0;
    if (lambda > 30) return Math.max(0, Math.round(this.gauss(lambda, Math.sqrt(lambda))));
    const L = Math.exp(-lambda);
    let k = 0,
      p = 1;
    do {
      k++;
      p *= this.next();
    } while (p > L);
    return k - 1;
  }
  /** [M18] Exponential waiting time with the given mean (inverse-transform sampling). */
  exponential(mean: number): number {
    return -Math.log(1 - this.next()) * mean;
  }
  /** [M4] Roulette-wheel (fitness-proportionate) selection. */
  weighted<T>(items: readonly T[], w: (x: T) => number): T {
    const ws = items.map(w);
    const tot = ws.reduce((a, b) => a + b, 0);
    let r = this.next() * tot;
    for (let i = 0; i < items.length; i++) {
      r -= ws[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }
  id(prefix: string): string {
    return prefix + Math.floor(this.next() * 2 ** 31).toString(36);
  }
}

/** FNV-1a 32-bit hash, for traits derived from names (no RNG draw needed). */
export function fnv(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
