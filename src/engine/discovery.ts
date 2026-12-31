import { fnv } from "./rng";
import type { Feature, Product } from "./types";

/** the hidden worth of a feature: 2, 1 or 0, a third each. The MVP is the product itself and compliance work just
 *  counts as done: the thirds are about ideas tried on top. */
export function fitOf(p: Product, f: Feature): 0 | 1 | 2 {
  if (f.origin === "compliance" || f.origin === "mvp") return 1;
  let h = fnv(`${p.id}|${f.name}`);
  // MurmurHash3's fmix32 finaliser, so similar names don't land together
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  const u = (h >>> 0) / 2 ** 32;
  return u < 1 / 3 ? 2 : u < 2 / 3 ? 1 : 0;
}
