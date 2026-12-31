import { INDUSTRY, type IndustryId } from "./data/industries";
import { ensureCompliance, indMarket, indValue } from "./industry";
import { fitOf } from "./discovery";
import { platformReach } from "./platforms";
import { tr } from "../i18n/core";
import { rivalPressure } from "./rivals";
// Product lifecycle: dev → beta → live, and a live product never stops changing.
// Users ask for features, hidden defects surface as people use it, the market's expectations
// rise, support tickets pile up, servers strain under load, and tech debt compounds.
import type { Feature, GameState, Product, Task } from "./types";
import type { StackGroup } from "./data/tech";
import { CATS, MODELS, ELASTICITY, type CategoryId, type Model } from "./data/categories";
import { marketPay } from "./data/people";
import { STACKS } from "./data/tech";
import { rng, uid, year, yearFrac } from "./core";
import { clamp, kanoDelight, logistic, normCdf } from "./models";

export const COLORS = ["#ffb547", "#a98bff", "#5fd3e6", "#ff8f6b", "#5ad49a", "#f2c94c", "#ff6b9e", "#8fb3ff"];
const PTS: Record<string, number> = { Design: 4, Backend: 8, Frontend: 6, Mobile: 8, QA: 3, Ops: 2 };
const KANO_HALF = 540;
export const THETA = 0.12; // share of waiting customers who give up each day // days until a feature's delight halves
const stageName = (p: Product) => (p.stage === "dev" ? tr("In development") : p.stage === "beta" ? tr("Beta") : tr("Live"));
export const stageLabel = (p: Product) => (p.frozen != null ? tr("{{stage}} · frozen", { stage: stageName(p) }) : stageName(p));
/** Roles that keep working on a frozen product (it stays live; only development stops). */
export const FROZEN_KEEP = ["ops", "support", "sales", "marketing"];
export const verStr = (p: Product) =>
  p.stage === "dev" ? "in dev" : `${p.ver[0]}.${p.ver[1]}${p.ver[2] ? "." + p.ver[2] : ""}${p.stage === "beta" ? " beta" : ""}`;
export const stackOpt = (g: StackGroup, v: string | null) => (v ? STACKS[g].find((o) => o.v === v) : undefined);

/** [M29] hype cycle: H(t) = A·N(t; t_peak, sd) + B·σ(k(t − t₀)); factor h = 0.5 + H/100. */
export const hypeAt = ([A, tp, sd, B, k, t0]: number[], t: number) =>
  A * Math.exp(-Math.pow(t - tp, 2) / (2 * sd * sd)) + B * logistic(t, k, t0);
export const hypeFactor = (s: GameState, cat: CategoryId) => 0.5 + hypeAt(CATS[cat].hype, yearFrac(s)) / 100;

export function makeTasks(s: GameState, p: Product, f: Feature): Task[] {
  const r = rng(s);
  const kinds = ["Design"];
  if (p.tech.backend) kinds.push("Backend");
  if (p.tech.frontend) kinds.push("Frontend");
  if (p.tech.client) kinds.push("Mobile");
  kinds.push("QA");
  if (p.tech.host && (f.origin === "mvp" || r.chance(0.4))) kinds.push("Ops");
  const size = f.origin === "mvp" ? 1.2 : f.origin === "request" ? 0.9 : 1;
  return kinds.map((k) => {
    const total = Math.max(1.5, Math.round(r.gauss(PTS[k] * size, PTS[k] * 0.2) * 2) / 2);
    const g: StackGroup | null =
      k === "Backend" ? "backend" : k === "Frontend" ? "frontend" : k === "Mobile" ? "client" : k === "Ops" ? "host" : null;
    return { id: uid(s, "t"), kind: k as Task["kind"], tech: g ? p.tech[g] : null, total, done: 0, who: [] };
  });
}

export function stackQuality(stack: Product["stack"]): number {
  const ch = (Object.keys(stack) as StackGroup[]).map((g) => stackOpt(g, stack[g])).filter((o) => o && o.v !== "none");
  return Math.round(ch.reduce((a, o) => a + (o!.pf + o!.rl) * 5, 0) / Math.max(1, ch.length));
}

export function createProduct(
  s: GameState,
  o: { name: string; cat: CategoryId; model: Model; stack: Product["stack"]; features: string[]; industry?: IndustryId },
): Product {
  const skill = (g: StackGroup) => {
    const x = stackOpt(g, o.stack[g]);
    return x && x.v !== "none" ? x.skill : null;
  };
  const tech = { backend: skill("backend"), frontend: skill("frontend"), client: skill("client"), db: skill("db"), host: skill("host") };
  const cost = (Object.keys(o.stack) as StackGroup[]).reduce((a, g) => a + (stackOpt(g, o.stack[g])?.cost || 0), 0);
  const m = MODELS[o.model];
  const cat = CATS[o.cat];
  const p: Product = {
    id: uid(s, "p"),
    name: o.name,
    cat: o.cat,
    model: o.model,
    price:
      m.price * (cat.b2b && o.model !== "ads" ? 1.5 : 1) * (cat.b2b && o.industry && o.model !== "ads" ? INDUSTRY[o.industry].value : 1),
    conv: m.conv,
    color: COLORS[s.products.length % COLORS.length],
    stack: o.stack,
    tech,
    stage: "dev",
    created: s.day,
    ver: [0, 1, 0],
    features: [
      ...o.features.map((n, i): Feature => ({ id: uid(s, "ft"), name: n, status: i ? "todo" : "wip", origin: "mvp", votes: 0 })),
      ...cat.features
        .filter((n) => !o.features.includes(n))
        .map((n): Feature => ({ id: uid(s, "ft"), name: n, status: "todo", origin: "category", votes: 0 })),
    ],
    tasks: null,
    priorities: { features: 0.7, bugs: 0.5, debt: 0.2 },
    autoPick: true,
    users: 0,
    paying: 0,
    mrr: 0,
    revenue: 0,
    bugs: 0,
    latent: 0,
    debt: 0,
    stackQuality: stackQuality(o.stack),
    rating: 0,
    votes: 0,
    rsum: 0,
    ratingNow: 0,
    uptime: 1,
    outageDays: 0,
    gtm: { marketing: 0, sales: 0, support: 0, ops: 0, sre: 0, sec: 0 },
    fx: { p: 1, conv: 1, churn: 1, deals: 0, backlog: 0 },
    hostBase: Math.max(150, cost * 120),
    bugsFixed: 0,
    lastNews: -99,
    deals: 0,
    sponsorships: [],
    bonusMrr: 0,
    hist: [],
  };
  if (cat.b2b && o.industry) {
    p.industry = o.industry;
    ensureCompliance(s, p);
  }
  p.tasks = makeTasks(s, p, p.features[0]);
  s.products.push(p);
  return p;
}
export const featurePct = (p: Product) => {
  if (!p.tasks) return 0;
  const T = p.tasks.reduce((a, t) => a + t.total, 0),
    D = p.tasks.reduce((a, t) => a + t.done, 0);
  return T ? (100 * D) / T : 0;
};

/** Pick the next feature: the player's choice, else the most-wanted request, else the next planned one. */
export function nextFeature(p: Product): Feature | undefined {
  const todo = p.features.filter((f) => f.status === "todo");
  const mvp = todo.find((f) => f.origin === "mvp") ?? todo.find((f) => f.origin === "compliance");
  if (mvp) return mvp;
  if (!p.autoPick) return undefined;
  // [#34] tested hits first, tested duds never (you can still pick one)
  return todo
    .filter((f) => f.seen !== 0)
    .sort(
      (a, b) =>
        (b.seen === 2 ? 1 : 0) - (a.seen === 2 ? 1 : 0) || b.votes - a.votes || +(b.origin === "request") - +(a.origin === "request"),
    )[0];
}

export const launchEligible = (p: Product) => p.stage === "beta" && p.frozen == null && p.closing == null;
export const SOLID_REVIEW = 6.5;

/** Projected press score without review noise, unless an actual review supplies a draw. */
export function pressScore(s: GameState, p: Product, noise = 0) {
  const value = deliveredValue(s, p) / Math.max(1, expectedFeatures(s, p));
  return clamp(Math.round((2 * ratingNow(s, p).r + 2.5 * Math.min(1.3, value) + noise) * 10) / 10, 1, 10);
}

/** Features the market expects by now: grows with the category's age and the product's age. */
export function expectedFeatures(s: GameState, p: Product): number {
  const catAge = Math.max(0, yearFrac(s) - CATS[p.cat].from);
  const age = (s.day - (p.betaDay ?? s.day)) / 365;
  return 3 + 0.35 * catAge + 1.2 * age;
}
/** Delivered value: each shipped feature is worth 1, plus fading delight (Kano). */
export function deliveredValue(s: GameState, p: Product): number {
  return p.features
    .filter((f) => f.status === "done")
    .reduce((a, f) => a + fitOf(p, f) * (1 + 0.8 * kanoDelight(s.day - (f.shipped ?? s.day), KANO_HALF)), 0);
}
/** Instant rating r̂ from value vs expectations, code quality, bug density, support wait and outages. */
export function ratingNow(s: GameState, p: Product) {
  const gap = deliveredValue(s, p) - expectedFeatures(s, p);
  const quality = p.stackQuality - 0.25 * p.debt;
  const density = p.bugs / (1 + p.users / 2000);
  const waitPen = 1 - Math.exp(-p.fx.backlog / Math.max(1, ticketRate(p)) / 5);
  const x = 0.35 * gap + 0.04 * (quality - 55) - 0.12 * density - 1.2 * waitPen - (p.outageDays > 0 ? 1.5 : 0);
  return { r: 1 + 4 * logistic(x, 1, -0.4), gap, quality, density, waitPen };
}
/** The rating's drivers, each as stars gained or lost: today's review score minus the score without that term. */
export function ratingParts(s: GameState, p: Product) {
  const n = ratingNow(s, p),
    stars = (x: number) => 1 + 4 * logistic(x, 1, -0.4);
  const terms: [key: "features" | "quality" | "bugs" | "support" | "outages", v: number][] = [
    ["features", 0.35 * n.gap],
    ["quality", 0.04 * (n.quality - 55)],
    ["bugs", -0.12 * n.density],
    ["support", -1.2 * n.waitPen],
    ["outages", p.outageDays > 0 ? -1.5 : 0],
  ];
  const x = terms.reduce((a, [, v]) => a + v, 0);
  return { now: n.r, n, parts: terms.map(([k, v]) => ({ k, stars: stars(x) - stars(x - v) })) };
}
/** support tickets per day: from users, more when buggy */
export const ticketRate = (p: Product) => (p.users / 400) * (1 + p.bugs / 25);

/** A product's share-based demand ceiling: category market × industry share × hype × our share × platform reach. */
export function productMarket(s: GameState, p: Product) {
  const cat = CATS[p.cat],
    h = hypeFactor(s, p.cat),
    rp = rivalPressure(s, p), // [M102] rivals share the market and pull users away
    pr = platformReach(p, yearFrac(s)); // [#28] only the people on the devices it runs on
  // [#33] one industry: its share of the buyers, none while a rule there isn't met
  const M = cat.M * indMarket(s, p) * h * rp.mShare * pr.reach * (p.stage === "beta" ? 0.25 : 1);
  return { M, cat, h, rp, pr };
}

/** Seats in a typical business deal. */
export const DEAL_SEATS = 25;
/** [#360] A salesperson sells about 4.6 times their full pay a year in new contracts (Bridge Group 2026); full pay is
 * twice the fixed pay (the usual 50/50 split). */
export const QUOTA_PAY = 4.6;
export const salesQuota = (s: GameState) => QUOTA_PAY * 2 * 12 * marketPay(1, year(s));
/** [#360] Seats businesses could take in this product's market, and the ones your own products there already have. */
export function seatMarket(s: GameState, p: Product) {
  const size = CATS[p.cat].M * indMarket(s, p) * hypeFactor(s, p.cat) * platformReach(p, yearFrac(s)).reach * DEAL_SEATS,
    sold = s.products.reduce((a, x) => a + (x.cat === p.cat && (x.industry ?? "") === (p.industry ?? "") ? x.users : 0), 0);
  return { size, sold, left: size > 0 ? clamp(1 - sold / size, 0, 1) : 0 };
}
/** [#360] How often sales close a business deal, against two small ones a month each: bigger contracts are fewer, up to a
 * salesperson's quota, and a market already sold to has fewer buyers left (Vidale & Wolfe 1957). */
export function dealPace(s: GameState, p: Product): number {
  if (!CATS[p.cat].b2b) return 1;
  const contract = DEAL_SEATS * p.price * 0.8 * 12;
  return Math.min(1, salesQuota(s) / (24 * Math.max(1, contract))) * seatMarket(s, p).left;
}

/** The price the market expects for this model and category. */
export const refPrice = (p: Product) => MODELS[p.model].price * (CATS[p.cat].b2b && p.model !== "ads" ? 1.5 : 1) * indValue(p);
export const priceEffect = (p: Product) =>
  p.model === "ads"
    ? 1
    : clamp(Math.pow(refPrice(p) / Math.max(0.1, p.price), CATS[p.cat].b2b ? ELASTICITY.b2b : ELASTICITY.consumer), 0, 3) * canPay(p);
/** [#77] Reservation prices: each buyer's most they'd pay is log-normal, median WTP_MED × the reference price, spread
 * WTP_SD (Jedidi & Zhang 2002). The share who can pay at your price, relative to the reference price, at most 1: a
 * premium costs a few buyers, a price far above any budget loses them all, so revenue (price × buyers) stays bounded. */
export const WTP_MED = 3,
  WTP_SD = 0.8;
const wtpShare = (ratio: number) => 1 - normCdf(Math.log(Math.max(1e-9, ratio) / WTP_MED) / WTP_SD);
export const canPay = (p: Product) => (p.model === "ads" ? 1 : Math.min(1, wtpShare(p.price / refPrice(p)) / wtpShare(1)));
/** [#77] The highest price the engine accepts: far past where anyone buys. */
export const maxPrice = (p: Product) => refPrice(p) * 1000;
/** Ad load: charging more per user means more ads, and more churn, each extra ad hurting more than the last:
 * churn × e^(0.8·(rate/normal − 1)), capped at ×8 (Huang, Reiley & Riabov 2018: randomized ad load at Pandora,
 * listening falls with every added ad). Revenue over a user's stay ∝ rate ÷ churn peaks at rate = normal ÷ 0.8. */
export const AD_K = 0.8;
export const adChurn = (p: Product) => (p.model === "ads" ? clamp(Math.exp(AD_K * (p.price / refPrice(p) - 1)), 0.6, 8) : 1);
/** The ad rate that earns the most from each user over their stay. */
export const bestAdRate = (p: Product) => Math.round((refPrice(p) / AD_K) * 100) / 100;
export const NAME_A = [
  "Nimbus",
  "Kite",
  "Ember",
  "Lumen",
  "Atlas",
  "Pulse",
  "Orbit",
  "Forge",
  "Drift",
  "Beacon",
  "Quill",
  "Vault",
  "Harbor",
  "Sprout",
  "Tandem",
  "Relay",
];
export const NAME_B = ["", "ly", "io", "Hub", "Kit", "Flow", "Desk", "Base", "Works"];
