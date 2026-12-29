import { acctTx, routed } from "./accounts";
import { feedMsg } from "../i18n/messages";
import { dateLoc } from "./core";
import { tr } from "../i18n/core";
// [M63] Buy to let. Homes follow the market (INE/MITMA price per m²); tenants arrive and leave as Poisson events,
// a few stop paying; rent income is taxed after the housing-rental reduction (Ley 46/2002, Ley 35/2006 art. 23.2).
import type { GameState } from "./types";
import { dateOf, feed, fmt$, rng, uid, year } from "./core";
import { HOMES } from "./data/life";
import { roomsOf } from "./homes";
import { homeValue } from "./valuation";
import { HOME_CITY, cityById } from "./data/offices";
import { propRules } from "./data/propRules";
import { pushPtx } from "./statement";
import { lenderFor } from "./banks";
import { buyBlock, buyTax } from "./buyRules";
import { annuity, income, mortRate, personal, personalBan, prepay, prepayFee, priceOf, rentOf } from "./life";

export interface Property {
  id: string;
  /** [#270] precomputed OpenStreetMap building id */
  osmId?: string;
  rooms?: number;
  baths?: number;
  type: string;
  area: string;
  value: number;
  paid: number;
  since: number;
  loan: { bal: number; rate: number; pay: number; left: number; months: number /** [#111] the lending bank */; bank?: string } | null;
  tenant: {
    rent: number;
    until: number;
    arrears: number;
    since: number /** [M120] gave notice: moves out on this day */;
    out?: number;
  } | null;
  vacantSince: number;
  /** [M77] price and rent factors from its listing; city, size */
  f?: number;
  fr?: number;
  city?: string;
  m2?: number;
  /** [M99] own drift (log) and the city cycle when bought */ idio?: number;
  cyc0?: number;
  tipDay?: number;
  /** [M120] let (looking for or with a tenant) or kept empty; older saves: let. noRenew: the lease isn't renewed */
  use?: "let" | "empty";
  noRenew?: boolean;
  cond?: number;
}
export const isLet = (p: Property) => (p.use ?? "let") === "let";
/** Banks lend less on a second home: 70% loan-to-value. */
export const LET_LTV = 0.7;
const BUY_COSTS = 0.1,
  MAX_EFFORT = 0.35;
const yf = (s: GameState) => year(s) + (s.day % 365) / 365;
const cpi = (s: GameState) => Math.pow(1.025, yf(s) - 1998);
const m2Of = (type: string) => HOMES.find((h) => h.id === type)!.m2;
/** Market rent for the whole place. */
export const marketRent = (s: GameState, type: string) => rentOf(s, type);
/** [#110] the rules of the country a home stands in */
export const rulesOf = (p: { city?: string }) => propRules(cityById(p.city ?? HOME_CITY).cc);
/** Owner's monthly costs: community or association fees (€25 + €0.25/m², moved to local pay outside Spain), the local
 * property tax (Spain's IBI ≈ 0.4%/yr) and upkeep ≈ 0.5%/yr of value. */
export const ownerCosts = (s: GameState, p: { type: string; value: number; city?: string; m2?: number }) => {
  const cc = cityById(p.city ?? HOME_CITY).cc,
    m2 = p.m2 ?? m2Of(p.type),
    local = cc === "ES" ? 1 : cityById(p.city ?? HOME_CITY).pay / cityById(HOME_CITY).pay;
  return Math.round((25 + 0.25 * m2Of(p.type)) * cpi(s) * local + (rulesOf(p).tax(p.value, m2, year(s)) + p.value * 0.005) / 12);
};
/** Legal minimum lease the tenant can stay for, where the home is (Spain: LAU 29/1994 5 years; Ley 4/2013 3; RDL 7/2019 5). */
export const leaseYears = (s: GameState, p: { city?: string } = {}) => rulesOf(p).lease(year(s));

export const lets = (s: GameState) => (s.props ?? []) as Property[];
export const propEquity = (s: GameState) => lets(s).reduce((a, p) => a + p.value - (p.loan?.bal ?? 0), 0);
/** The bank's test: all mortgage payments under 35% of income, counting 70% of the expected rents. */
export function letLoanFor(s: GameState, type: string, years = 25, down = 1 - LET_LTV, f = 1, fr = 1, city?: string) {
  down = Math.max(1 - LET_LTV, Math.min(1, down));
  const price = Math.round((priceOf(s, type) * f) / 500) * 500,
    loan = Math.round(price * (1 - down)),
    rate = mortRate(s) + 0.003;
  const pay = loan > 0 ? Math.round(annuity(loan, rate, years * 12)) : 0;
  const upfront = Math.round(price * down + price * BUY_COSTS);
  const rents = lets(s).reduce((a, p) => a + (p.tenant ? p.tenant.rent : 0), 0) + marketRent(s, type) * fr;
  const paying = (s.home.loan?.pay ?? 0) + lets(s).reduce((a, p) => a + (p.loan?.pay ?? 0), 0) + pay;
  const cap = (income(s) + 0.7 * rents) * MAX_EFFORT;
  const ok = !loan || paying <= cap;
  const rent = Math.round((marketRent(s, type) * fr) / 5) * 5,
    costs = ownerCosts(s, { type, value: price, city });
  return {
    price,
    loan,
    rate,
    pay,
    upfront,
    years,
    down,
    rent,
    costs,
    gross: (rent * 12) / price,
    cash: rent - costs - pay,
    ok,
    why: ok
      ? ""
      : tr("The bank wants all your mortgages under 35% of income plus 70% of rents: {{v0}} vs {{v1}} a month.", {
          v0: fmt$(paying),
          v1: fmt$(Math.round(cap)),
        }),
  };
}
export function buyToLet(s: GameState, type: string, years = 25, down = 1 - LET_LTV, lid?: string, use: "let" | "empty" = "empty"): string {
  const li = lid ? (s.homeMarket ?? []).find((x) => x.id === lid) : undefined;
  if (lid && !li) return tr("That listing is gone.");
  if (li && !li.sale) return tr("That one is to rent, not for sale.");
  if (li) type = li.type;
  const h = HOMES.find((x) => x.id === type);
  if (!h?.buy) return tr("You can't buy that.");
  const m = letLoanFor(s, type, years, down, li?.f ?? 1, li?.fr ?? 1);
  // [#96] rules for foreign buyers there
  const city0 = li?.city ?? s.home.city ?? HOME_CITY,
    blk = buyBlock(s, city0, type);
  if (blk) return blk;
  const ftax = buyTax(s, city0, type, m.price);
  if (m.loan > 0 && personalBan(s)) return personalBan(s);
  if (!m.ok) return m.why;
  if (s.savings < m.upfront + ftax)
    return tr("You need {{v0}}: {{v1}}% down plus ≈10% taxes and notary. You have {{v2}}.", {
      v0: fmt$(m.upfront + ftax),
      v1: Math.round(m.down * 100),
      v2: fmt$(s.savings),
    });
  if (ftax) personal(s, -ftax, "Foreign buyer tax");
  s.props = lets(s);
  const rb = roomsOf(type, li?.m2 ?? m2Of(type));
  const p: Property = {
    id: uid(s, "pr"),
    osmId: li?.osmId,
    rooms: rb.rooms,
    baths: rb.baths,
    type,
    area: li?.area ?? "the city",
    city: li?.city,
    m2: li?.m2,
    f: li?.f,
    fr: li?.fr,
    cond: li?.cond,
    use,
    value: m.price,
    paid: m.price,
    since: s.day,
    loan: m.loan
      ? {
          bal: m.loan,
          rate: m.rate,
          pay: m.pay,
          left: years * 12,
          months: years * 12,
          bank: lenderFor(s, cityById(li?.city ?? HOME_CITY).cc),
        }
      : null,
    tenant: null,
    vacantSince: s.day,
  };
  s.props.push(p);
  if (li) s.homeMarket = (s.homeMarket ?? []).filter((x) => x !== li);
  personal(s, -m.upfront, `Bought ${label(p)}${m.loan ? ` (${fmt$(m.loan)} mortgage)` : ""}`);
  return use === "let"
    ? tr("It's yours. Finding a tenant usually takes a few weeks.")
    : tr("It's yours. Let it, move in, or keep it empty: Personal → Homes.");
}
export const label = (p: Property) => {
  const base = HOMES.find((h) => h.id === p.type)?.l.split(",")[0] ?? "flat",
    home = tr(base).toLowerCase();
  if (!p.m2 || p.type === "room") return tr("{{home}} in {{area}}", { home, area: tr(p.area) });
  const rb = roomsOf(p.type, p.m2),
    rooms = p.rooms ?? rb.rooms,
    baths = p.baths ?? rb.baths;
  return tr("{{home}} · {{rooms}} rooms · {{baths}} baths · {{m2}} m² in {{area}}", {
    home,
    rooms,
    baths,
    m2: p.m2,
    area: tr(p.area),
  });
};
/** What selling a property brings: price less ≈3% costs, less the mortgage and 19% tax on the gain. */
export function letSale(p: Property) {
  const gross = Math.round(p.value * 0.97),
    gain = Math.max(0, gross - p.paid * (1 + BUY_COSTS)),
    cgt = Math.round(gain * 0.19);
  return { gross, cgt, net: gross - (p.loan?.bal ?? 0) - cgt };
}
export function sellLet(s: GameState, id: string): string {
  const p = lets(s).find((x) => x.id === id);
  if (!p) return "";
  const { gross, cgt, net } = letSale(p);
  s.props = lets(s).filter((x) => x !== p);
  personal(s, net, `Sold ${label(p)}${cgt ? ` (${fmt$(cgt)} capital gains tax)` : ""}`);
  return tr("Sold for {{v0}} after fees{{v1}}{{v2}}: {{v3}} to you.", {
    v0: fmt$(gross),
    v1: p.loan ? tr(", mortgage repaid") : "",
    v2: cgt ? tr(", {{v0}} tax on the gain", { v0: fmt$(cgt) }) : "",
    v3: fmt$(net),
  });
}
/** Monthly result of one property (rent − costs − mortgage − tax), what lands in your account. */
export function propMonth(s: GameState, p: Property) {
  const rent = p.tenant && !p.tenant.arrears ? p.tenant.rent : 0,
    costs = ownerCosts(s, p);
  const interest = p.loan ? (p.loan.bal * p.loan.rate) / 12 : 0;
  const tax = Math.round(rulesOf(p).rentTax(rent, rent - costs - interest, year(s), p.value - (p.loan?.bal ?? 0)));
  return { rent, costs, pay: p.loan?.pay ?? 0, tax, net: rent - costs - (p.loan?.pay ?? 0) - tax };
}
export function propertyTick(s: GameState) {
  if (!lets(s).length) return;
  const r = rng(s),
    first = dateOf(s).getDate() === 1;
  for (const p of lets(s)) {
    p.value = homeValue(s, p, p.tenant).value;
    const t = p.tenant;
    if (!t && !isLet(p)) {
      /* kept empty */
    } else if (!t) {
      // a tenant every ~25 days on average (Poisson), faster when rents are low relative to the market
      if (r.chance(1 / 25)) {
        const rent = Math.round((marketRent(s, p.type) * (p.fr ?? 1) * r.lognormal(1, 0.06)) / 5) * 5;
        p.tenant = { rent, until: s.day + 365 * leaseYears(s, p), arrears: 0, since: s.day };
        feed(
          s,
          "good",
          feedMsg("New tenant in your {{v0}}", { v0: label(p) }),
          feedMsg("{{v0}} a month, after {{v1}} days empty. They can stay up to {{v2}} years.", {
            v0: fmt$(rent),
            v1: s.day - p.vacantSince,
            v2: leaseYears(s, p),
          }),
        );
      }
    } else {
      // tenants leave ≈ every 3 years on average; ≈2%/yr stop paying (impago) for a few months.
      // [M120] LAU 29/1994 art. 11 (2013 text): a tenant may leave only after 6 months, giving 30 days' notice
      if (t.out != null) {
        if (s.day >= t.out && !t.arrears) {
          p.tenant = null;
          p.vacantSince = s.day;
          if (p.noRenew) {
            p.use = "empty";
            p.noRenew = false;
          }
          feed(
            s,
            "",
            feedMsg("Your tenant in {{area}} moved out", { area: p.area }),
            feedMsg("The {{v0}} is empty after {{v1}} months. Finding the next tenant usually takes 3–5 weeks.", {
              v0: label(p),
              v1: Math.round((s.day - t.since) / 30),
            }),
          );
        }
      } else if (s.day - t.since >= 180 && (s.day >= t.until ? r.chance(0.5) : r.chance(1 / (3 * 365)))) {
        t.out = s.day + 30;
        feed(
          s,
          "",
          feedMsg("Your tenant in {{area}} gave notice", { area: p.area }),
          feedMsg("They move out in 30 days, after {{v0}} months. The rent keeps coming until then.", {
            v0: Math.round((s.day - t.since) / 30),
          }),
        );
      }
      if (p.tenant && !t.arrears && r.chance(0.02 / 365)) {
        t.arrears = r.int(3, 9);
        feed(
          s,
          "bad",
          feedMsg("Your tenant in {{area}} stopped paying", { area: p.area }),
          feedMsg("Eviction takes months. Expect about {{arrears}} months without rent.", { arrears: t.arrears }),
        );
      }
      if (p.tenant && s.day >= t.until - 30 && t.out == null && p.noRenew) {
        t.out = Math.max(s.day, t.until);
        feed(
          s,
          "",
          feedMsg("Your tenant in {{area}} is moving out", { area: p.area }),
          feedMsg("You didn't renew the lease: they leave on {{v0}}.", {
            v0: dateOf(s, t.out).toLocaleDateString(dateLoc(), { day: "numeric", month: "short", year: "numeric" }),
          }),
        );
      }
      if (p.tenant && s.day >= t.until && t.out == null) {
        t.until = s.day + 365;
        t.rent = Math.max(t.rent, Math.round((marketRent(s, p.type) * (p.fr ?? 1)) / 5) * 5);
      }
    }
    if (first && s.day > 0) {
      const m = propMonth(s, p);
      if (p.tenant?.arrears) {
        p.tenant.arrears--;
        if (!p.tenant.arrears) {
          p.tenant = null;
          p.vacantSince = s.day;
          feed(
            s,
            "",
            feedMsg("{{area}}: the eviction went through", { area: p.area }),
            feedMsg("The flat is empty again. The unpaid rent is gone."),
          );
        }
      }
      if (p.loan) {
        const L = p.loan,
          i = (L.bal * L.rate) / 12;
        L.left--;
        L.bal = L.left <= 0 ? 0 : Math.max(0, L.bal - (L.pay - i));
        if (L.bal <= 0) {
          p.loan = null;
          feed(
            s,
            "good",
            feedMsg("{{area}}: mortgage paid off", { area: p.area }),
            feedMsg("Every euro of rent is yours now (after costs and tax)."),
          );
        }
      }
      // [#113] like a real statement: the tenant's rent in, then each charge on its own line
      const home = label(p);
      for (const [k, v] of [
        ["rent", m.rent],
        ["pcost", -m.costs],
        ["pmort", -m.pay],
        ["ptax", -m.tax],
      ] as const)
        if (v) {
          // [#118] the account you chose for this home, unless it can't cover a charge
          const A = routed(s, p.id);
          if (A && (v > 0 || A.bal >= -v)) acctTx(s, A, v, home, k);
          else {
            s.savings += v;
            pushPtx(s, { day: s.day, amt: v, note: home, k });
          }
        }
    }
  }
}

/** [#114] a lease set under another country's rules (before #110): cut back to the length the home's country allows,
 * renewed in steps of it since the tenant moved in */
export function fixLeases(s: GameState) {
  for (const p of lets(s)) {
    const t = p.tenant;
    if (!t || !p.city) continue;
    const step = 365 * rulesOf(p).lease(year(s, t.since));
    if (t.until - t.since <= step + 5) continue;
    t.until = t.since + step * Math.max(1, Math.ceil((s.day - t.since) / step));
  }
}
/** [#114] what it costs to end a lease early by agreement: by analogy with the compensation a tenant owes for leaving
 * early (LAU art. 11: one month's rent per year left), one month's rent per year left, at least two */
export const buyoutCost = (s: GameState, p: Property) =>
  p.tenant ? p.tenant.rent * Math.max(2, Math.ceil((p.tenant.until - s.day) / 365)) : 0;
export function endLeaseEarly(s: GameState, id: string): string {
  const p = lets(s).find((x) => x.id === id),
    t = p?.tenant;
  if (!p || !t) return "";
  if (t.out != null) return tr("They're already moving out.");
  const cost = buyoutCost(s, p);
  if (s.savings < cost)
    return tr("The tenant wants {{v0}} to leave early; your account has {{v1}}.", { v0: fmt$(cost), v1: fmt$(s.savings) });
  personal(s, -cost, `Paid the tenant to leave the ${label(p)}`);
  t.out = s.day + 30;
  p.noRenew = true;
  return tr("Agreed: you paid {{v0}} and they move out in 30 days. Then you can move in.", { v0: fmt$(cost) });
}

// ---------- [M120] your portfolio: like offices, you buy, then choose what each home is for ----------
/** Start letting a home you own: it goes on the market, and a tenant usually comes within weeks. */
export function letProp(s: GameState, id: string): string {
  const p = lets(s).find((x) => x.id === id);
  if (!p) return "";
  if (isLet(p) && !p.noRenew) return tr("It's already let.");
  p.use = "let";
  p.noRenew = false;
  if (!p.tenant) p.vacantSince = s.day;
  return p.tenant
    ? tr("The lease will be renewed.")
    : tr("Your {{v0}} is on the rental market. A tenant usually comes within a few weeks.", { v0: label(p) });
}
/** Stop letting: an empty home comes off the market now; a tenant stays to the end of their lease (LAU 29/1994 arts. 9–10:
 * the landlord can't end a lease early), and it's not renewed. */
export function stopLetting(s: GameState, id: string): string {
  const p = lets(s).find((x) => x.id === id);
  if (!p) return "";
  if (!p.tenant) {
    p.use = "empty";
    return tr("Off the rental market. It stays empty: you still pay its costs.");
  }
  p.noRenew = true;
  return tr("The tenant can stay until their lease ends ({{v0}}): Spanish law doesn't let you end it early. It won't be renewed.", {
    v0: dateOf(s, p.tenant.until).toLocaleDateString(dateLoc(), { month: "short", year: "numeric" }),
  });
}
/** Pay off a property's mortgage from your account (0.25% early-repayment fee). */
export function payPropLoan(s: GameState, id: string, amt?: number, mode: "pay" | "term" = "term"): string {
  const p = lets(s).find((x) => x.id === id),
    L = p?.loan;
  if (!p || !L) return "";
  // [#111] part or all of it, with the early-repayment fee of the country the home is in
  const part = Math.min(L.bal, Math.max(0, Math.round(amt ?? L.bal))),
    fee = Math.round(part * prepayFee(s, L, cityById(p.city ?? HOME_CITY).cc));
  if (part <= 0) return "";
  if (s.savings < part + fee)
    return tr("You need {{v0}} in your account (including a {{v1}} fee).", { v0: fmt$(part + fee), v1: fmt$(fee) });
  personal(s, -(part + fee), `Early repayment on the mortgage on your ${label(p)}`);
  const msg = prepay(L, part, fee, mode);
  if (L.bal <= 1) p.loan = null;
  return msg;
}
