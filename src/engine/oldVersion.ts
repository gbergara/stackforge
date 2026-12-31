import type { Product } from "./types";
export const LEGACY_MAINT = 0.356;
export const LEGACY_NOTICE = 90;
export const LEGACY_CHURN = 0.1127;
export const legacyUsers = (p: Product) => (p.legacy ? Math.round(p.users * p.legacy.share) : 0);
