// [#28] Platform shifts. A consumer product reaches only the people on the devices it runs on:
//   reach = desktop share × (works on desktop) + (mobile + tablet share) × (works on phones),
// where a phone app built for iOS or Android reaches that system's share of phones (React Native and Flutter reach
// both), and a web-only product reaches phones only through the browser, 14% of mobile time (Flurry 2015). Device
// and mobile-OS shares are StatCounter's yearly figures (data/platforms.ts), interpolated within the year. Business
// software (bought for desktops at work) and games (consoles and PCs) are not affected.
// When most of the market moves to phones, a web or desktop product's ceiling shrinks: the cure is a rewrite of the
// client layer (Product → Tech: migrate to a phone client), the platform shifts of Christensen (1997) and Cusumano (2010).
import { CATS, type CategoryId } from "./data/categories";
import { MOBILE_WEB_TIME, PLATFORM_SHARE } from "./data/platforms";
import type { Product } from "./types";

export interface Devices {
  desktop: number;
  mobile: number;
  ios: number;
  android: number;
}
/** Device shares (0–1) in a fractional year. */
export function devicesAt(yf: number): Devices {
  const T = PLATFORM_SHARE;
  if (yf < T[0][0]) return { desktop: 1, mobile: 0, ios: T[0][4] / 100, android: T[0][5] / 100 };
  const i = Math.min(T.length - 1, Math.floor(yf) - T[0][0]),
    a = T[i],
    b = T[Math.min(T.length - 1, i + 1)],
    f = Math.min(1, Math.max(0, yf - a[0]));
  const at = (k: number) => (a[k] + (b[k] - a[k]) * f) / 100;
  const desk = at(1),
    mob = at(2) + at(3);
  return { desktop: desk / (desk + mob), mobile: mob / (desk + mob), ios: at(4), android: at(5) };
}
const DESKTOP_CLIENT = ["win32", "electron"];
/** Does the platform shift apply to this category? Consumer software, not games. */
export const shiftApplies = (cat: CategoryId) => !CATS[cat].b2b && cat !== "game";

/** Share of the category's potential users a product can reach with its stack (1 = everyone). */
export function platformReach(p: Pick<Product, "stack" | "cat">, yf: number): { reach: number; d: Devices; desk: boolean; phone: number } {
  const d = devicesAt(yf),
    web = !!p.stack.frontend && p.stack.frontend !== "none",
    c = p.stack.client ?? "none";
  const desk = web || DESKTOP_CLIENT.includes(c);
  const native = c === "rn" || c === "flutter" ? d.ios + d.android : c === "ios" ? d.ios : c === "android" ? d.android : 0;
  const phone = Math.max(Math.min(1, native), web ? MOBILE_WEB_TIME : 0);
  if (!shiftApplies(p.cat)) return { reach: 1, d, desk, phone };
  return { reach: Math.min(1, d.desktop * (desk ? 1 : 0) + d.mobile * phone), d, desk, phone };
}
