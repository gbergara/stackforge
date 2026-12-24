import { repAdd } from "./core";
import type { GameState } from "./types";

/** [#137] Reputation as a belief about quality that the market keeps updating (Board & Meyer-ter-Vehn 2013), with the
 * two dimensions of Rindova et al. 2005: being good (the user-weighted rating of live products) and being known
 * (how many people use them, on a log scale, full at about a million). Each day reputation closes 1/365 of the gap to
 * good × known, about 63% in a year, the time markets take to take in news (Jegadeesh & Titman 1993). Events (launches,
 * reviews, outages, late jobs) stay shocks on top. Below 1,000 users the market hasn't formed a view yet. */
export const REP_FULL_USERS = 1e6;
export const REP_MIN_USERS = 1000;
export function repTarget(s: GameState): number | null {
  let users = 0;
  let rated = 0;
  for (const p of s.products) {
    if (p.stage !== "live" || !(p.users > 0)) continue;
    users += p.users;
    rated += p.users * Math.max(0, Math.min(1, ((p.rating || 1) - 1) / 4));
  }
  if (users < REP_MIN_USERS) return null;
  const good = rated / users;
  const known = Math.min(1, Math.log1p(users) / Math.log1p(REP_FULL_USERS));
  return 100 * good * known;
}
export function reputationDay(s: GameState) {
  const t = repTarget(s);
  if (t == null) return;
  repAdd(s, (t - s.rep) * (1 - Math.exp(-1 / 365)), "What users think of your products");
}
