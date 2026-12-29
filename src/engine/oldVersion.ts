// [#125] Old versions after a rewrite of an installed client. Web apps have none: a deploy updates everyone. Users of an
// installed app move to the new version over time, as an exponential decay at the old client's pace: phone apps half
// in 7 days (Möller et al. 2012, Update behavior in app markets), desktop software 91.2% still on the old version after
// 18 months (a corporate Office upgrade, CEI working paper 2012-2, Hitotsubashi University). Keeping the old version
// means fixing and adapting a second codebase with no new features: corrective + adaptive work, 35.6% of maintenance
// (Lientz & Swanson 1980), so its users' bugs come 35.6% more often. Switching it off gives 90 days' notice; then the
// users still on it upgrade or leave, 11.3% of them leaving: forced migration raised churn by 11.27 points
// (Dikareva-Brugman, Guyt, Konuș & Verhoef 2024, Journal of Interactive Marketing).
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { feed, rng } from "./core";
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
/** extra bugs today from the old codebase, given the bugs that surfaced on the main one */
export function legacyBugs(s: GameState, p: Product, found: number): number {
  if (!p.legacy || found <= 0) return 0;
  return rng(s).poisson(found * LEGACY_MAINT * p.legacy.share);
}
export function legacyDay(s: GameState, p: Product) {
  const l = p.legacy;
  if (!l) return;
  if (l.off != null && s.day >= l.off) {
    const left = p.users * l.share,
      gone = Math.round(left * LEGACY_CHURN),
      payGone = Math.round(p.paying * l.share * LEGACY_CHURN);
    p.users = Math.max(0, p.users - gone);
    p.paying = Math.max(0, Math.min(p.users, p.paying - payGone));
    p.legacy = undefined;
    feed(
      s,
      gone ? "bad" : "good",
      feedMsg("{{name}}: the old version is switched off", { name: p.name }),
      feedMsg("{{v0}} users had to move: {{v1}} left rather than upgrade.", { v0: Math.round(left), v1: gone }),
    );
    return;
  }
  l.share *= 1 - legacyRate(l.from);
  if (l.share * p.users < 1) {
    p.legacy = undefined;
    feed(s, "good", feedMsg("{{name}}: everyone is on the new version", { name: p.name }), feedMsg("The old version can go."));
  }
}
export function sunsetLegacy(s: GameState, id: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p?.legacy) return tr("No old version is running.");
  if (p.legacy.off != null) return tr("Already switching off on day {{v0}}.", { v0: p.legacy.off });
  p.legacy.off = s.day + LEGACY_NOTICE;
  feed(
    s,
    "",
    feedMsg("{{name}}: the old version will be switched off", { name: p.name }),
    feedMsg("Notice given: in {{v0}} days. {{v1}} users are still on it.", { v0: LEGACY_NOTICE, v1: legacyUsers(p) }),
  );
  return tr("The old version of {{name}} switches off in {{v0}} days.", { name: p.name, v0: LEGACY_NOTICE });
}
