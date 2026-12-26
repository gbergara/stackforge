// [#26] Rivals led by founders with a strategy of their own. Each founder follows one of Miles & Snow's (1978) four
// strategy types, which sets how their company treats yours:
//  - prospector: grows by new products and people: poaches your staff, bids for your products;
//  - analyzer: watches and buys what works: bids for your products;
//  - defender: guards its market: starts a price war when you close in, takes you to court when you overtake it;
//  - reactor: no consistent strategy (only the random moves every rival makes).
// Price war: a 25% cut when your product reaches 80% of the defender's users, at most every 6 months (Rao, Bergen & Davis
// 2000, "How to Fight a Price War": incumbents answer a threat to their core market on price; the cut fades as every
// rival's price reverts to the market's).
// Buy offer: a bigger prospector or analyzer (≥ 1.5× your users) bids the broker's value × a takeover premium of 20–50%
// (Andrade, Mitchell & Stafford 2001: average premiums of about 40%), at most once a year per product.
// Lawsuit: a defender you've overtaken may sue (2% a month, once). Damages claimed = a reasonable royalty of 5–15% on the
// product's revenue to date (EU Enforcement Directive 2004/48/EC, art. 13(1)(b)), at least €20,000 (1998 euros).
// Founders are optimistic about winning (Priest & Klein 1984, divergent expectations), so they ask 60–80% of the claim to
// settle; the court finds for the claimant half the time (Priest & Klein's 50% rule for cases that reach a verdict).
// Defending costs €15,000 + 4% of the claim (1998 euros, +2.5% a year), paid up front; the loser pays the winner's costs,
// at most a third of the claim (Spain's Ley de Enjuiciamiento Civil, art. 394). No answer in 30 days: judgement in default.
import type { GameState, Person, Product, Tx } from "./types";
import { feed, fmt$, rng, uid, year } from "./core";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { spend, earn, hqCountry } from "./ledger";
import { NAMES, fullName } from "./data/people";
import { CATS } from "./data/categories";
import { refPrice } from "./products";
import { saleValue } from "./sunset";
import { attraction, rivalsIn, shares, type Rival } from "./rivals";
import { officesOf, originFor } from "./expansion";
import { rivalRev } from "./ranking";
import { legalCov } from "./employment";
import { hashGauss, leaderSkill, seatHolder } from "./exec";

/** [#123] The countries where a rival has offices: home first; from its users a year ago (Uppsala: step by step). */
export function rivalOffices(s: GameState, x: Rival): string[] {
  const cc = x.founder?.cc;
  if (!cc) return [];
  const h = x.hist ?? [],
    old = h.find((e) => e[0] >= s.day - 365)?.[1] ?? x.users;
  return officesOf(cc, rivalRev({ ...x, users: old }), year(s));
}

export type Style = "prospector" | "analyzer" | "defender" | "reactor";
export const STYLES: Style[] = ["prospector", "analyzer", "defender", "reactor"];
export const styleLabels = (): Record<Style, string> => ({
  prospector: tr("Prospector"),
  analyzer: tr("Analyzer"),
  defender: tr("Defender"),
  reactor: tr("Reactor"),
});
export const styleWhat = (): Record<Style, string> => ({
  prospector: tr("grows through new products and people: poaches staff and bids for products"),
  analyzer: tr("follows what works and buys it: bids for products"),
  defender: tr("guards its market: price wars, and lawsuits when overtaken"),
  reactor: tr("no consistent strategy"),
});

export interface Founder {
  name: string;
  cc: string;
  style: Style;
}
export interface Suit {
  id: string;
  rival: string;
  founder: string;
  prod: string;
  /** product id on newer saves; older cases only have the product name */
  pid?: string;
  claim: number;
  demand: number;
  fees: number;
  filed: number;
  due: number;
  /** the day the verdict comes, once you defend */
  ends?: number;
  done?: number;
  outcome?: "settled" | "won" | "lost" | "default";
}

const infl = (s: GameState) => Math.pow(1.025, year(s) - 1998);
const round = (v: number, to = 1000) => Math.round(v / to) * to;

/** [#123] A founder for a rival: from the company's home country, drawn by gravity from the market where you compete. */
export function makeFounder(s: GameState, r = rng(s)): Founder {
  const cc0 = s.company ? hqCountry(s) : (s.people.find((p) => p.founder)?.cc ?? "ES");
  const o = originFor(cc0, year(s), r.next()),
    cc = NAMES[o] ? o : cc0 in NAMES ? cc0 : "ES";
  const [first, last] = NAMES[cc];
  return { name: fullName(cc, r.pick(first), r.pick(last)), cc, style: r.pick(STYLES) };
}
/** The rival's founder; rivals from older saves get one the first time it's needed. */
export function founderOf(s: GameState, x: Rival): Founder {
  x.founder ??= makeFounder(s);
  return x.founder;
}

const bigLive = (s: GameState, cat: string) =>
  s.products.filter((p) => p.cat === cat && p.stage !== "dev" && !p.closing).sort((a, b) => b.users - a.users)[0] as Product | undefined;
const openSuit = (s: GameState) => (s.suits ?? []).some((x) => x.done == null);

/** Monthly: what each founder does about your products in their market. */
export function foundersMonth(s: GameState) {
  if (!s.rivals?.length) return;
  const r = rng(s);
  for (const x of s.rivals) {
    if (x.gone != null) continue;
    const f = founderOf(s, x),
      top = bigLive(s, x.cat);
    if (!top) continue;
    if (f.style === "defender") {
      if (top.users > x.users && !x.sued && !openSuit(s) && top.revenue > 0 && r.chance(0.02)) sue(s, x, f, top, r);
      else if (top.model !== "ads" && top.users >= x.users * 0.8 && s.day - (x.war ?? -1e9) > 180 && r.chance(0.15)) priceWar(s, x, f, top);
    } else if ((f.style === "prospector" || f.style === "analyzer") && x.users >= top.users * 1.5 && top.users > 0) {
      if (!top.sale && s.day - (top.bid ?? -1e9) > 365 && r.chance(0.04)) bid(s, x, f, top, r);
    }
  }
}

/** [M...] Who owns pricing in a price war: CMO first, then VP of Sales, then CEO. */
export function priceWarAdvisor(s: GameState): { p: Person; seat: "CMO" | "VP of Sales" | "CEO" } | null {
  for (const [seatKey, seat] of [
    ["marketing", "CMO"],
    ["sales", "VP of Sales"],
    ["exec", "CEO"],
  ] as const) {
    const h = seatHolder(s, seatKey);
    if (h.who) return { p: h.who, seat };
  }
  return null;
}
export interface PriceWarAdvice {
  who: Person;
  seat: "CMO" | "VP of Sales" | "CEO";
  skill: number;
  confidence: "confident" | "fairly sure" | "a hunch";
  match: boolean;
  matchPrice: number;
  /** Estimated monthly revenue matching ÷ holding, after the adviser's skill noise. */
  ratio: number;
  deltaPct: number;
}
/** Read the price war through the existing attraction model (Cooper & Nakanishi 1988; Tellis 1988 elasticity):
 * compare our market share × price at the rival's new price against holding today's price. The estimate is seen
 * through noise σ = 0.3·(1 − skill/100) (judgement under noise as in market advice). */
export function priceWarAdvice(s: GameState, p: Product, x: Rival): PriceWarAdvice | null {
  const ad = priceWarAdvisor(s);
  if (!ad) return null;
  const matchPrice = Math.round(refPrice(p) * x.price * 100) / 100;
  const sh = shares(s, p.cat),
    me = sh.find((q) => q.id === p.id);
  if (!me || p.price <= 0 || matchPrice <= 0) return null;
  const total = sh.reduce((a, q) => a + q.a, 0),
    brand = (0.7 + Math.min(100, s.rep) / 150) * Math.min(2, Math.max(0.5, p.fx?.p ?? 1)),
    matchA = attraction(p.rating || 3, x.price, CATS[p.cat].b2b, p.model === "ads", brand),
    matchShare = matchA / Math.max(1e-9, total - me.a + matchA),
    raw = (matchShare / Math.max(1e-9, me.share)) * (matchPrice / p.price),
    skill = leaderSkill(ad.p),
    seen = raw * Math.exp(0.3 * (1 - skill / 100) * hashGauss(`${s.day}:${p.id}:pricewar`)),
    confidence = skill >= 75 ? "confident" : skill >= 50 ? "fairly sure" : "a hunch";
  return {
    who: ad.p,
    seat: ad.seat,
    skill,
    confidence,
    match: seen >= 1,
    matchPrice,
    ratio: seen,
    deltaPct: Math.max(1, Math.round(Math.abs(seen - 1) * 100)),
  };
}
const seatName = (seat: "CMO" | "VP of Sales" | "CEO") =>
  seat === "CMO" ? tr("CMO") : seat === "VP of Sales" ? tr("VP of Sales") : tr("CEO");

function priceWar(s: GameState, x: Rival, f: Founder, p: Product) {
  x.war = s.day;
  x.price = Math.round(x.price * 0.75 * 100) / 100;
  const match = Math.round(refPrice(p) * x.price * 100) / 100;
  const base = feedMsg(
    "{{founder}}, its founder, cut prices by 25% to win back users from {{name}}: they now charge ×{{v0}} the market price. Matching keeps your users but earns less from each; holding keeps your margin while price-sensitive users drift away. Price cuts fade over the months.",
    { founder: f.name, name: p.name, v0: x.price.toFixed(2) },
  );
  const advice = priceWarAdvice(s, p, x);
  const adviceMsg = advice
    ? advice.match
      ? feedMsg(
          "{{name}} ({{seat}}), reading the market ({{conf}}), recommends matching: it keeps an estimated {{v0}}% more monthly revenue than holding your price.",
          {
            name: advice.who.name.split(" ")[0],
            seat: seatName(advice.seat),
            conf: feedMsg(advice.confidence),
            v0: advice.deltaPct,
          },
        )
      : feedMsg(
          "{{name}} ({{seat}}), reading the market ({{conf}}), recommends holding your price: matching would bring an estimated {{v0}}% less monthly revenue.",
          {
            name: advice.who.name.split(" ")[0],
            seat: seatName(advice.seat),
            conf: feedMsg(advice.confidence),
            v0: advice.deltaPct,
          },
        )
    : null;
  feed(
    s,
    "decision",
    feedMsg("{{rival}} started a price war", { rival: x.name }),
    adviceMsg ? feedMsg("{{base}}\n\n{{advice}}", { base, advice: adviceMsg }) : base,
    [
      { label: feedMsg("Match · {{v0}}", { v0: fmt$(match) }), action: { t: "price", id: p.id, price: match } },
      { label: feedMsg("Hold your price"), action: { t: "noop" } },
    ],
  );
}

function bid(s: GameState, x: Rival, f: Founder, p: Product, r: ReturnType<typeof rng>) {
  p.bid = s.day;
  const base = saleValue(s, p),
    prem = r.range(0.2, 0.5),
    price = round(base * (1 + prem));
  if (price <= 0) return;
  feed(
    s,
    "decision",
    feedMsg("{{rival}} wants to buy {{name}}", { rival: x.name, name: p.name }),
    feedMsg(
      "{{founder}}, its founder, offers {{v0}} for {{name}}, users and code: {{v1}}% more than a broker would get, because buying it removes a rival.",
      { founder: f.name, name: p.name, v0: fmt$(price), v1: Math.round(prem * 100) },
    ),
    [
      { label: feedMsg("Sell · {{v0}}", { v0: fmt$(price) }), action: { t: "acceptSale", id: p.id, price } },
      { label: feedMsg("Keep it"), action: { t: "noop" } },
    ],
  );
}

function sue(s: GameState, x: Rival, f: Founder, p: Product, r: ReturnType<typeof rng>) {
  x.sued = s.day;
  const k = infl(s),
    legal = legalCov(s),
    claim = round(Math.max(20000 * k, p.revenue * r.range(0.05, 0.15))),
    demand = round(claim * r.range(0.6, 0.8) * (1 - 0.2 * legal)),
    fees = round((15000 * k + 0.04 * claim) * (1 - 0.4 * legal));
  const suit: Suit = {
    id: uid(s, "su"),
    rival: x.name,
    founder: f.name,
    prod: p.name,
    pid: p.id,
    claim,
    demand,
    fees,
    filed: s.day,
    due: s.day + 30,
  };
  (s.suits ??= []).push(suit);
  feed(
    s,
    "decision",
    feedMsg("{{rival}} is suing you over {{name}}", { rival: x.name, name: p.name }),
    feedMsg(
      "{{founder}} says {{name}} copies their product and claims {{v0}} in damages (a royalty on its revenue). They'd settle for {{v1}}. Defending costs about {{v2}} in lawyers and takes 6–12 months; courts side with the claimant about half the time, and the loser pays the winner's costs (up to a third of the claim). No answer within 30 days and the court rules against you.",
      { founder: f.name, name: p.name, v0: fmt$(claim), v1: fmt$(demand), v2: fmt$(fees) },
    ),
    [
      { label: feedMsg("Settle · {{v0}}", { v0: fmt$(demand) }), action: { t: "suit", id: suit.id, a: "settle" } },
      { label: feedMsg("Defend · {{v0}}", { v0: fmt$(fees) }), action: { t: "suit", id: suit.id, a: "fight" } },
    ],
  );
}

/** Their costs the loser pays: at most a third of the claim (LEC art. 394). */
export const costsCap = (x: Suit) => Math.min(x.fees, Math.round(x.claim / 3));

/** Every euro a case has cost, split into the lines Finance books separately.
 *  Delivering to the log is collecting the charge; the player still should see the whole bill. */
export function suitBreakdown(x: Suit) {
  const defended = x.ends != null;
  const fees = defended ? x.fees : 0;
  const settlement = x.outcome === "settled" ? x.demand : 0;
  const lost = x.outcome === "lost" || x.outcome === "default";
  const damages = lost ? x.claim : 0;
  const costs = lost ? costsCap(x) : 0;
  const awarded = x.outcome === "won" ? costsCap(x) : 0;
  return {
    fees,
    settlement,
    damages,
    costs,
    awarded,
    spent: fees + settlement + damages + costs,
    total: fees + settlement + damages + costs - awarded,
  };
}

/** Find the rival lawsuit behind a ledger charge, so Finance can reopen its report. */
export function suitForTx(s: GameState, t: Tx): Suit | undefined {
  if (t.cat !== "Professional services|IP settlements" && t.cat !== "Professional services|Court costs") return;
  return (s.suits ?? []).find(
    (x) =>
      t.note === `Settlement with ${x.rival}` ||
      t.note === `Defending the case brought by ${x.rival}` ||
      t.note === `Judgement in default for ${x.rival}` ||
      t.note === `Damages and costs to ${x.rival}`,
  );
}

/** Your answer to a lawsuit. */
export function answerSuit(s: GameState, id: string, a: "settle" | "fight"): string {
  const x = (s.suits ?? []).find((y) => y.id === id);
  if (!x || x.done != null || x.ends != null) return "";
  if (a === "settle") {
    spend(s, "Professional services|IP settlements", x.demand, `Settlement with ${x.rival}`);
    x.done = s.day;
    x.outcome = "settled";
    return tr("You settled with {{rival}} for {{v0}}. The case is closed.", { rival: x.rival, v0: fmt$(x.demand) });
  }
  spend(s, "Professional services|Court costs", x.fees, `Defending the case brought by ${x.rival}`);
  x.ends = s.day + rng(s).int(180, 365);
  return tr("Your lawyers are defending the case. A verdict is expected in 6–12 months.");
}

/** Daily: deadlines and verdicts. */
export function suitsTick(s: GameState) {
  for (const x of s.suits ?? []) {
    if (x.done != null) continue;
    if (x.ends == null && s.day >= x.due) {
      spend(s, "Professional services|IP settlements", x.claim + costsCap(x), `Judgement in default for ${x.rival}`);
      x.done = s.day;
      x.outcome = "default";
      feed(
        s,
        "bad",
        feedMsg("You lost {{rival}}'s case by default", { rival: x.rival }),
        feedMsg("Nobody answered the claim, so the court found for them: {{v0}} in damages and costs.", {
          v0: fmt$(x.claim + costsCap(x)),
        }),
      );
    } else if (x.ends != null && s.day >= x.ends) {
      x.done = s.day;
      if (rng(s).chance(0.5)) {
        x.outcome = "lost";
        spend(s, "Professional services|IP settlements", x.claim + costsCap(x), `Damages and costs to ${x.rival}`);
        feed(
          s,
          "bad",
          feedMsg("You lost the case against {{rival}}", { rival: x.rival }),
          feedMsg("The court found for them: {{v0}} in damages and {{v1}} of their costs.", { v0: fmt$(x.claim), v1: fmt$(costsCap(x)) }),
        );
      } else {
        x.outcome = "won";
        earn(s, "Other income|Costs awarded", costsCap(x), `Costs from ${x.rival}`);
        feed(
          s,
          "good",
          feedMsg("You won the case against {{rival}}", { rival: x.rival }),
          feedMsg("The court dismissed the claim, and {{rival}} pays {{v0}} of your costs.", { rival: x.rival, v0: fmt$(costsCap(x)) }),
        );
      }
    }
  }
}

/** [M87/#26] who poaches your people: a rival in one of your markets (prospectors three times as often), if any. */
export function poacher(s: GameState, r: ReturnType<typeof rng>): Rival | null {
  const cats = new Set(s.products.filter((p) => p.stage !== "dev").map((p) => p.cat));
  const list = [...cats].flatMap((c) => rivalsIn(s, c));
  if (!list.length) return null;
  // [#123] a rival with an office in your country recruits there; one without recruits from abroad, less often
  const here = s.company ? hqCountry(s) : "";
  const w = list.map((x) => (founderOf(s, x).style === "prospector" ? 3 : 1) * (rivalOffices(s, x).includes(here) ? 1 : 0.3)),
    tot = w.reduce((a, b) => a + b, 0);
  let u = r.range(0, tot);
  for (let i = 0; i < list.length; i++) if ((u -= w[i]) <= 0) return list[i];
  return list[list.length - 1];
}
