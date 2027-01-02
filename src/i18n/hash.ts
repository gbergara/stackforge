// [#363] A build-time compact form of a locale file: FNV-1a hashed keys and no entries whose translation is the
// English key itself. The source file keeps English keys for translators; the built game only needs to look them up.
export type CompactLocale = { _lang: { name: string; flag: string; locale?: string }; _seed: number } & Record<string, unknown>;

/** FNV-1a 32-bit with a seed, so each language can pick a collision-free one at build time. */
export function hashKey(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The first seed from `start` with no two keys colliding. */
export function findSeed(keys: Iterable<string>, start = 2166136261): number {
  for (let seed = start >>> 0; ; seed = (seed + 1) >>> 0) {
    const seen = new Set<number>();
    let ok = true;
    for (const key of keys) {
      const h = hashKey(key, seed);
      if (seen.has(h)) {
        ok = false;
        break;
      }
      seen.add(h);
    }
    if (ok) return seed;
  }
}

/** The locale table as shipped: `_lang`, `_seed` and hash → translation, dropping translations equal to the key. */
export function compactLocale(data: Record<string, unknown>): CompactLocale {
  const { _lang, ...rest } = data;
  const entries = Object.entries(rest);
  const seed = findSeed(entries.map(([k]) => k));
  const out: Record<string, unknown> = { _lang, _seed: seed };
  for (const [k, v] of entries) if (v !== k) out[hashKey(k, seed)] = v;
  return out as CompactLocale;
}
