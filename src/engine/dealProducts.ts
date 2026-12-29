// [#277] Target company products: explicit, inspectable records with seller-claimed and verified figures, matching
// the real product model so a merged acquisition gets the same products (names, stack, users, MRR, rating, features and
// history) instead of generic replacements. Variations are deterministic (FNV hashes) so a deal is the same on reload.
import type { GameState, Product } from "./types";
import type { CategoryId, Model } from "./data/categories";
import { CATS, MODELS } from "./data/categories";
import { STACKS, type StackGroup } from "./data/tech";
import { INDUSTRY, type IndustryId } from "./data/industries";
import { clamp } from "./models";
import { year, fmtN } from "./core";
import { uid } from "./core";
import { createProduct, refPrice, stackQuality } from "./products";

export type TargetMetrics = {
  users: number;
  paying: number;
  mrr: number;
  revenue: number;
  growth: number;
  rating: number;
  churn: number;
  bugs: number;
  debt: number;
  uptime: number;
  security: number;
  stackQuality: number;
  price: number;
  featuresDone: number;
  backlog: number;
};
export type TargetWeek = {
  agoWeeks: number;
  users: number;
  paying: number;
  mrr: number;
  rating: number;
  bugs: number;
  debt: number;
  churn: number;
};
export type TargetHistoryKind = "launch" | "release" | "pricing" | "team" | "outage" | "security";
export type TargetHistoryEvent = {
  agoDays: number;
  kind: TargetHistoryKind;
  version?: string;
  feature?: string;
  detail?: number;
};
export type TargetFeature = { name: string; status: "done" | "todo"; votes: number };
export type TargetProduct = {
  id: string;
  name: string;
  cat: CategoryId;
  model: Model;
  stage: "live" | "beta";
  color?: string;
  industry?: IndustryId;
  stack: Product["stack"];
  features: TargetFeature[];
  actual: TargetMetrics;
  claimed: TargetMetrics;
  weeks: TargetWeek[];
  claimedWeeks: TargetWeek[];
  history: TargetHistoryEvent[];
  headcount: number;
};

const fnv = (str: string) => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
const unit = (seed: string) => fnv(seed) / 4294967296;
const range = (seed: string, a: number, b: number) => a + (b - a) * unit(seed);
const round2 = (x: number) => Math.round(x * 100) / 100;
const round3 = (x: number) => Math.round(x * 1000) / 1000;
const round4 = (x: number) => Math.round(x * 10000) / 10000;
const clampInt = (x: number, a: number, b: number) => Math.max(a, Math.min(b, Math.round(x)));
const CAT_OF: [RegExp, CategoryId][] = [
  [/game/, "game"],
  [/app\b|parking|fitness|dating|photo/, "mobile"],
  [/site|recipe|newsletter|job board|listing/, "website"],
  [/point-of-sale|shop|ticketing/, "shop"],
  [/API|translation/, "api"],
];
export function targetCatOf(what: string, i: number, yr: number): CategoryId {
  const avail = (Object.keys(CATS) as CategoryId[]).filter((c) => CATS[c].from <= yr);
  const pick = (c: CategoryId) => (avail.includes(c) ? c : (avail[avail.length - 1] ?? "saas"));
  if (/large software firm/.test(what)) return pick((["saas", "desktop", "api", "mobile", "website"] as CategoryId[])[i % 5]);
  return pick(CAT_OF.find(([re]) => re.test(what))?.[1] ?? "saas");
}
export function targetModelOf(c: CategoryId): Model {
  return CATS[c].b2b ? "sub" : c === "website" || c === "community" ? "ads" : c === "game" || c === "desktop" ? "once" : "freemium";
}
function pickStack(s: GameState, cat: CategoryId, key: string): Product["stack"] {
  const yr = year(s),
    need = CATS[cat].need;
  const out: Record<StackGroup, string> = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
  for (const g of ["backend", "frontend", "client", "db", "host"] as StackGroup[]) {
    const all = STACKS[g].filter((o) => o.yr <= yr);
    let opts = all;
    if (g === need?.group && need) {
      const req = all.filter((o) => need.any.includes(o.v));
      if (req.length) opts = req;
    } else if (g === "client" && !need) opts = all.filter((o) => o.v === "none");
    else if (opts.length > 1) opts = all.filter((o) => o.v !== "none");
    if (!opts.length) opts = all.length ? all : STACKS[g];
    out[g] = opts[Math.floor(unit(`${key}:stack:${g}`) * opts.length) % opts.length].v;
  }
  return out;
}
function makeWeeks(m: TargetMetrics, seed: string): TargetWeek[] {
  const out: TargetWeek[] = [];
  for (let ago = 11; ago >= 0; ago--) {
    const k = ago === 0 ? 0 : ago;
    const g = 1 + m.growth / 52;
    const fac = k === 0 ? 1 : Math.pow(g, -k) * (0.96 + 0.08 * unit(`${seed}:week:${ago}`));
    const users = ago === 0 ? m.users : Math.max(1, Math.round(m.users * fac)),
      paying = ago === 0 ? m.paying : Math.max(0, Math.round(m.paying * fac)),
      mrr = ago === 0 ? m.mrr : Math.max(0, Math.round(m.mrr * fac)),
      rating = ago === 0 ? m.rating : round2(clamp(m.rating - 0.03 * k + (unit(`${seed}:wr:${ago}`) - 0.5) * 0.08, 1, 5)),
      bugs = ago === 0 ? m.bugs : Math.max(0, round2(m.bugs * (0.85 + 0.2 * unit(`${seed}:wb:${ago}`)))),
      debt = ago === 0 ? m.debt : Math.max(0, round2(m.debt * (0.8 + (0.15 * k) / 11))),
      churn = ago === 0 ? m.churn : round3(Math.max(0, m.churn * (0.9 + 0.2 * unit(`${seed}:wc:${ago}`))));
    out.push({ agoWeeks: ago, users, paying, mrr, rating, bugs, debt, churn });
  }
  return out;
}
function metricsFor(actual: TargetMetrics, seed: string): { claimed: TargetMetrics } {
  const up = (k: string, lo: number, hi: number) => 1 + range(seed + ":claim:" + k, lo, hi);
  const down = (k: string, lo: number, hi: number) => 1 - range(seed + ":claim:" + k, lo, hi);
  const claimed: TargetMetrics = {
    ...actual,
    users: Math.max(1, Math.round(actual.users * up("users", 0.08, 0.38))),
    paying: Math.max(0, Math.round(actual.paying * up("paying", 0.08, 0.35))),
    mrr: Math.max(0, Math.round(actual.mrr * up("mrr", 0.1, 0.45))),
    revenue: Math.max(0, Math.round(actual.revenue * up("rev", 0.1, 0.4))),
    growth: round3(clamp(actual.growth + range(seed + ":claim:g", 0.08, 0.35), -0.5, 1.5)),
    rating: round2(clamp(actual.rating + range(seed + ":claim:r", 0.2, 0.7), 1, 5)),
    churn: round3(Math.max(0.001, actual.churn * down("churn", 0.2, 0.45))),
    bugs: Math.max(0, Math.round(actual.bugs * down("bugs", 0.25, 0.55))),
    debt: Math.max(0, round2(actual.debt * down("debt", 0.2, 0.45))),
    uptime: round4(clamp(actual.uptime + range(seed + ":claim:up", 0.001, 0.008), 0.9, 0.9999)),
    security: clampInt(actual.security * up("sec", 0.1, 0.3), 0, 100),
    stackQuality: clampInt(actual.stackQuality * up("stack", 0.08, 0.25), 0, 100),
    price: actual.price,
    featuresDone: actual.featuresDone + Math.round(range(seed + ":claim:fd", 0, 2)),
    backlog: Math.max(0, actual.backlog - Math.round(range(seed + ":claim:bl", 0, 2))),
  };
  return { claimed };
}
export interface TargetCompanyInput {
  id: string;
  name: string;
  what: string;
  rev: number;
  heads: number;
  products: number;
  g: number;
}
/** Explicit target product list for a deal (deterministic from the deal's id and figures). */
export function makeTargetProducts(s: GameState, d: TargetCompanyInput): TargetProduct[] {
  const n = Math.max(1, d.products),
    yr = year(s);
  const weights = Array.from({ length: n }, (_, i) => (1 / Math.pow(1 + i, 0.7)) * (0.8 + 0.4 * unit(`${d.id}:w:${i}`)));
  const wsum = weights.reduce((a, b) => a + b, 0),
    productAnnual = Math.max(0, d.rev * 0.85),
    made: TargetProduct[] = [];
  for (let i = 0; i < n; i++) {
    const key = `${d.id}:p${i}`,
      cat = targetCatOf(d.what, i, yr),
      model = targetModelOf(cat),
      basePrice = MODELS[model].price * (CATS[cat].b2b && model !== "ads" ? 1.5 : 1);
    const industry: IndustryId | undefined =
      CATS[cat].b2b && unit(`${key}:ind`) > 0.45
        ? (Object.keys(INDUSTRY) as IndustryId[])[Math.floor(unit(`${key}:ind2`) * Object.keys(INDUSTRY).length)]
        : undefined;
    const price = round2(basePrice * (industry ? INDUSTRY[industry].value : 1) * range(`${key}:pr`, 0.78, 1.28));
    const annual = Math.max(0, Math.round(productAnnual * (weights[i] / wsum)));
    const mrr = model === "once" ? 0 : Math.round(annual / 12);
    const conv = model === "ads" ? 1 : model === "once" ? 0.08 : model === "freemium" ? 0.03 : 0.05;
    const paying =
      model === "once"
        ? Math.max(10, Math.round((2 * annual) / Math.max(1, price)))
        : Math.max(5, Math.round((mrr > 0 ? mrr : annual / 12) / Math.max(0.1, price)));
    const users = Math.max(20, Math.round(paying / Math.max(0.01, conv)));
    const stack = pickStack(s, cat, key);
    const sqBase = stackQuality(stack);
    const Q = unit(`${key}:q`);
    const bugs = clampInt(1 + Q * 19 + (unit(`${key}:bugs`) - 0.5) * 10, 0, 35);
    const debt = clampInt(4 + Q * 24 + (unit(`${key}:debt`) - 0.5) * 10, 0, 70);
    const actual: TargetMetrics = {
      users,
      paying,
      mrr,
      revenue: annual,
      growth: round3(clamp(d.g + (unit(`${key}:g`) - 0.5) * 0.3, -0.45, 1.2)),
      rating: round2(clamp(4.55 - bugs * 0.035 - debt * 0.012 + (unit(`${key}:rat`) - 0.5) * 0.5, 2.1, 4.95)),
      churn: round3(
        clamp(
          CATS[cat].churn * (model === "ads" ? 1.15 : 1) * (0.65 + (unit(`${key}:ch`) - 0.5) * 0.9 + bugs * 0.018 + debt * 0.006),
          0.002,
          0.35,
        ),
      ),
      bugs,
      debt,
      uptime: round4(clamp(0.9995 - bugs / 8000 - debt / 30000 + (unit(`${key}:up`) - 0.5) * 0.006, 0.93, 0.9998)),
      security: clampInt(78 - bugs * 1.2 - debt * 0.55 + (unit(`${key}:sec`) - 0.5) * 22, 15, 98),
      stackQuality: clampInt(sqBase + (unit(`${key}:sq`) - 0.5) * 16, 25, 98),
      price,
      featuresDone: clampInt(4 + unit(`${key}:fd`) * 10, 3, 14),
      backlog: clampInt(2 + unit(`${key}:bl`) * 15, 1, 20),
    };
    const { claimed } = metricsFor(actual, key);
    const totalFeat = CATS[cat].features.length + CATS[cat].requests.length,
      doneN = clampInt(actual.featuresDone, 1, CATS[cat].features.length),
      todoN = Math.min(totalFeat - doneN, Math.max(1, actual.backlog));
    const fnames = [...CATS[cat].features, ...CATS[cat].requests].slice(0, doneN + todoN);
    const features: TargetFeature[] = fnames.map((name, k) => ({
      name,
      status: k < doneN ? "done" : "todo",
      votes: clampInt((k < doneN ? 10 : 25) + unit(`${key}:fv:${name}`) * 90, 0, 150),
    }));
    const nDone = features.filter((f) => f.status === "done").length;
    actual.featuresDone = nDone;
    claimed.featuresDone = Math.min(features.length, nDone + Math.round(range(key + ":cf", 0, 2)));
    actual.backlog = features.length - nDone;
    claimed.backlog = Math.max(0, actual.backlog - Math.round(range(key + ":cb", 0, 2)));
    const weeks = makeWeeks(actual, key),
      claimedWeeks = makeWeeks(claimed, key + ":claim");
    const history: TargetHistoryEvent[] = [];
    const launchDays = 365 * 2 + Math.round(range(`${key}:launch`, 0, 365 * 3));
    history.push({ agoDays: launchDays, kind: "launch", version: "1.0" });
    const doneNames = features.filter((f) => f.status === "done").map((f) => f.name);
    const rels = 2 + Math.floor(unit(`${key}:rels`) * 3);
    for (let r = 0; r < rels; r++) {
      const ago = Math.round(range(`${key}:rel:${r}:d`, 25, Math.max(45, launchDays - 30)));
      history.push({
        agoDays: ago,
        kind: "release",
        version: `${1 + Math.floor((launchDays - ago) / 365)}.${(r + 1) % 10}.0`,
        feature: doneNames.length ? doneNames[Math.floor(unit(`${key}:rel:${r}:f`) * doneNames.length)] : undefined,
      });
    }
    if (unit(`${key}:price`) > 0.5)
      history.push({
        agoDays: Math.round(range(`${key}:priced`, 60, 700)),
        kind: "pricing",
        detail: round2(price * range(`${key}:oldp`, 0.7, 0.95)),
      });
    if (d.heads > 1)
      history.push({
        agoDays: Math.round(range(`${key}:teamd`, 60, 800)),
        kind: "team",
        detail: Math.max(1, Math.round(d.heads * range(`${key}:oldteam`, 0.5, 0.85))),
      });
    if (actual.uptime < 0.994)
      history.push({
        agoDays: Math.round(range(`${key}:outage`, 20, 500)),
        kind: "outage",
        detail: Math.round(range(`${key}:hours`, 2, 18)),
      });
    if (actual.security < 55)
      history.push({ agoDays: Math.round(range(`${key}:sec`, 30, 600)), kind: "security", detail: actual.security });
    history.sort((a, b) => b.agoDays - a.agoDays);
    made.push({
      id: `${d.id}-p${i}`,
      name: n === 1 ? d.name : `${d.name} ${["Core", "Pro", "Go", "Cloud", "Studio", "Plus"][i % 6]}`,
      cat,
      model,
      stage: "live",
      color: ["#ffb547", "#a98bff", "#5fd3e6", "#ff8f6b", "#5ad49a", "#f2c94c", "#ff6b9e", "#8fb3ff"][i % 8],
      industry,
      stack,
      features,
      actual,
      claimed,
      weeks,
      claimedWeeks,
      history,
      headcount: Math.max(1, Math.round((d.heads * weights[i]) / wsum)),
    });
  }
  return made;
}
/** Old deals/subs without item records get the deterministic list matching their counts and figures. */
export function dealItems(s: GameState, d: TargetCompanyInput & { items?: TargetProduct[] }): TargetProduct[] {
  return d.items?.length ? d.items : makeTargetProducts(s, d);
}
export function targetRisks(s: GameState, t: TargetProduct): string[] {
  const a = t.actual,
    baseChurn = CATS[t.cat].churn;
  const out: string[] = [];
  if (a.churn > baseChurn * 1.45) out.push("highChurn");
  if (a.bugs >= 10) out.push("buggy");
  if (a.debt >= 28) out.push("techDebt");
  if (a.uptime < 0.995) out.push("unstable");
  if (a.security < 55) out.push("weakSecurity");
  if (t.headcount <= 2 && s.company && s.people.length > 10) out.push("smallTeam");
  if (a.rating < 3.3) out.push("lowRating");
  if (a.growth < 0) out.push("shrinking");
  return out;
}
/** Build the real product from a target record when merging: names, attributes, features and weekly history stay. */
export function productFromTarget(s: GameState, t: TargetProduct): Product {
  const p = createProduct(s, {
    name: t.name,
    cat: t.cat,
    model: t.model,
    stack: { ...t.stack },
    features: t.features
      .filter((f) => f.status === "done")
      .slice(0, 3)
      .map((f) => f.name),
    industry: t.industry,
  });
  p.color = t.color ?? p.color;
  p.stage = t.stage;
  p.price = t.actual.price;
  p.conv = t.model === "ads" ? 1 : clamp(t.actual.paying / Math.max(1, t.actual.users), 0.005, 0.5);
  p.users = t.actual.users;
  p.paying = t.actual.paying;
  p.mrr = t.actual.mrr;
  p.revenue = t.actual.revenue;
  p.stack = { ...t.stack };
  p.stackQuality = t.actual.stackQuality;
  p.bugs = t.actual.bugs;
  p.latent = Math.round(t.actual.bugs * 1.4);
  p.debt = t.actual.debt;
  p.rating = t.actual.rating;
  p.ratingNow = t.actual.rating;
  p.votes = 200;
  p.rsum = t.actual.rating * 200;
  p.uptime = t.actual.uptime;
  p.outageDays = 0;
  p.features = t.features.map((f) => ({
    id: uid(s, "ft"),
    name: f.name,
    status: f.status === "done" ? "done" : "todo",
    origin: "mvp",
    votes: f.votes,
    shipped: f.status === "done" ? s.day - 90 : undefined,
  }));
  p.tasks = null;
  p.ver = [
    Math.max(1, Math.round(1 + t.history.filter((h) => h.kind === "release").length / 3)),
    t.history.filter((h) => h.kind === "release").length % 10,
    0,
  ];
  p.created = s.day - 365 * 3;
  p.launchDay = s.day - (t.history.find((h) => h.kind === "launch")?.agoDays ?? 365 * 2);
  if (t.stage === "beta") p.betaDay = s.day - 60;
  p.acquired = s.day;
  p.hist = t.weeks.map((w) => ({
    d: s.day - w.agoWeeks * 7,
    users: w.users,
    paying: w.paying,
    mrr: w.mrr,
    rating: w.rating,
    bugs: w.bugs,
    debt: w.debt,
    churn: w.churn,
  }));
  p.changelog = t.history;
  p.fx.backlog = Math.max(0, Math.round(t.actual.backlog * 2));
  // make sure the inherited price is the one shown on the deal card
  const rp = refPrice(p);
  if (!Number.isFinite(rp) || rp <= 0) p.price = Math.max(1, t.actual.price);
  return p;
}
/** Human-readable summary used by tests/docs/UI: e.g. 1.2k users, €3.4k/mo MRR. */
export const targetMetricsLine = (m: TargetMetrics) => `${fmtN(m.users)} users · €${Math.round(m.mrr)}/mo · ${m.rating.toFixed(2)}★`;
