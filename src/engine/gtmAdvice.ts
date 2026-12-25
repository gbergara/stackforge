// [#226] Who to hire next for a product's growth: another marketer, another salesperson, or support first.
// Each option is valued the same way, as the monthly revenue it adds six months from now, from the game's own
// response curves (ADBUDG for marketing reach and sales conversion, Bass for arrivals, the deal rate, Erlang-A
// square-root staffing for support), and set against what the hire costs: the marginal revenue product of labour
// (hire while it exceeds the wage, and put the next hire where it is largest: the equimarginal principle).
import { tr } from "../i18n/core";
import { dateOf, fmt$, numLoc, year } from "./core";
import { CATS } from "./data/categories";
import { ssRate } from "./data/countries";
import { roleOf } from "./data/people";
import { hashGauss, leaderSkill } from "./exec";
import { advisor } from "./advice";
import { jobMarket } from "./hiring";
import { SUPPORT_MU, sqrtStaffing } from "./leadership";
import { hqCountry } from "./ledger";
import { adbudg } from "./models";
import { canPay, ticketRate } from "./products";
import type { GameState, Person, Product } from "./types";
import { peopleOn } from "./work";

export const GTM_HORIZON = 6; // months
export type GtmRole = "marketer" | "sales" | "support";
export interface GtmOption {
  role: GtmRole;
  /** monthly revenue it adds after GTM_HORIZON months, € */
  gain: number;
  /** extra users a month (marketing), or seats a month from deals (sales) */
  users: number;
  /** what the hire costs a month: market pay plus employer social security, € */
  cost: number;
}
export interface GtmAdvice {
  /** who reads the numbers: your marketing lead, else you */
  by: Person | null;
  you: boolean;
  skill: number;
  opts: GtmOption[];
  pick: GtmRole | null;
  why: string;
}

const pMulOf = (m: number) => 1 + adbudg(m, 0, 4, 1.4, 0.6);
const convOf = (sa: number, b2b: boolean) => 1 + adbudg(sa, 0, b2b ? 1.5 : 0.4, 1.2, 0.8);
const dealRate = (sa: number, R: number, b2b: boolean) => 30 * Math.min(0.5, (b2b ? 0.12 : 0.06) * sa * (R / 4));

/** One person's daily effort in a department on this product: today's average per person, else a full-time 0.8. */
function perHead(s: GameState, p: Product, d: string, total: number) {
  const n = new Set(
    peopleOn(s, { kind: "product", id: p.id })
      .filter((x) => roleOf(x.p.role).d === d)
      .map((x) => x.p.id),
  ).size;
  return n && total > 0 ? Math.max(0.3, total / n) : 0.8;
}

export function gtmAdvice(s: GameState, p: Product): GtmAdvice | null {
  if (p.stage === "dev") return null;
  const cat = CATS[p.cat],
    b2b = !!cat.b2b,
    R = p.rating || 3;
  const m = p.gtmAvg?.marketing ?? p.gtm.marketing,
    sa = p.gtmAvg?.sales ?? p.gtm.sales;
  const churn = Math.min(0.9, Math.max(0.005, cat.churn * (p.fx.churn || 1))),
    kept = (1 - Math.pow(1 - churn, GTM_HORIZON)) / churn; // users added each month, still there after the horizon
  const arpu = p.users > 0 ? p.mrr / p.users : 0;
  // [M118] the same reader as the market advice: your marketing lead, else you, seeing each estimate through
  // multiplicative noise σ = 0.8·(1 − skill/100), fixed per product and month
  const rd = advisor(s),
    me = s.people.find((x) => x.founder) ?? null,
    by = rd?.p ?? me,
    k = rd?.skill ?? (me ? leaderSkill(me) : 50),
    mo = `${dateOf(s).getFullYear()}-${dateOf(s).getMonth()}`,
    see = (key: string, v: number) => v * Math.exp(0.8 * (1 - k / 100) * hashGauss(`${mo}:${p.id}:gtm:${key}`));
  const cost = (role: string) => Math.round(jobMarket(s, { lvl: 2, remote: "hybrid", role }) * (1 + ssRate(hqCountry(s), year(s))));

  // marketing: more Bass innovators, kept for the horizon, at today's revenue per user
  const em = perHead(s, p, "marketing", p.gtm.marketing),
    inn = p.fx.why?.inn ?? 0,
    moreUsers = inn * (pMulOf(m + em) / pMulOf(m) - 1);
  const mkt: GtmOption = {
    role: "marketer",
    gain: Math.round(see("mkt", moreUsers * kept * arpu)),
    users: Math.round(see("mkt", moreUsers)),
    cost: cost("marketer"),
  };

  // sales: a higher paid conversion on today's customers, and more deals (seats for business products, sponsorships otherwise)
  const es = perHead(s, p, "sales", p.gtm.sales),
    convGain = p.model === "ads" ? 0 : p.paying * p.price * (convOf(sa + es, b2b) / convOf(sa, b2b) - 1),
    moreDeals = (dealRate(sa + es, R, b2b) - dealRate(sa, R, b2b)) * (b2b ? canPay(p) : 1),
    dealGain = b2b ? moreDeals * 25 * p.price * 0.8 * kept : moreDeals * 1500 * (1 + p.users / 50000);
  const sales: GtmOption = {
    role: "sales",
    gain: Math.round(see("sales", convGain + dealGain)),
    users: b2b ? Math.round(see("sales", moreDeals * 25)) : 0,
    cost: cost("sales"),
  };

  // support: square-root staffing against who answers tickets today
  const need = sqrtStaffing((ticketRate(p) * 7) / 5, SUPPORT_MU),
    sup = new Set(
      peopleOn(s, { kind: "product", id: p.id })
        .filter((x) => roleOf(x.p.role).d === "support")
        .map((x) => x.p.id),
    ).size,
    wait = p.fx.backlog / Math.max(0.1, ticketRate(p));
  const support: GtmOption = { role: "support", gain: 0, users: 0, cost: cost("support") };

  const opts = [mkt, sales, support];
  let pick: GtmRole | null, why: string;
  if (ticketRate(p) > 0.8 && need > sup + 0.4 && (wait > 1 || churn > cat.churn * 1.1)) {
    pick = "support";
    why = tr(
      "Support first: customers wait {{wait}} days and leave faster for it. {{need}} people would keep up with the tickets; {{have}} answer them now. New users would leave as fast as they come.",
      { wait: wait.toFixed(1), need: need.toFixed(1), have: sup },
    );
  } else {
    const best = mkt.gain - mkt.cost >= sales.gain - sales.cost ? mkt : sales,
      other = best === mkt ? sales : mkt;
    if (best.gain <= best.cost) {
      pick = null;
      why = tr(
        "Neither pays for itself yet: six months on, another marketer would bring about {{mkt}} a month and another salesperson {{sales}}, against about {{cost}} a month in pay. Grow the product first (features, rating, price).",
        { mkt: fmt$(mkt.gain), sales: fmt$(sales.gain), cost: fmt$(best.cost) },
      );
    } else {
      pick = best.role;
      why =
        best === mkt
          ? tr(
              "Another marketer: about {{users}} more users a month, worth about {{gain}} a month in six months, for {{cost}} a month. Another salesperson would add about {{other}}.",
              { users: mkt.users.toLocaleString(numLoc()), gain: fmt$(mkt.gain), cost: fmt$(mkt.cost), other: fmt$(other.gain) },
            )
          : tr(
              "Another salesperson: about {{gain}} a month more in six months (more customers paying, more deals), for {{cost}} a month. Another marketer would add about {{other}}.",
              { gain: fmt$(sales.gain), cost: fmt$(sales.cost), other: fmt$(other.gain) },
            );
    }
  }
  if (pick !== "support" && (p.fx.why?.M ?? Infinity) <= p.users)
    why +=
      " " +
      tr(
        "{{name}} already has more users than its share of the market (about {{m}}): marketing can't find new ones until you win share (rating, price, features) or the market grows.",
        {
          name: p.name,
          m: Math.round(p.fx.why!.M).toLocaleString(numLoc()),
        },
      );
  return { by, you: !rd || rd.p.founder === true, skill: k, opts, pick, why };
}
