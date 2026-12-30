import { legacyBugs, legacyDay } from "./oldVersion";
import { feedMsg } from "../i18n/messages";
import { INDUSTRY, type IndustryId } from "./data/industries";
import { ensureCompliance, indMarket, indValue } from "./industry";
import { fitOf } from "./discovery";
import { platformReach } from "./platforms";
import { kept, tr } from "../i18n/core";
import { industryEra } from "./eras";
import { fmt$ } from "./core";
import { bugMul } from "./research";
import { availability, reliabilityDay, slaMonth, slaSell } from "./reliability";
import { rivalPressure, seedRivals } from "./rivals";
import { TICKETS_PER_DAY } from "./work";
// Product lifecycle: dev → beta → live, and a live product never stops changing.
// Users ask for features, hidden defects surface as people use it, the market's expectations
// rise, support tickets pile up, servers strain under load, and tech debt compounds.
import type { Feature, GameState, Product, Task } from "./types";
import type { StackGroup } from "./data/tech";
import { CATS, MODELS, MODEL_HOW, ELASTICITY, type CategoryId, type Model } from "./data/categories";
import { marketPay } from "./data/people";
import { STACKS } from "./data/tech";
import { dateOf, feed, repAdd, rng, uid, year, yearFrac } from "./core";
import { adbudg, bassStep, bayesAvg, clamp, goelOkumotoFound, kanoDelight, logistic, normCdf } from "./models";
import { earn, spend } from "./ledger";
import { channelFee, mediaCost, productAnnualRevenue } from "./hosting";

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

export const mvpDone = (p: Product) => p.features.filter((f) => f.origin === "mvp").every((f) => f.status === "done");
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
export function startFeature(s: GameState, p: Product, f: Feature) {
  for (const x of p.features) if (x.status === "wip") x.status = "todo";
  f.status = "wip";
  p.tasks = makeTasks(s, p, f);
}

function shipFeature(s: GameState, p: Product, pts: number) {
  for (const x of s.people)
    if (
      x.activities.some(
        (a) => a.target?.kind === "product" && a.target.id === p.id && a.task && !["Bugfix", "Refactor", "Run"].includes(a.task),
      )
    )
      x.rec["Features shipped"] = (x.rec["Features shipped"] || 0) + 1;
  const r = rng(s);
  const f = p.features.find((x) => x.status === "wip");
  if (!f) {
    p.tasks = null;
    return;
  }
  f.status = "done";
  f.shipped = s.day;
  const qaShare = (p.tasks || []).filter((t) => t.kind === "QA").reduce((a, t) => a + t.total, 0) / Math.max(1, pts);
  // [M23] new code carries latent defects; QA catches some before release
  p.latent += r.poisson(pts * 0.35 * (1 - Math.min(0.8, qaShare * 3)) * bugMul(s, p)); // [M103] researched tech: fewer; bleeding edge: more
  p.debt = Math.min(100, p.debt + Math.max(0, r.gauss(3.5, 1)));
  if (p.stage === "live") {
    p.ver = p.ver[1] >= 9 ? [p.ver[0] + 1, 0, 0] : [p.ver[0], p.ver[1] + 1, 0];
    f.ver = verStr(p);
    if (p.ver[2] === 0 && (p.ver[1] === 0 || p.ver[1] % 3 === 0)) pressReview(s, p);
  }
  const wasDev = p.stage === "dev";
  if (wasDev && mvpDone(p)) {
    p.stage = "beta";
    p.betaDay = s.day;
    p.ver = [0, 9, 0];
    p.users = Math.max(p.users, 150);
    p.rsum = 3.5 * 20;
    p.votes = 20;
    p.rating = 3.5;
    feed(
      s,
      "good",
      feedMsg("{{name}} is in public beta", { name: p.name }),
      feedMsg("The MVP is done. Early users are trying it for free. Launch 1.0 from the Products screen when you're ready to charge."),
    );
  } else
    feed(
      s,
      "good",
      feedMsg("{{name}} shipped {{feature}}", { name: p.name, feature: feedMsg(f.name) }),
      p.stage === "dev"
        ? feedMsg("One step closer to the beta.")
        : feedMsg("Now {{v0}}. Users notice new features; tech debt rose a little.", { v0: verStr(p) }),
    );
  const nx = nextFeature(p);
  if (nx) startFeature(s, p, nx);
  else p.tasks = null;
}

export const launchEligible = (p: Product) => p.stage === "beta" && p.frozen == null && p.closing == null;

export function launch(s: GameState, p: Product) {
  if (!launchEligible(p)) return;
  p.stage = "live";
  p.launchDay = s.day;
  p.ver = [1, 0, 0];
  p.users = Math.round(p.users * 1.3);
  repAdd(s, 2, `Launched ${p.name} 1.0`);
  feed(
    s,
    "good",
    feedMsg("{{name}} 1.0 is live", { name: p.name }),
    feedMsg("Paying users from today. {{note}}", { note: MODELS[p.model].note }),
  );
  pressReview(s, p);
}

/** Review outlets by era (fictional). */
const OUTLETS: [number, string][] = [
  [1990, kept("PC Semana magazine")],
  [1998, "Byte Ibérica"],
  [2004, kept("the Bitácora Tech blog")],
  [2008, "Startup Digest"],
  [2012, kept("the Frontpage newsletter")],
  [2018, kept("the Stack Weekly podcast")],
];
export const SOLID_REVIEW = 6.5;

/** Projected press score without review noise, unless an actual review supplies a draw. */
export function pressScore(s: GameState, p: Product, noise = 0) {
  const value = deliveredValue(s, p) / Math.max(1, expectedFeatures(s, p));
  return clamp(Math.round((2 * ratingNow(s, p).r + 2.5 * Math.min(1.3, value) + noise) * 10) / 10, 1, 10);
}

/** [M53] Reviews and sales (Chevalier & Mayzlin 2006): a review's score shifts new-user arrivals for about a month,
 * boost = (score − 5.5) × 0.12 on the Bass innovation rate, decaying over 30 days. Bad reviews also dent the rating. */
export function pressReview(s: GameState, p: Product) {
  const r = rng(s),
    yr = year(s);
  const outlets = OUTLETS.filter(([y]) => y <= yr).map((o) => o[1]);
  const outlet = r.pick(outlets.slice(-3));
  const score = pressScore(s, p, r.gauss(0, 0.9));
  const quote =
    score >= 8
      ? "A must-try. Polished, fast and genuinely useful."
      : score >= SOLID_REVIEW
        ? "Solid, with a few rough edges."
        : score >= 5
          ? "Promising, but not there yet."
          : "Buggy and thin. Wait for the next version.";
  p.press = { day: s.day, outlet, score, boost: (score - 5.5) * 0.12, quote };
  if (score < 5) {
    p.rsum += 2 * 10;
    p.votes += 10;
  } // a few angry one-star readers
  repAdd(s, (score - 6) * 0.8, `${outlet} gave ${p.name} ${score}/10`);
  feed(
    s,
    score >= SOLID_REVIEW ? "good" : score < 5 ? "bad" : "",
    feedMsg("{{outlet}} reviews {{name}} {{v2}}: {{score}}/10", { outlet, name: p.name, v2: verStr(p), score }),
    feedMsg("“{{quote}}”", { quote: feedMsg(quote) }),
  );
}
export const pressBoost = (s: GameState, p: Product) => (p.press ? 1 + p.press.boost * Math.max(0, 1 - (s.day - p.press.day) / 30) : 1);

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

/** One day of market and quality dynamics for a product in beta or live. */
export function productDay(s: GameState, p: Product) {
  if (p.stage !== "dev" && !(s.rivals ?? []).some((x) => x.cat === p.cat)) seedRivals(s, p.cat);
  const r = rng(s);
  if (p.tasks?.every((t) => t.done >= t.total))
    shipFeature(
      s,
      p,
      p.tasks.reduce((a, t) => a + t.total, 0),
    );
  if (!p.tasks) {
    const nx = nextFeature(p);
    if (nx) startFeature(s, p, nx);
  }
  if (p.stage === "dev") return;
  if (p.industry) ensureCompliance(s, p);
  const { M, cat, h, rp, pr } = productMarket(s, p);
  if (pr.reach < 0.8 && !p.reachWarned && p.stage === "live") {
    p.reachWarned = s.day;
    feed(
      s,
      "bad",
      feedMsg("{{name}} is missing the people on phones", { name: p.name }),
      feedMsg(
        "{{v0}}% of its users browse on phones and tablets now, and {{name}} reaches only {{v1}}% of the market. Rewrite it for phones (Products → Tech → Apps & platforms: move to React Native, Flutter, iOS or Android) to win them back.",
        { v0: Math.round(pr.d.mobile * 100), name: p.name, v1: Math.round(pr.reach * 100) },
      ),
    );
  }

  // [M22] go-to-market response curves
  // effort works through a carry-over (adstock, Broadbent 1979): a 10-working-day moving average, so weekends don't reset it
  // start the average on a working day (a weekend start would begin it at zero and drag conversion down for weeks)
  const worked = s.people.some((x) => x.hours > 0);
  if (!p.gtmAvg && worked) p.gtmAvg = { marketing: p.gtm.marketing, sales: p.gtm.sales };
  const avg = p.gtmAvg ?? { marketing: p.gtm.marketing, sales: p.gtm.sales };
  if (p.gtmAvg && worked) {
    avg.marketing += (p.gtm.marketing - avg.marketing) / 10;
    avg.sales += (p.gtm.sales - avg.sales) / 10;
  }
  const pMul = 1 + adbudg(avg.marketing, 0, 4, 1.4, 0.6);
  const convMul = (1 + adbudg(avg.sales, 0, cat.b2b ? 1.5 : 0.4, 1.2, 0.8)) * slaSell(p);
  // [M27] support queue with abandonment (Erlang-A, Palm 1943): tickets arrive at λ, agents answer
  // up to μ a day, and waiting customers give up at rate θ. Wait time from Little's law: W = L/λ.
  const lam = ticketRate(p),
    mu = p.gtm.support * TICKETS_PER_DAY;
  const served = Math.min(p.fx.backlog + lam, mu);
  const abandoned = (p.fx.backlog + lam - served) * THETA;
  p.fx.ans = (p.fx.ans ?? served) * (6 / 7) + served / 7; // answered per calendar day, a week's moving average
  p.fx.backlog = Math.max(0, p.fx.backlog + lam - served - abandoned);
  const W = p.fx.backlog / Math.max(0.1, lam);
  const churnMul = 0.75 + 0.6 * (1 - Math.exp(-W / 5)) + Math.min(0.5, (abandoned / Math.max(1, p.users)) * 300);
  p.fx.p = pMul * pressBoost(s, p);
  p.fx.conv = convMul;
  p.fx.churn = churnMul;
  // unanswered customers complain in public
  if (W > 4 && lam > 0.5 && s.day - p.lastNews > 25 && r.chance(0.08)) {
    p.lastNews = s.day;
    const q = r.pick([
      "“I've been waiting a week for an answer. Cancelling.”",
      "“Does anyone at this company read email?”",
      "“Great product, zero support.”",
      "“Reported a bug a month ago. Nothing.”",
    ]);
    repAdd(s, -0.5, `Public complaints about ${p.name} support`);
    feed(
      s,
      "bad",
      feedMsg("Customers of {{name}} are complaining", { name: p.name }),
      feedMsg(
        "{{q}} About {{v1}} tickets are unanswered (about {{v2}} days' wait). Churn is up and the rating is slipping. Hire support, or give someone time for it.",
        { q, v1: Math.round(p.fx.backlog), v2: Math.round(W) },
      ),
    );
  }

  // [M23] latent defects surface with usage (Goel–Okumoto)
  const b = 0.004 * (1 + Math.log10(1 + p.users / 100));
  const found = goelOkumotoFound(p.latent, b, 1);
  const n = Math.min(Math.round(p.latent), r.poisson(found));
  p.latent -= n;
  p.bugs += n + legacyBugs(s, p, found); // [#125] the old version's codebase
  legacyDay(s, p);

  // [M28]+[M106] outages: Poisson failures (rate rising with load, debt and releases), hours to restore by ops coverage
  reliabilityDay(s, p);
  if (dateOf(s).getDate() === 1) slaMonth(s, p);
  p.uptime = availability(s, p, 30);

  // [M6] Bass diffusion minus churn
  const R = p.rating || 3;
  const reach = MODEL_HOW[p.model].reach;
  const gain = industryEra(s, p.stack).adoption * bassStep(p.users, M, cat.p * h * p.fx.p * reach, reach * cat.q * h * (R / 4), 1 / 365);
  // rating: below 3 people leave faster; above 4 they stay longer, up to −15% at 5.0 (Reichheld 2003: loyalty follows satisfaction)
  const rMul = R < 3 ? 1 + (3 - R) * 0.5 : R > 4 ? 1 - 0.15 * (R - 4) : 1;
  const monthlyChurn = Math.min(0.9, cat.churn * churnMul * adChurn(p) * rMul + rp.churn);
  const lost = p.users * (1 - Math.pow(1 - monthlyChurn, 1 / 30));
  {
    // [M102] the breakdown shown on the product: each cause's share of the leavers, users a month (30-day moving average)
    const b = cat.churn,
      sup = b * (churnMul - 1),
      ad = b * churnMul * (adChurn(p) - 1),
      rt = b * churnMul * adChurn(p) * (rMul - 1),
      tot = Math.max(1e-9, b + sup + ad + rt + rp.churn),
      L = lost * 30;
    const now = {
      gain: gain * 30,
      // [#226] the arrivals marketing drives (Bass innovators), users a month: what another marketer would multiply
      inn: p.users >= M ? 0 : industryEra(s, p.stack).adoption * cat.p * h * p.fx.p * reach * (M - p.users) * (30 / 365),
      M,
      share: rp.mShare,
      hype: h,
      base: (L * b) / tot,
      support: (L * sup) / tot,
      ads: (L * ad) / tot,
      rating: (L * rt) / tot,
      rivals: (L * rp.churn) / tot,
    };
    const w = p.fx.why;
    p.fx.why = w
      ? (Object.fromEntries(
          Object.entries(now).map(([k, v]) => [k, ((w as Record<string, number>)[k] ?? v) * (29 / 30) + v / 30]),
        ) as typeof now)
      : now;
  }
  p.users = Math.max(0, p.users + gain - lost);

  // [M8] rating: Bayesian average over recent reviews (votes decay with a 180-day half-life)
  const rn = ratingNow(s, p);
  p.ratingNow = rn.r;
  const newVotes = Math.max(0.05, p.users * 0.0004);
  const decay = Math.pow(0.5, 1 / 180);
  p.votes = p.votes * decay + newVotes;
  p.rsum = p.rsum * decay + newVotes * rn.r;
  p.rating = +bayesAvg(p.rsum / p.votes, p.votes, 3.5, 30).toFixed(2);

  // users ask for features (Poisson, more users → more requests, votes ∝ users)
  if (r.chance(Math.min(0.5, 0.004 * Math.pow(Math.log10(1 + p.users), 2)))) {
    const pool = cat.requests.filter((x) => !p.features.some((f) => f.name === x));
    const existing = p.features.filter((f) => f.status === "todo");
    if (pool.length && r.chance(0.6)) {
      p.features.push({ id: uid(s, "ft"), name: r.pick(pool), status: "todo", origin: "request", votes: Math.round(5 + p.users * 0.01) });
      if (p.features.filter((f) => f.origin === "request").length === 1)
        feed(
          s,
          "",
          feedMsg("Users of {{name}} want more", { name: p.name }),
          feedMsg(
            "The first feature request came in. Requests pile up in the backlog; the most-wanted one is built next unless you choose.",
          ),
        );
    } else if (!pool.length && existing.length < 3) {
      // [M75] the list of obvious requests runs out, but users always want existing features better: a new version of one.
      // Diminishing returns (Lehman's laws of software evolution: continuing growth, at a declining rate): arrivals slow as versions pile up.
      const base = (n: string) => n.replace(/ \d+\.0$/, "");
      const ups = p.features.filter((f) => / \d+\.0$/.test(f.name)).length;
      const done = p.features.filter((f) => f.status === "done" && !existing.some((e) => base(e.name) === base(f.name)));
      if (done.length && r.chance(1 / (1 + ups / 6))) {
        const b = base(r.pick(done).name),
          v = p.features.filter((f) => base(f.name) === b).length + 1;
        p.features.push({
          id: uid(s, "ft"),
          name: `${b} ${v}.0`,
          status: "todo",
          origin: "request",
          votes: Math.round(3 + p.users * 0.006),
        });
      }
    } else if (existing.length) r.pick(existing).votes += Math.round(3 + p.users * 0.005);
  }

  // patch releases every 20 bugs fixed
  if (p.bugsFixed >= 20) {
    p.bugsFixed -= 20;
    if (p.stage === "live") p.ver = [p.ver[0], p.ver[1], p.ver[2] + 1];
  }

  // revenue
  if (p.stage === "live") {
    if (p.model === "once") {
      const buyers = gain * p.conv * convMul * priceEffect(p);
      p.paying += buyers;
      p.mrr = 0;
      if (buyers > 0) {
        const v = buyers * p.price;
        p.revenue += v;
        earn(s, "Licence sales|" + p.name, v, "");
        const fy = yearFrac(s),
          annual = productAnnualRevenue(s, p),
          fee = channelFee(p, fy, v, annual),
          media = mediaCost(p, fy, buyers, annual);
        if (fee > 0) spend(s, "Products|Store and platform fees", fee, `${p.name} channel commission`);
        if (media > 0) spend(s, "Products|Physical media and retail boxes", media, `${p.name} boxed copies`);
      }
    } else {
      // customers convert and cancel over time: paying moves a tenth of the way to its target each day
      const target = p.users * p.conv * (p.model === "ads" ? 1 : convMul * priceEffect(p));
      p.paying = p.paying > 0 && p.gtmAvg ? p.paying + (target - p.paying) / 10 : p.gtmAvg ? target : p.paying || target;
      p.mrr = Math.round(p.paying * p.price + p.bonusMrr);
      p.revenue += (p.mrr * 12) / 365;
    }
    // [#133] licence owners who stop using it aren't customers any more: never more paying than users
    p.paying = Math.min(p.paying, p.users);
    // [M3] sales deals: enterprise contracts for B2B, sponsorships for consumer products
    // a full-time account executive closes ≈2 business deals a month (SMB SaaS; Bridge Group AE metrics), ≈1 sponsorship for consumer products
    const pDeal = Math.min(0.5, (cat.b2b ? 0.12 : 0.06) * p.gtm.sales * (R / 4) * dealPace(s, p)); // only on days someone sells
    p.fx.deals = (p.fx.deals ?? 0) * (29 / 30) + pDeal / 30; // daily chance, a month's moving average
    // [#77] a business buys only if the price fits its budget (the same reservation prices)
    if (p.gtm.sales > 0 && r.chance(pDeal) && (!cat.b2b || r.chance(canPay(p)))) {
      p.deals++;
      if (cat.b2b) {
        const seats = Math.round(r.lognormal(DEAL_SEATS, 0.6));
        p.bonusMrr += seats * p.price * 0.8;
        p.users += seats;
        feed(
          s,
          "good",
          feedMsg("Sales closed a deal for {{name}}", { name: p.name }),
          feedMsg("{{seats}} seats at a 20% volume discount: +€{{v1}}/month.", { seats, v1: Math.round(seats * p.price * 0.8) }),
        );
      } else {
        const v = Math.round(r.lognormal(1500, 0.5) * (1 + p.users / 50000));
        (p.sponsorships ??= []).push({ day: s.day, amount: v });
        earn(s, "Sponsorships|" + p.name, v, "Sponsorship deal");
        feed(s, "good", feedMsg("Sales sold a sponsorship on {{name}}", { name: p.name }), feedMsg("A one-off {{v0}}.", { v0: fmt$(v) }));
      }
    }
    p.bonusMrr *= 1 - (cat.churn * churnMul) / 30; // enterprise accounts churn too
  }
  if (s.day % 7 === 0) {
    const lamW = ticketRate(p);
    p.hist.push({
      d: s.day,
      users: Math.round(p.users),
      mrr: p.mrr,
      rating: p.rating,
      bugs: Math.round(p.bugs),
      paying: Math.round(p.paying),
      wait: lamW > 0 ? Math.round((p.fx.backlog / lamW) * 10) / 10 : 0,
      debt: Math.round(p.debt * 10) / 10,
      churn: Math.round(cat.churn * p.fx.churn * 1000) / 10,
      tickets: Math.round(lamW * 10) / 10,
      mkt: Math.round((p.gtmAvg?.marketing ?? 0) * 100) / 100,
      sales: Math.round((p.gtmAvg?.sales ?? 0) * 100) / 100,
    });
    if (p.hist.length > 520) p.hist.shift(); // ten years of weeks
  }
  p.users = clamp(p.users, 0, cat.M * 2);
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
