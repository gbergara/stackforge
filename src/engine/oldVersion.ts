import type { GameState, Product } from "./types";

export const PHONE_CLIENT = ["ios", "android", "rn", "flutter"];
export const LEGACY_HALF_PHONE = 7;
export const LEGACY_DESK_LEFT = 0.912;
export const LEGACY_DESK_DAYS = 18 * 30.44;
export const LEGACY_MAINT = 0.356;
export const LEGACY_NOTICE = 90;
export const LEGACY_CHURN = 0.1127;
/** the daily share of old-version users who move to the new one */
export const legacyRate = (from: string) =>
  PHONE_CLIENT.includes(from) ? 1 - Math.pow(0.5, 1 / LEGACY_HALF_PHONE) : 1 - Math.pow(LEGACY_DESK_LEFT, 1 / LEGACY_DESK_DAYS);

/** After the client layer is rebuilt: everyone starts on the old version, if it was an installed app with users. */
export function startLegacy(s: GameState, p: Product, from: string | null | undefined) {
  if (!from || from === "none" || p.stage !== "live" || !(p.users > 0)) return;
  p.legacy = { from, start: s.day, share: 1 };
}
export const legacyUsers = (p: Product) => (p.legacy ? Math.round(p.users * p.legacy.share) : 0);
