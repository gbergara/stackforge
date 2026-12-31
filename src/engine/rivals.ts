import { tr } from "../i18n/core";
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
import { dateOf, year } from "./core";
import { CATS, ELASTICITY, MODELS, MODEL_HOW, type CategoryId, type Model } from "./data/categories";
import { hypeAt, hypeFactor, refPrice } from "./products";
import { STACKS, type StackGroup } from "./data/tech";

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
const yf = (s: GameState) => year(s) + dateOf(s).getMonth() / 12;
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

/** [M102] Who reads the market: any marketer does competitive analysis; a Marketing Manager or CMO (manager track, level 4+) advises. */
export function marketTier(s: GameState): { tier: 0 | 1 | 2; who: string } {
  const m = s.people
    .filter((p) => p.role === "marketer")
    .sort((a, b) => (b.track === "mgr" ? b.level : 0) - (a.track === "mgr" ? a.level : 0));
  if (!m.length) return { tier: 0, who: "" };
  return { tier: m[0].track === "mgr" && m[0].level >= 4 ? 2 : 1, who: m[0].name };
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
