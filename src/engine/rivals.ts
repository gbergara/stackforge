import { tr } from "../i18n/core";
import { feedMsg, type FeedMessage } from "../i18n/messages";
import { numLoc } from "./core";
// [M102] Rivals: every product category is a market shared with competitors.
//  - market shares from an attraction model (Cooper & Nakanishi 1988, "Market-Share Analysis"): share_i = A_i ÷ Σ A_j,
//    A = e^(1.2·(rating − 3.5)) × (price ÷ market price)^(−elasticity) × brand;
//  - your product's market potential in the Bass model becomes M × your share (with no rivals, the whole market);
//  - a rival's rating, price and brand revert 4% a month toward the norm (3.6, market price, 1): cuts and bursts fade;
//  - users switch to better-liked rivals: extra monthly churn 1% × Σ share_j × max(0, A_j ÷ A_you − 1), at most 3%;
//  - rivals enter as Poisson arrivals, more when the category is hot; the weakest leave or get bought
//    (Klepper 1996: entry booms early in an industry's life, then a shakeout); their users follow the category's
//    Bass adoption curve F(t) times their share.
import type { GameState, Product } from "./types";
import { dateOf, feed, fmt$, rng, uid, year } from "./core";
import { CATS, ELASTICITY, MODELS, MODEL_HOW, type CategoryId, type Model } from "./data/categories";
import { bestAdRate, hypeAt, hypeFactor, refPrice } from "./products";
import { STACKS, type StackGroup } from "./data/tech";
import { makeFounder } from "./founders";

export interface Rival {
  id: string;
  name: string;
  cat: CategoryId;
  model: Model;
  since: number;
  users: number;
  rating: number;
  price: number;
  brand: number;
  gone?: number;
  fate?: string;
  hist?: [number, number][] /** [M112] owned by a megacorp (data/megacorps) */;
  parent?: string;
  /** [#26] who runs it and their strategy; the day of its last price war; the day it sued you */
  founder?: import("./founders").Founder;
  war?: number;
  sued?: number;
}

const SYL = [
  "zen",
  "lum",
  "orb",
  "nex",
  "vai",
  "tro",
  "kal",
  "mio",
  "pex",
  "dra",
  "sol",
  "vex",
  "qui",
  "ral",
  "bri",
  "fen",
  "gol",
  "hap",
  "jun",
  "lyr",
];
const END = ["ly", "io", "ra", "ix", "on", "a", "us", "eo", "ify", "hub", "soft", "labs", "base", "works"];
function rivalName(r: ReturnType<typeof rng>, taken: Set<string>) {
  for (let i = 0; i < 50; i++) {
    const n = r.pick(SYL) + (r.chance(0.4) ? r.pick(SYL) : "") + r.pick(END);
    const N = n[0].toUpperCase() + n.slice(1);
    if (!taken.has(N)) return N;
  }
  return "Rival " + taken.size;
}
const modelFor = (cat: CategoryId, r: ReturnType<typeof rng>): Model =>
  CATS[cat].b2b ? (r.chance(0.7) ? "sub" : "once") : r.pick(["ads", "freemium", "freemium", "sub"] as Model[]);
const yf = (s: GameState) => year(s) + dateOf(s).getMonth() / 12;

/** Bass cumulative adoption of a category t years after it opened (Bass 1969). */
export function adoption(cat: CategoryId, t: number) {
  const { p, q } = CATS[cat],
    e = Math.exp(-(p + q) * 12 * Math.max(0, t));
  return (1 - e) / (1 + (q / p) * e);
}
export const attraction = (rating: number, priceRatio: number, b2b: boolean, ads: boolean, brand: number) =>
  Math.exp(1.2 * (rating - 3.5)) *
  (ads ? Math.pow(Math.max(0.2, priceRatio), -0.7) : Math.pow(Math.max(0.1, priceRatio), -(b2b ? ELASTICITY.b2b : ELASTICITY.consumer))) *
  brand;

export const rivalsIn = (s: GameState, cat: CategoryId) => (s.rivals ?? []).filter((x) => x.cat === cat && x.gone == null);
/** your product's pull: its rating, price against the market, and brand (reputation and marketing) */
export function ourAttraction(s: GameState, p: Product) {
  const brand = (0.7 + Math.min(100, s.rep) / 150) * Math.min(2, Math.max(0.5, p.fx?.p ?? 1));
  return attraction(p.rating || 3, p.price / refPrice(p), CATS[p.cat].b2b, p.model === "ads", brand);
}
/** Market shares in a category: yours (each live product) and every rival's. */
export function shares(s: GameState, cat: CategoryId) {
  const ours = s.products
    .filter((p) => p.cat === cat && p.stage !== "dev")
    .map((p) => ({ id: p.id, name: p.name, mine: true, a: ourAttraction(s, p), users: p.users }));
  const them = rivalsIn(s, cat).map((x) => ({
    id: x.id,
    name: x.name,
    mine: false,
    a: attraction(x.rating, x.price, CATS[cat].b2b, x.model === "ads", x.brand),
    users: x.users,
  }));
  const all = [...ours, ...them],
    tot = all.reduce((a, x) => a + x.a, 0) || 1;
  return all.map((x) => ({ ...x, share: x.a / tot }));
}
/** For the product tick: market potential multiplier and extra churn from users switching to rivals. */
export function rivalPressure(s: GameState, p: Product) {
  const sh = shares(s, p.cat),
    me = sh.find((x) => x.id === p.id);
  if (!me || sh.length < 2) return { mShare: 1, churn: 0 };
  const rivals = sh.filter((x) => !x.mine);
  const churn = Math.min(0.03, 0.01 * rivals.reduce((a, x) => a + x.share * Math.max(0, x.a / me.a - 1), 0));
  return { mShare: me.share, churn };
}

export function newRival(s: GameState, cat: CategoryId, since: number, incumbent = false): Rival {
  const r = rng(s),
    model = modelFor(cat, r),
    taken = new Set((s.rivals ?? []).map((x) => x.name).concat(s.products.map((p) => p.name)));
  const t = yf(s) - CATS[cat].from,
    M = CATS[cat].M * hypeFactor(s, cat);
  return {
    id: uid(s, "rv"),
    name: rivalName(r, taken),
    cat,
    model,
    since,
    rating: Math.round(Math.min(4.8, Math.max(2.4, r.gauss(incumbent ? 3.7 : 3.4, 0.35))) * 10) / 10,
    price: Math.round(r.lognormal(1, 0.18) * 100) / 100,
    brand: Math.round(r.lognormal(incumbent ? 1.2 : 0.8, 0.35) * 100) / 100,
    users: Math.round(incumbent ? M * adoption(cat, t) * r.range(0.1, 0.3) : M * 0.002 * r.range(0.5, 2)),
    founder: makeFounder(s, r),
  };
}

/** Make sure a category you enter has its incumbents: older, hotter markets have more. */
export function seedRivals(s: GameState, cat: CategoryId) {
  s.rivals ??= [];
  if (s.rivals.some((x) => x.cat === cat)) return;
  const t = yf(s) - CATS[cat].from,
    n = Math.max(1, Math.min(5, Math.round(1 + (t / 3) * hypeFactor(s, cat))));
  for (let i = 0; i < n; i++) s.rivals.push(newRival(s, cat, s.day - Math.round(rng(s).range(60, Math.max(90, t * 365))), true));
}

/** Monthly: rivals grow toward their share of the adopted market, enter, cut prices, ship, raise money, leave. */
export function rivalsMonth(s: GameState) {
  if (!s.rivals?.length) return;
  const r = rng(s),
    mine = new Set(s.products.filter((p) => p.stage !== "dev").map((p) => p.cat));
  const cats = [...new Set(s.rivals.filter((x) => x.gone == null).map((x) => x.cat))];
  const news = (cat: CategoryId, kind: "" | "bad" | "good", t: FeedMessage, b: FeedMessage) => {
    if (mine.has(cat)) feed(s, kind, t, b);
  };
  for (const cat of cats) {
    const sh = shares(s, cat),
      M = CATS[cat].M * hypeFactor(s, cat),
      F = adoption(cat, yf(s) - CATS[cat].from);
    const ours = s.products
      .filter((p) => p.cat === cat)
      .map((p) => p.name)
      .join(", ");
    for (const x of rivalsIn(s, cat)) {
      const me = sh.find((y) => y.id === x.id)!;
      x.users = Math.max(0, Math.round(x.users + (M * F * me.share - x.users) * 0.1));
      (x.hist ??= []).push([s.day, x.users]);
      if (x.hist.length > 120) x.hist.shift();
      // everything fades back toward the market norm: quality toward 3.6, price cuts get reversed, a marketing burst wears off
      x.rating = Math.round(Math.min(4.9, Math.max(1.5, x.rating + 0.04 * (3.6 - x.rating) + r.gauss(0, 0.04))) * 100) / 100;
      x.price = Math.round((x.price + 0.04 * (1 - x.price)) * 100) / 100;
      x.brand = Math.round(Math.min(3, x.brand + 0.04 * (1 - x.brand)) * 100) / 100;
      if (r.chance(0.02)) {
        x.price = Math.round(x.price * 0.8 * 100) / 100;
        news(
          cat,
          "bad",
          feedMsg("{{v0}} cut its prices by 20%", { v0: x.name }),
          feedMsg("A rival to {{v0}}. Cheaper rivals pull price-sensitive users away; {{v1}}.", {
            v0: ours,
            v1: CATS[cat].b2b
              ? feedMsg("business buyers care less about price than consumers")
              : feedMsg("consumers switch quickly on price"),
          }),
        );
      } else if (r.chance(0.03)) {
        x.rating = Math.min(4.9, x.rating + 0.3);
        news(
          cat,
          "bad",
          feedMsg("{{v0}} shipped a big release", { v0: x.name }),
          feedMsg("Their rating rose to {{v0}}. Users compare: keep {{v1}} better than theirs.", { v0: x.rating.toFixed(1), v1: ours }),
        );
      } else if (r.chance(0.015 * hypeFactor(s, cat))) {
        x.brand = Math.round(x.brand * 1.4 * 100) / 100;
        news(
          cat,
          "bad",
          feedMsg("{{v0}} raised money", { v0: x.name }),
          feedMsg("{{v0}} from investors: expect them on every billboard. Their marketing pull is up 40%.", {
            v0: fmt$(Math.round((r.range(0.5, 6) * 1e6) / 1e5) * 1e5),
          }),
        );
      }
      // shakeout: the smallest leave, or are bought by a bigger rival
      if (me.share < 0.03 && s.day - x.since > 365 && r.chance(0.08)) {
        const big = rivalsIn(s, cat)
          .filter((y) => y !== x)
          .sort((a, b) => b.users - a.users)[0];
        x.gone = s.day;
        if (big && r.chance(0.5)) {
          x.fate = `bought by ${big.name}`;
          big.users += Math.round(x.users * 0.5);
          news(
            cat,
            "good",
            feedMsg("{{v0}} bought {{v1}}", { v0: big.name, v1: x.name }),
            feedMsg("One fewer rival for {{v0}}, but {{v1}} is bigger now.", { v0: ours, v1: big.name }),
          );
        } else {
          x.fate = "shut down";
          news(
            cat,
            "good",
            feedMsg("{{v0}} shut down", { v0: x.name }),
            feedMsg("A rival to {{v0}} closed. Its {{v1}} users are looking for a new home.", {
              v0: ours,
              v1: Math.round(x.users).toLocaleString(numLoc()),
            }),
          );
        }
      }
    }
    // entry: Poisson, more when the category is hot and growing (Klepper 1996)
    if (rivalsIn(s, cat).length < 8 && r.chance(Math.min(0.25, 0.04 * hypeFactor(s, cat) * (1 + (1 - F) * 2)))) {
      const n = newRival(s, cat, s.day);
      s.rivals.push(n);
      news(
        cat,
        "",
        feedMsg("New rival: {{v0}}", { v0: n.name }),
        feedMsg("A new {{v0}} competing with {{v1}}: rated {{v2}}, priced {{v3}} the market.", {
          v0: CATS[cat].l.toLowerCase(),
          v1: ours,
          v2: n.rating.toFixed(1),
          v3: n.price < 0.95 ? "below" : n.price > 1.05 ? "above" : "at",
        }),
      );
    }
  }
  if (s.rivals.length > 80) s.rivals = s.rivals.filter((x) => x.gone == null || s.day - x.gone < 730);
}
export const MODEL_L = MODELS;

/** [M102] Who reads the market: any marketer does competitive analysis; a Marketing Manager or CMO (manager track, level 4+) advises. */
export function marketTier(s: GameState): { tier: 0 | 1 | 2; who: string } {
  const m = s.people
    .filter((p) => p.role === "marketer")
    .sort((a, b) => (b.track === "mgr" ? b.level : 0) - (a.track === "mgr" ? a.level : 0));
  if (!m.length) return { tier: 0, who: "" };
  return { tier: m[0].track === "mgr" && m[0].level >= 4 ? 2 : 1, who: m[0].name };
}

/** Plain-language advice from the Marketing Manager or CMO, from the breakdown and the competition. */
export function marketAdvice(s: GameState, p: Product): string[] {
  const w = p.fx.why,
    out: string[] = [];
  if (!w) return out;
  const leave = w.base + w.support + w.ads + w.rating + w.rivals,
    net = w.gain - leave,
    full = p.users / Math.max(1, w.M);
  const sh = shares(s, p.cat),
    me = sh.find((x) => x.id === p.id),
    top = sh.filter((x) => !x.mine).sort((a, b) => b.share - a.share)[0];
  if (net < 0 && full > 0.6)
    out.push(
      tr(
        "The market is nearly full: {{v0}}% of the {{v1}} people who'd use a product like this, at your share, already do. Growth now means a new product or category, not more marketing.",
        { v0: Math.round(full * 100), v1: Math.round(w.M).toLocaleString(numLoc()) },
      ),
    );
  if (w.hype < 0.9)
    out.push(
      tr(
        "Interest in {{v0}}s is past its peak (market at {{v1}}% of normal). Expect the ceiling to keep falling; milk it, don't invest heavily.",
        { v0: CATS[p.cat].l.toLowerCase(), v1: Math.round(w.hype * 100) },
      ),
    );
  if (w.support > leave * 0.2)
    out.push(
      tr("Slow support drives {{v0}}% of the people who leave. Another support person is the cheapest growth you can buy.", {
        v0: Math.round((w.support / leave) * 100),
      }),
    );
  if (w.ads > leave * 0.2)
    out.push(
      tr(
        "The ad load drives {{v0}}% of leavers: your ad rate is ×{{v1}} the normal one. Each user is worth most over their stay at about {{v2}} a month (×1.25): set it under Pricing and costs below.",
        { v0: Math.round((w.ads / leave) * 100), v1: (p.price / refPrice(p)).toFixed(1), v2: fmt$(bestAdRate(p)) },
      ),
    );
  if (w.rivals > leave * 0.2 && top)
    out.push(
      tr("{{v0}} is pulling your users away ({{v1}}% of the market vs your {{v2}}%). Match their price or ship what makes yours better.", {
        v0: top.name,
        v1: Math.round(top.share * 100),
        v2: Math.round((me?.share ?? 0) * 100),
      }),
    );
  if (me && me.share < 0.2 && top && top.a > me.a * 2)
    out.push(
      tr("Buyers prefer {{v0}} by a wide margin. Rating, price and marketing all count; your rating is {{v1}}.", {
        v0: top.name,
        v1: (p.rating || 3).toFixed(1),
      }),
    );
  if (!out.length)
    out.push(
      net >= 0
        ? tr("Healthy: about {{v0}} people join a month and {{v1}} leave. Keep the rating up and the market grows with you.", {
            v0: Math.round(w.gain),
            v1: Math.round(leave),
          })
        : tr("Normal churn: even happy users drift away ({{v0}}% a month in this category). Arrivals have slowed as the market fills.", {
            v0: (CATS[p.cat].churn * 100).toFixed(0),
          }),
    );
  return out;
}

/** [M104] Market research for a new product, per category: size now, momentum (interest in two years vs now),
 * competition, the share a newcomer could expect (rated 3.8, at the market price: attraction model above),
 * and the revenue that share could bring at maturity (half the reachable market adopted, Bass, × the best model's
 * conversion × price). Opportunity = revenue potential × momentum. */
export function opportunities(s: GameState) {
  const now = yf(s),
    yr = Math.floor(now);
  return (Object.keys(CATS) as CategoryId[])
    .filter((c) => CATS[c].from <= yr)
    .map((cat) => {
      const C = CATS[cat],
        h = hypeFactor(s, cat),
        size = C.M * h;
      const later = 0.5 + hypeAt(C.hype, now + 2) / 100,
        momentum = later / h;
      const known = rivalsIn(s, cat),
        t = now - C.from;
      const est = Math.max(1, Math.min(5, Math.round(1 + (t / 3) * h)));
      const theirA = known.length
        ? known.reduce((a, x) => a + attraction(x.rating, x.price, C.b2b, x.model === "ads", x.brand), 0)
        : est * attraction(3.7, 1, C.b2b, false, 1.2);
      const mine = attraction(3.8, 1, C.b2b, false, 0.7 + Math.min(100, s.rep) / 150),
        share = mine / (mine + theirA);
      const models: Model[] = C.b2b ? ["sub", "once"] : ["freemium", "ads", "sub"];
      const best = models
        .map((m) => ({
          m,
          v:
            (m === "once" ? (MODELS[m].conv * MODELS[m].price) / 24 : MODELS[m].conv * MODELS[m].price * (C.b2b && m !== "ads" ? 1.5 : 1)) *
            (m === "ads" || m === "freemium" ? MODEL_HOW[m].reach : 1),
        }))
        .sort((a, b) => b.v - a.v)[0];
      const users = size * share * 0.5,
        rev = users * best.v;
      return {
        cat,
        size,
        momentum,
        rivals: known.length || est,
        guessed: !known.length,
        share,
        users,
        rev,
        model: best.m,
        score: rev * Math.min(1.5, Math.max(0.5, momentum)),
      };
    })
    .sort((a, b) => b.score - a.score);
}

/** [M104] Your marketer's outlook for a category: market size every half year for `years` ahead. The real future is the
 * category's interest curve; the forecast misses it by an error that grows with the horizon (forecast error grows
 * roughly with √horizon to linearly: Makridakis et al., the M-competitions) and shrinks with the marketer's skill.
 * The error is fixed per category and year (the same forecast every time you look this year). */
export function outlook(s: GameState, cat: CategoryId, years = 6) {
  const { tier } = marketTier(s),
    m = s.people.filter((p) => p.role === "marketer").sort((a, b) => b.sk[3] - a.sk[3])[0];
  const skill = m ? m.sk[3] : 20,
    now = yf(s),
    C = CATS[cat];
  const sd = 0.12 * (1.2 - skill / 100) * (tier === 2 ? 0.8 : 1); // relative error per year ahead
  let h = 2166136261;
  for (const ch of `${s.seed}|${cat}|${Math.floor(now)}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const z = ((h >>> 0) / 2 ** 32 - 0.5) * 2.4; // fixed bias for this category and year, about ±1.2 σ
  const pts: { t: number; real: number; fc: number; lo: number; hi: number }[] = [];
  for (let k = 0; k <= years * 2; k++) {
    const t = now + k / 2,
      real = C.from <= t ? C.M * (0.5 + hypeAt(C.hype, t) / 100) : 0,
      e = sd * (k / 2);
    const fc = real * (1 + z * e);
    pts.push({ t, real, fc, lo: Math.max(0, fc * (1 - 1.28 * e)), hi: fc * (1 + 1.28 * e) });
  }
  return { pts, skill, who: m?.name ?? "" };
}

/** [M104] Stack advice for a category: per layer, the option your engineers would pick, and why. Score:
 * speed 35%, reliability 20%, performance 15%, hiring pool 15%, minus running cost; +2 if the team knows it,
 * +1.5 if researched, −1.5 if bleeding edge (under 3 years) and not researched [M103]; the category's required
 * client (mobile, desktop, game) is enforced. */
export function stackAdvice(s: GameState, cat: CategoryId, team?: string) {
  const yr = yf(s),
    C = CATS[cat],
    crew = (s.teams.find((t) => t.id === team)?.members ?? s.people.map((p) => p.id))
      .map((id) => s.people.find((p) => p.id === id))
      .filter(Boolean) as GameState["people"];
  const out: { g: StackGroup; v: string; l: string; why: string[] }[] = [];
  for (const g of Object.keys(STACKS) as StackGroup[]) {
    let opts = STACKS[g].filter((o) => o.yr <= yr);
    if (C.need?.group === g)
      opts = opts.filter((o) => C.need!.any.includes(o.v)); // the client this category needs
    else if (g === "client")
      opts = opts.filter((o) => o.v === "none"); // web products don't need an installed client
    else if (g === "backend" && !["desktop", "mobile", "game"].includes(cat))
      opts = opts.filter((o) => o.v !== "none"); // web products need a server backend; offline apps may run without one
    else if (g === "db") {
      const server = out.find((o) => o.g === "backend")?.v !== "none";
      opts = opts.filter((o) => (o.v === "none") !== server); // [#391] no server, no database: local files
    }
    const sc = opts
      .map((o) => {
        const knows = !!o.skill && crew.some((p) => p.techs.includes(o.skill)),
          done = s.research?.done.includes(`${g}:${o.v}`),
          edge = !done && o.v !== "none" && yr - o.yr < 3;
        const v =
          0.35 * o.sp + 0.2 * o.rl + 0.15 * o.pf + 0.15 * o.pool - 0.5 * o.cost + (knows ? 2 : 0) + (done ? 1.5 : 0) - (edge ? 1.5 : 0);
        const why = [
          knows ? tr("your team knows it") : "",
          done ? tr("researched") : "",
          edge ? tr("bleeding edge") : "",
          o.sp >= 8 ? tr("fast to build") : "",
          o.rl >= 8 ? tr("reliable") : "",
          o.pool >= 8 ? tr("easy to hire for") : "",
          o.cost >= 4 ? tr("costly to run") : "",
        ].filter(Boolean);
        return { o, v, why };
      })
      .sort((a, b) => b.v - a.v);
    if (sc[0]) out.push({ g, v: sc[0].o.v, l: sc[0].o.l, why: sc[0].why.length ? sc[0].why : [sc[0].o.note] });
  }
  return out;
}
