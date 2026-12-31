import { tr } from "../i18n/core";
// [M63] Buy to let. Homes follow the market (INE/MITMA price per m²); tenants arrive and leave as Poisson events,
// a few stop paying; rent income is taxed after the housing-rental reduction (Ley 46/2002, Ley 35/2006 art. 23.2).
import type { GameState } from "./types";
import { fmt$, year } from "./core";
import { HOMES } from "./data/life";
import { roomsOf } from "./homes";
import { HOME_CITY, cityById } from "./data/offices";
import { propRules } from "./data/propRules";
import { annuity, income, mortRate, priceOf, rentOf } from "./life";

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
export const label = (p: Property) => {
  const base = HOMES.find((h) => h.id === p.type)?.l.split(",")[0] ?? "flat",
    home = base.toLowerCase();
  if (!p.m2 || p.type === "room") return `${home} in ${p.area}`;
  const rb = roomsOf(p.type, p.m2),
    rooms = p.rooms ?? rb.rooms,
    baths = p.baths ?? rb.baths;
  return `${home} · ${rooms} rooms · ${baths} baths · ${p.m2} m² in ${p.area}`;
};
/** Monthly result of one property (rent − costs − mortgage − tax), what lands in your account. */
export function propMonth(s: GameState, p: Property) {
  const rent = p.tenant && !p.tenant.arrears ? p.tenant.rent : 0,
    costs = ownerCosts(s, p);
  const interest = p.loan ? (p.loan.bal * p.loan.rate) / 12 : 0;
  const tax = Math.round(rulesOf(p).rentTax(rent, rent - costs - interest, year(s), p.value - (p.loan?.bal ?? 0)));
  return { rent, costs, pay: p.loan?.pay ?? 0, tax, net: rent - costs - (p.loan?.pay ?? 0) - tax };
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
