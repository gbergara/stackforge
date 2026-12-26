// [#99] What hosting cost, by kind and year (€ a month, nominal; interpolated geometrically between anchor years).
// Base: one small server's worth on each kind of hosting.
//  - office: the line plus power (~€15). Before ADSL (Telefónica, 1999) a 24/7 connection meant a 64 kbit/s leased
//    line (≈ 40,000 pesetas a month); then a business ADSL line, later fibre.
//  - shared: a shared web-hosting plan (1990s plans ≈ $20–50; today ≈ $3–5).
//  - dedicated: a rented dedicated server (Rackspace, 1998; later Hetzner, OVH).
//  - coloc: a 1U rack slot with a 1 Mbps commit, plus your own server written off over 36 months.
//  - vps: a rented virtual server (Linode 2003, the €5 VPS by the 2010s).
//  - paas: an app platform (Heroku GA 2009): a small dyno plus a database.
//  - cloud: an on-demand VM plus storage at list price (EC2 m1.small $0.10/h in 2006 → t3.small $0.0208/h).
//  - serverless: a base of almost nothing; you pay per request (AWS Lambda, 2014).
// Traffic: users × pages a month × page weight (HTTP Archive median page weight from 2010; earlier from Web
// Optimization studies of the late 1990s), at the price of a GB on that kind of hosting: IP transit for an office line
// or a rack (TeleGeography median transit price per Mbps ÷ ≈300 GB a month), bandwidth plans for shared, dedicated and
// VPS hosting, and list data-transfer prices for cloud.
// Licences: Oracle Database (per-processor licence plus 22% support, over three years); Windows Server for ASP/.NET.
// Capacity: active users one small server handles, doubling every three years (Moore's law on a server's throughput);
// an office line also caps the traffic you can serve from it.
export type Series = [number, number][];
const r = (x: string): Series =>
  x
    .trim()
    .split(/\s+/)
    .map((p) => p.split(":").map(Number) as [number, number]);

export const HOST_BASE: Record<string, Series> = {
  closet: r("1995:250 1999:250 2000:70 2003:45 2010:40 2024:45"),
  shared: r("1995:35 2000:15 2005:7 2010:5 2024:4"),
  dedicated: r("1997:300 2002:180 2008:90 2015:50 2024:45"),
  coloc: r("1998:500 2002:350 2008:200 2015:150 2024:140"),
  vps: r("2004:25 2008:20 2012:12 2016:6 2024:5"),
  paas: r("2009:50 2014:40 2020:30 2024:25"),
  cloud: r("2006:75 2010:60 2014:35 2018:25 2024:18"),
  serverless: r("2014:3 2024:1"),
};
/** € per GB served */
export const HOST_GB: Record<string, Series> = {
  closet: r("1995:8 1998:4 2000:2 2003:0.6 2005:0.3 2008:0.05 2010:0.025 2015:0.003 2024:0.001"),
  coloc: r("1995:8 1998:4 2000:2 2003:0.6 2005:0.3 2008:0.05 2010:0.025 2015:0.003 2024:0.001"),
  shared: r("1995:6 2000:1.5 2005:0.3 2010:0.05 2024:0.01"),
  dedicated: r("1997:3 2000:1 2005:0.2 2010:0.03 2024:0.005"),
  vps: r("2004:0.2 2010:0.05 2024:0.005"),
  paas: r("2009:0.15 2024:0.08"),
  cloud: r("2006:0.17 2010:0.15 2014:0.12 2018:0.09 2024:0.08"),
  serverless: r("2014:0.12 2018:0.09 2024:0.08"),
};
/** median page weight, MB */
export const PAGE_MB: Series = r("1995:0.03 2000:0.1 2005:0.3 2010:0.7 2015:2.1 2020:2 2024:2.3");
/** pages (or app screens, API calls in pages' worth) an active user loads a month, by kind of product */
export const PAGES: Record<string, number> = {
  website: 30,
  saas: 60,
  shop: 40,
  community: 90,
  mobile: 40,
  api: 150,
  game: 80,
  ai: 60,
  desktop: 2,
};
/** GB a month an office line can serve: 64 kbit/s leased line, then ADSL uplink, then fibre */
export const LINE_GB: Series = r("1995:20 1999:20 2000:40 2005:100 2010:300 2015:1000 2024:3000");
/** monthly licence cost, € */
export const LICENCE: Record<string, Series> = {
  oracle: r("1995:500 2003:250 2024:300"),
  asp: r("1997:30 2024:30"),
  dotnet: r("2002:30 2024:30"),
};
/** AI products from 2023: inference per active user a month, € (falling with model prices) */
export const AI_USER: Series = r("2023:2 2024:1 2026:0.5");
/** per-request charges on serverless, € per active user a month */
export const SERVERLESS_USER = 0.002;
/** API gateway + compute per million requests, € (AWS API Gateway REST $3.50/M, 2015 on; Lambda $0.20/M + duration) */
export const API_REQ_COST: Series = r("2005:3.5 2015:3.5 2024:3.5");
/** calls an active user makes a month (API: integrations; AI: chats and tool calls) */
export const API_CALLS: Record<string, number> = { api: 5000, ai: 60 };
/** active users a small server handles in 1995 */
export const CAP0 = 5000;
/** download and update traffic a month, MB per active user, for apps distributed directly (not via app stores) */
export const DIST_MB: Record<"desktop" | "game", Series> = {
  desktop: r("1990:1 1995:2 2000:8 2005:25 2010:50 2015:100 2020:200 2024:250"),
  game: r("1990:1 1995:2 2000:10 2005:100 2010:300 2015:600 2020:1000 2024:1200"),
};
/** share of copies sold in boxed retail (the rest: direct download or digital storefronts) */
export const BOX_SHARE: Record<"desktop" | "game", Series> = {
  desktop: r("1990:1 1995:1 1997:0.95 1999:0.85 2001:0.6 2003:0.35 2005:0.2 2008:0.08 2010:0.03 2013:0"),
  game: r("1990:1 2002:1 2004:0.9 2006:0.78 2008:0.65 2010:0.55 2013:0.4 2016:0.25 2019:0.12 2022:0.04 2024:0"),
};
/** physical media, box, manual and shipping per boxed copy, €.
 * 1993: CD replication $1.40 + jewel box $0.30 + shipping $0.75 = $2.45 (Library Systems Newsletter, Feb 1993),
 * plus the printed box and manual (estimated $1–2); falling with volume and print costs to about €2 by 2010. */
export const MEDIA_COST: Series = r("1990:3.5 1995:3.2 2000:2.7 2005:2.3 2010:2 2024:1.8");
/** retail + distributor share of the shelf price for boxed software (retail margins cited at 30–50%, 1990s–2000s) */
export const RETAIL_CUT = 0.35;
/** digital storefront share: Steam 70/30 from 2003; console stores and app stores around 30% */
export const PLATFORM_CUT = 0.3;
/** small-developer share: Apple Small Business Program (Jan 2021) and Google Play first $1M (Jul 2021) */
export const SMALL_DEV_CUT = 0.15;
export const SMALL_DEV_LIMIT = 1_000_000;
export const STORE_FROM = 2008;
export const SMALL_DEV_FROM = 2021;
export const GAME_DIGITAL_FROM = 2003;
/** features that turn a desktop app or a game into an online service, and pages a cloud desktop app loads */
export const CLOUD_FEATURES = new Set(["cloud sync", "collaboration"]);
export const ONLINE_GAME_FEATURES = new Set(["multiplayer", "leaderboards", "cloud saves"]);
export const CLOUD_PAGES = 30;
