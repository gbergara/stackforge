import { tr } from "../i18n/core";
// [M76] The end of a product: sell it to a buyer, or shut it down.
import type { GameState, Product } from "./types";
import { multiple } from "./funding";

/** What a buyer would pay: small software businesses sell for a multiple of yearly revenue (subscriptions × 12, or the
 * last 12 months' sales and ads when higher), about half what investors
 * pay for a fast-growing startup in the same year, adjusted for the rating (Damodaran, revenue multiples; micro-SaaS
 * deals typically 2–6× ARR). Free products sell for their audience: about €1 a user. */
/** [bot finding] What a product earned in the last 12 closed months, from the books (licence sales, subscriptions, ads). */
export function yearRevenue(s: GameState, p: Product) {
  let v = 0;
  for (const m of s.monthly.slice(-12)) for (const [k, x] of Object.entries(m.books?.rev ?? {})) if (k.split("|")[1] === p.name) v += x;
  return v;
}
export function saleValue(s: GameState, p: Product) {
  // a one-off or ad-funded product has no MRR: its yearly revenue is what the books show
  const arr = Math.max(p.mrr * 12, yearRevenue(s, p)),
    m = Math.max(1, multiple(s) * 0.5) * (0.6 + 0.1 * p.rating);
  return Math.round(Math.max(arr * m, p.users * 1) / 1000) * 1000;
}
/** Buyers named in sale offers (kept English in the save, translated where shown). */
export const buyerLabels = () => [
  tr("A bigger rival"),
  tr("A private equity fund"),
  tr("A solo founder"),
  tr("An agency"),
  tr("A company in the same market"),
];
