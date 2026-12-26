// Pure mathematical models used by the simulation. Each one is a published algorithm or
// model; docs.ts documents them with formula, parameters, source and a live readout.

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** [M5] Logistic function (Verhulst 1838). */
export const logistic = (x: number, k = 1, x0 = 0) => 1 / (1 + Math.exp(-k * (x - x0)));

/** [M6] Bass diffusion (Bass 1969): one forward-Euler step of dN/dt = (p + q·N/M)(M − N). */
export const bassStep = (N: number, M: number, p: number, q: number, dt: number) => (N >= M ? 0 : (p + (q * N) / M) * (M - N) * dt);

/** [M7] Multinomial logit shares (McFadden 1974), log-sum-exp for stability. */
export function logitShares(U: number[]): number[] {
  const m = Math.max(...U);
  const e = U.map((u) => Math.exp(u - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

/** [M8] Bayesian average: shrink the observed mean R (v votes) toward a prior C with weight m. */
export const bayesAvg = (R: number, v: number, C: number, m: number) => (v * R + m * C) / (v + m);

/** [M9] Exponentially weighted moving average step. */
export const ewma = (x: number, target: number, alpha: number) => x + alpha * (target - x);

/** [M10] Brooks's law: communication channels in a group of n people. */
export const channels = (n: number) => (n * (n - 1)) / 2;

/** [M12] Bisection root finding on [a, b]. */
export function bisect(f: (x: number) => number, a: number, b: number, it = 60): number {
  let fa = f(a);
  for (let i = 0; i < it; i++) {
    const m = (a + b) / 2,
      fm = f(m);
    if (fm < 0 === fa < 0) {
      a = m;
      fa = fm;
    } else b = m;
  }
  return (a + b) / 2;
}

/**
 * Maximum-gain assignment of people (rows of G) to task slots (columns): each person and each slot used at most
 * once, unmatched allowed (gain 0). [#321] Run on the transposed matrix (slots as rows, dummy columns first then
 * people), so S task slots × P people costs O(S²·(P+S)) instead of dense person-rows O(P²·S). Both give the same
 * maximum total gain; only equal-gain ties can differ, so callers keep the dense Hungarian for small matrices
 * (including the reference parity fixtures) and use this when people outnumber slots.
 */
export function hungarianSlots(G: number[][]): number[] {
  const n = G.length;
  const out = new Array<number>(n).fill(-1);
  if (!n) return out;
  const s = G[0]?.length ?? 0;
  if (!s) return out;
  const m = s + n,
    rows = Array.from({ length: s }, () => new Float64Array(m));
  for (let j = 0; j < s; j++) {
    const row = rows[j];
    for (let i = 0; i < n; i++) {
      const g = G[i][j];
      if (g > 0) row[s + i] = -g;
    }
  }
  const pick = hungarianRows(rows);
  for (let j = 0; j < s; j++) {
    const c = pick[j];
    if (c >= s && c < s + n) out[c - s] = j;
  }
  return out;
}

/**
 * [M13] Hungarian algorithm (Kuhn 1955, Munkres 1957), O(n²m).
 * Minimum-cost assignment of n rows to m ≥ n columns. Returns the column for each row.
 */
export function hungarian(C: ArrayLike<number>[]): number[] {
  return hungarianRows(C);
}
function hungarianRows(C: ArrayLike<number>[]): number[] {
  const n = C.length;
  if (!n) return [];
  const m = C[0].length,
    INF = 1e18;
  // [#321] Typed arrays and reused row buffers cut allocations in the O(n²m) loop; arithmetic and tie order stay
  // identical so assignments match the reference implementation.
  const u = new Float64Array(n + 1),
    v = new Float64Array(m + 1),
    p = new Int32Array(m + 1),
    way = new Int32Array(m + 1),
    minv = new Float64Array(m + 1),
    used = new Uint8Array(m + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    minv.fill(INF);
    used.fill(0);
    do {
      used[j0] = 1;
      const i0 = p[j0],
        row = C[i0 - 1];
      let d = INF,
        j1 = 0;
      for (let j = 1; j <= m; j++)
        if (!used[j]) {
          const cur = row[j - 1] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < d) {
            d = minv[j];
            j1 = j;
          }
        }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += d;
          v[j] -= d;
        } else minv[j] -= d;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const a = Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) a[p[j] - 1] = j - 1;
  return a;
}

/** [M19] Annuity: fixed payment that repays P over n periods at rate r per period. */
export const annuity = (P: number, r: number, n: number) => (n <= 0 ? P : r > 0 ? (P * r) / (1 - Math.pow(1 + r, -n)) : P / n);
/** Present value of an annuity of `pmt` for n periods at rate r. */
export const pvAnnuity = (pmt: number, r: number, n: number) => (r > 0 ? (pmt * (1 - Math.pow(1 + r, -n))) / r : pmt * n);

/**
 * [M22] ADBUDG response curve (Little 1970): response to effort x with diminishing returns.
 * R(x) = lo + (hi − lo) · x^c / (d + x^c). c > 1 gives an S-shape, c ≤ 1 a concave curve.
 */
export const adbudg = (x: number, lo: number, hi: number, c: number, d: number) =>
  lo + ((hi - lo) * Math.pow(Math.max(0, x), c)) / (d + Math.pow(Math.max(0, x), c));

/**
 * [M23] Goel–Okumoto NHPP (1979): expected share of a product's latent defects found in a
 * period of exposure t at detection rate b is 1 − e^(−b·t).
 */
export const goelOkumotoFound = (latent: number, b: number, t: number) => latent * (1 - Math.exp(-b * t));

/** [M17] Banister impulse–response fatigue: F ← F·e^(−1/τ) + load. */
export const banister = (F: number, load: number, tau: number) => F * Math.exp(-1 / tau) + load;

/** [M24] Kano decay: a feature's delight fades toward "expected" with half-life h (days). */
export const kanoDelight = (ageDays: number, halfLife: number) => Math.pow(0.5, ageDays / halfLife);

/** [M20] Altman Z''-score for private non-manufacturing firms (Altman 1983/2000). */
export const altmanZ2 = (x1: number, x2: number, x3: number, x4: number) => 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4;

/** Standard normal CDF Φ(z), Abramowitz & Stegun (1964) 7.1.26 (|error| < 1.5e-7). */
export function normCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2,
    t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
