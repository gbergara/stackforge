// [#99][#228] A product's hosting and distribution bill a month. What it pays depends on what the product is:
//  - hosted web products (website, SaaS, shop, community, API, AI), mobile apps with a backend, games with online
//    features and desktop software with cloud features pay for app servers, traffic, licences, requests and AI;
//  - desktop software and games without online features run on the customer's device: no app servers or licences,
//    only a download/update site, plus boxed media and retail margin per copy sold in the boxed era;
//  - mobile apps without a backend have no servers at all: the app store delivers them, for its commission.
// Prices by kind of hosting, channel and year: data/hosting.ts.
import type { GameState, Product } from "./types";
import {
  AI_USER,
  API_CALLS,
  API_REQ_COST,
  BOX_SHARE,
  CAP0,
  CLOUD_FEATURES,
  CLOUD_PAGES,
  DIST_MB,
  GAME_DIGITAL_FROM,
  HOST_BASE,
  HOST_GB,
  LICENCE,
  LINE_GB,
  MEDIA_COST,
  ONLINE_GAME_FEATURES,
  PAGE_MB,
  PAGES,
  PLATFORM_CUT,
  RETAIL_CUT,
  SERVERLESS_USER,
  SMALL_DEV_CUT,
  SMALL_DEV_FROM,
  SMALL_DEV_LIMIT,
  STORE_FROM,
  type Series,
} from "./data/hosting";

/** geometric interpolation between anchor years, flat outside */
export function at(t: Series, y: number): number {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y <= t[i][0]) {
      const [y0, v0] = t[i - 1],
        [y1, v1] = t[i];
      return v0 * Math.pow(v1 / v0, (y - y0) / (y1 - y0));
    }
  return t[t.length - 1][1];
}
/** linear interpolation between anchor years, flat outside (for shares that may reach 0) */
export function linearAt(t: Series, y: number): number {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y <= t[i][0]) {
      const [y0, v0] = t[i - 1],
        [y1, v1] = t[i];
      return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
    }
  return t[t.length - 1][1];
}
export type HostProduct = Pick<Product, "stack" | "users" | "cat"> & Partial<Pick<Product, "model" | "features">>;
export type ChannelProduct = Pick<Product, "cat" | "model" | "stack"> & Partial<Pick<Product, "features" | "users">>;

export type HostMode = "hosted" | "distribution" | "none";
export interface HostBill {
  /** app servers (0 for an offline app) */
  servers: number;
  /** fixed hosting base: servers × plan, or one download/update site for an offline app */
  base: number;
  traffic: number;
  licence: number;
  /** AI inference + per-request + serverless charges */
  extra: number;
  gb: number;
  total: number;
  mode: HostMode;
  /** AI inference part of extra */
  ai: number;
  /** API/AI per-request part of extra */
  requests: number;
  /** serverless request part of extra */
  serverless: number;
  /** download/update traffic part of gb */
  downloadGb: number;
}

const done = (p: Partial<Pick<Product, "features">> | undefined, names: Set<string>) =>
  (p?.features ?? []).some((f) => f.status === "done" && names.has(f.name.toLowerCase()));
const MOBILE_CLIENTS = new Set(["ios", "android", "rn", "flutter"]);
/** App Store / Play distribution (mobile apps, and games shipped to phones) */
export function appStoreProduct(p: Pick<Product, "cat" | "stack">, y = 9999): boolean {
  return p.cat === "mobile" || (p.cat === "game" && y >= STORE_FROM && MOBILE_CLIENTS.has(p.stack?.client ?? ""));
}
/** Does the stack have server-side code? ("none" means it runs only on the customer's device.) */
export const hasBackend = (p: Pick<Product, "stack">) => !!p.stack?.backend && p.stack.backend !== "none";
/** Desktop app with a cloud feature (Cloud sync, Collaboration) needs a backend and its hosting. */
export const hasCloud = (p: Partial<Pick<Product, "cat" | "features">>) => p.cat === "desktop" && done(p, CLOUD_FEATURES);
/** Game with an online feature (Multiplayer, Leaderboards, Cloud saves) needs game servers. */
export const isOnlineGame = (p: Partial<Pick<Product, "cat" | "features">>) => p.cat === "game" && done(p, ONLINE_GAME_FEATURES);
/** Whether the product needs app servers at all (desktop, mobile and game rules by kind). */
export function needsAppServers(p: Pick<Product, "cat" | "stack"> & Partial<Pick<Product, "features">>): boolean {
  if (p.cat === "desktop") return hasCloud(p);
  if (p.cat === "game") return isOnlineGame(p);
  if (p.cat === "mobile") return hasBackend(p);
  return true;
}
/** Runs on the customer's device with no app servers (hosted only for distribution/updates). */
export const isOfflineProduct = (p: Pick<Product, "cat" | "stack"> & Partial<Pick<Product, "features">>) => !needsAppServers(p);

/** downloads/updates a month, GB: digital share only (boxed copies don't download over the network) */
function downloadGbOf(p: HostProduct, y: number, users: number): number {
  if (p.cat !== "desktop" && p.cat !== "game") return 0;
  if (appStoreProduct(p as Pick<Product, "cat" | "stack">, y)) return 0;
  const boxed = linearAt(BOX_SHARE[p.cat], y),
    mb = at(DIST_MB[p.cat], y);
  return (users * mb * (1 - boxed)) / 1024;
}

/** what a product would pay a month on `host` in year y (fractional years are fine) */
export function hostBill(p: HostProduct, y: number, host: string = p.stack?.host ?? "shared"): HostBill {
  const users = Math.max(0, p.users ?? 0),
    hostKey = host && host in HOST_BASE ? host : "shared",
    basePrice = at(HOST_BASE[hostKey], y),
    gbPrice = at(HOST_GB[hostKey], y),
    hosted = needsAppServers(p as Pick<Product, "cat" | "stack">);
  if (!hosted) {
    if (appStoreProduct(p as Pick<Product, "cat" | "stack">, y))
      return {
        servers: 0,
        base: 0,
        traffic: 0,
        licence: 0,
        extra: 0,
        gb: 0,
        total: 0,
        mode: "none",
        ai: 0,
        requests: 0,
        serverless: 0,
        downloadGb: 0,
      };
    const downloadGb = downloadGbOf(p, y, users),
      traffic = downloadGb * gbPrice;
    return {
      servers: 0,
      base: basePrice,
      traffic,
      licence: 0,
      extra: 0,
      gb: downloadGb,
      total: Math.round(basePrice + traffic),
      mode: "distribution",
      ai: 0,
      requests: 0,
      serverless: 0,
      downloadGb,
    };
  }
  const pages = p.cat === "desktop" ? CLOUD_PAGES : (PAGES[p.cat] ?? 30),
    appGb = (users * pages * at(PAGE_MB, y)) / 1024,
    downloadGb = downloadGbOf(p, y, users),
    gb = appGb + downloadGb,
    cap = CAP0 * Math.pow(2, (y - 1995) / 3);
  let servers = Math.max(1, Math.ceil(users / cap));
  if (hostKey === "closet") servers = Math.max(servers, Math.ceil(gb / at(LINE_GB, y))); // more lines into the office
  const base = hostKey === "serverless" ? at(HOST_BASE.serverless, y) : servers * basePrice,
    traffic = gb * gbPrice;
  const licence = (["backend", "db"] as const).reduce((a, g) => {
    const v = p.stack?.[g];
    if (!v || v === "none") return a;
    const t = LICENCE[v];
    return a + (t ? at(t, y) * servers : 0);
  }, 0);
  const ai = p.cat === "ai" && y >= 2023 ? users * at(AI_USER, y) : 0,
    requests = (p.cat === "api" || p.cat === "ai" ? users * (API_CALLS[p.cat] ?? 0) * at(API_REQ_COST, y) : 0) / 1e6,
    serverless = hostKey === "serverless" ? users * SERVERLESS_USER : 0,
    extra = ai + requests + serverless;
  return {
    servers,
    base,
    traffic,
    licence,
    extra,
    gb,
    total: Math.round(base + traffic + licence + extra),
    mode: "hosted",
    ai,
    requests,
    serverless,
    downloadGb,
  };
}
/** what one more active user adds to the bill (traffic, licences, AI), €/month: averaged over the next 1,000 users */
export const perUserCost = (p: HostProduct, y: number) =>
  (hostBill({ ...p, users: (p.users ?? 0) + 1000 }, y).total - hostBill(p, y).total) / 1000;

export interface ChannelInfo {
  /** share of copies sold boxed in retail */
  boxedShare: number;
  /** retail/distributor share of a boxed sale */
  retailRate: number;
  /** physical media, box, manual and shipping per boxed copy, € */
  mediaPerCopy: number;
  /** digital store/app store share of digital or app revenue */
  platformRate: number;
  /** blended share of product revenue kept by channels (boxed retail + digital stores + app stores) */
  feeRate: number;
  smallDev: boolean;
  appStore: boolean;
}
/** How this kind of product reaches customers, and what each channel takes, in year y. */
export function channelOf(p: ChannelProduct, y: number, annual = 0): ChannelInfo {
  const model = p.model ?? "sub",
    appStore = appStoreProduct(p, y),
    smallDev = y >= SMALL_DEV_FROM && annual <= SMALL_DEV_LIMIT;
  let boxedShare = 0,
    mediaPerCopy = 0,
    platformRate = 0,
    feeRate = 0;
  if (appStore) {
    const storeRate = y >= STORE_FROM ? (smallDev ? SMALL_DEV_CUT : PLATFORM_CUT) : 0;
    platformRate = model === "ads" ? 0 : storeRate; // ads sold directly aren't store-billed
    feeRate = platformRate;
  } else if (p.cat === "game") {
    if (model === "ads") {
      // free game with ads sold directly: no store cut
    } else if (model === "once") {
      boxedShare = linearAt(BOX_SHARE.game, y);
      mediaPerCopy = boxedShare > 0 ? at(MEDIA_COST, y) : 0;
      const digital = y >= GAME_DIGITAL_FROM ? PLATFORM_CUT : 0;
      platformRate = digital;
      feeRate = boxedShare * RETAIL_CUT + (1 - boxedShare) * digital;
    } else {
      platformRate = y >= GAME_DIGITAL_FROM ? PLATFORM_CUT : 0;
      feeRate = platformRate;
    }
  } else if (p.cat === "desktop" && model === "once") {
    boxedShare = linearAt(BOX_SHARE.desktop, y);
    mediaPerCopy = boxedShare > 0 ? at(MEDIA_COST, y) : 0;
    feeRate = boxedShare * RETAIL_CUT;
  }
  return {
    boxedShare,
    retailRate: RETAIL_CUT,
    mediaPerCopy,
    platformRate,
    feeRate,
    smallDev,
    appStore,
  };
}
/** channel + store commissions on an amount of revenue (monthly or per sale), € */
export const channelFee = (p: ChannelProduct, y: number, revenue: number, annual = 0) =>
  revenue > 0 ? revenue * channelOf(p, y, annual).feeRate : 0;
/** cost of physical media and packaging for `copies` sold, € */
export const mediaCost = (p: ChannelProduct, y: number, copies: number, annual = 0) => {
  const c = channelOf(p, y, annual);
  return copies > 0 ? copies * c.boxedShare * c.mediaPerCopy : 0;
};
/** Trailing annual product revenue: MRR × 12 or the last twelve months in the books, whichever is higher. */
export function productAnnualRevenue(s: GameState, p: Product): number {
  let v = 0;
  for (const m of s.monthly.slice(-12)) {
    for (const [k, x] of Object.entries(m.books?.rev ?? {})) if (k.split("|")[1] === p.name) v += x;
  }
  for (const [k, x] of Object.entries(s.books?.rev ?? {})) if (k.split("|")[1] === p.name) v += x;
  return Math.max((p.mrr ?? 0) * 12, v);
}
