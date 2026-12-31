import { kidsCost, partnerShare } from "./family";
import { netMonthly } from "./pit";
import { lenderOf } from "./banks";
import { propRules } from "./data/propRules";
import { dateLoc } from "./core";
import { tr } from "../i18n/core";
// [M56] Your private finances: a personal account, a home to rent or buy, a car.
import { dateOf } from "./core";
import type { GameState } from "./types";
import { fmt$, year } from "./core";
import { homeCc, priceLevel } from "./data/offices";
import { pushPtx } from "./statement";
import { HOMES, CARS, RENT_M2, PRICE_M2, MORT_RATE, interp, carById } from "./data/life";

const yf = (s: GameState) => year(s) + (s.day % 365) / 365;
export const cpi = (s: GameState) => Math.pow(1.025, yf(s) - 1998);
/** Food, transport-free day to day, phone, clothes, going out: a single adult in Spain spent ≈ €470/month outside housing in 1998
 * (INE, Encuesta de Presupuestos Familiares), ≈ €330 of it on these; at your parents' you chip in and go out: ≈ €150. CPI ≈ 2.5%/yr. */
export const dailyLiving = (s: GameState) => Math.round(((isParents(s) ? 150 : 330) * cpi(s) * priceLevel(s)) / 10) * 10;
/** Electricity, water, gas and the phone line: ≈ €40 + €0.4/m², split with flatmates in a shared flat; included at your parents'. */
export const utilities = (s: GameState) => {
  const h = HOMES.find((x) => x.id === s.home.id)!;
  return h.parents ? 0 : Math.round(((40 + 0.4 * (s.home.m2 ?? h.m2)) * (h.share ?? 1) * cpi(s) * priceLevel(s)) / 5) * 5;
};
/** [M132] The bank's arranged overdraft: about a month of your income (a salary or your pay from the company),
 * at least €600 in 1998 money. Spanish banks size "descubiertos" this way; their cost is capped by Ley 16/2011, art. 20.4. */
export function odLimit(s: GameState) {
  const pay = s.employment ? netPay(s.employment.salary, s) : s.company ? (s.people.find((p) => p.founder)?.salary ?? 0) : 0;
  return Math.round(Math.max(600 * cpi(s), pay) / 50) * 50;
}
/** [M132] Below the limit, step by step: refused payments → debt collection (30 days) → personal insolvency (180 days).
 * Insolvency follows Spain's "second chance" law (Ley 25/2015, now TRLC 2020 arts. 486–502): the debt becomes a
 * five-year payment plan with no interest, taken from what you earn each month, and banks won't lend until it's paid. */
export const DEBT_STEPS = { collect: 30, insolvent: 180, planMonths: 60, fee: 40 } as const;
/** [M132] Anyone with a refused payment, a debt collector or an insolvency plan can't get a mortgage or a personal loan. */
export const personalBan = (s: GameState) =>
  s.pdebt && s.pdebt.step >= 1
    ? s.pdebt.plan
      ? "You're in a personal insolvency plan: no bank will lend to you until it's finished."
      : "You're on the debtors' list: no bank will lend to you until your overdraft is paid."
    : "";
/** [M129] Yearly interest on a negative personal balance. */
export const OVERDRAFT = 0.2;
export const baseLiving = (s: GameState) => dailyLiving(s) + utilities(s);
export function netPay(gross: number, s?: GameState): number {
  return netMonthly(s ? homeCc(s) : "ES", s ? year(s) : 2024, gross);
}
const isParents = (s: GameState) => !!HOMES.find((h) => h.id === s.home.id)?.parents;
export const rentOf = (s: GameState, id: string) => {
  const h = HOMES.find((x) => x.id === id)!;
  if (h.parents) return 0;
  return Math.round((h.m2 * interp(RENT_M2, yf(s)) * (h.share ?? 1)) / 5) * 5;
};
export const priceOf = (s: GameState, id: string) => {
  const h = HOMES.find((x) => x.id === id)!;
  return Math.round((h.m2 * interp(PRICE_M2, yf(s))) / 500) * 500;
};
export const mortRate = (s: GameState) => interp(MORT_RATE, yf(s)) / 100;
/** Annuity payment: P · r / (1 − (1 + r)^−n), monthly. */
export const annuity = (P: number, yearly: number, months: number) => {
  const r = yearly / 12;
  return r ? (P * r) / (1 - Math.pow(1 + r, -months)) : P / months;
};
export const LTV = 0.8,
  BUY_COSTS = 0.1,
  MAX_EFFORT = 0.35;

/** Monthly money in: your company pay plus any salary from a job. */
export const income = (s: GameState) =>
  (s.company ? (s.people.find((p) => p.founder)?.salary ?? 0) : 0) + (s.employment ? netPay(s.employment.salary, s) : 0);
/** Days until the 1st of next month (payday), and its date. */
export function nextPayday(s: GameState) {
  const d = dateOf(s),
    next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const days = Math.round((next.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  return { days, label: next.toLocaleDateString(dateLoc(), { day: "numeric", month: "short", year: "numeric" }) };
}
/** How Spanish job offers are stated: gross a year, with roughly what lands in your account each month. */
export const salaryStr = (monthly: number, s?: GameState) =>
  `${fmt$(monthly * 12)} gross a year (≈ ${fmt$(netPay(monthly, s))} net a month)`;
/** A movement in your personal account. */
export function personal(s: GameState, amt: number, note: string) {
  s.savings += amt;
  pushPtx(s, { day: s.day, amt, note });
}
/** Saves from a short-lived version could own a shared flat: its two flatmates still pay you. */
export const lodgers = (s: GameState) => (s.home.own && s.home.id === "room" ? 2 * rentOf(s, "room") : 0);
/** Rent of the place you live in: the market rent for its type × its own size, area and condition. */
export const homeRent = (s: GameState) => Math.round((rentOf(s, s.home.id) * (s.home.fr ?? 1)) / 5) * 5;
export const housingCost = (s: GameState) =>
  s.home.own ? (s.home.loan?.pay ?? 0) + Math.round((s.home.value * 0.004) / 12) - lodgers(s) : homeRent(s);
/** Fuel or charging, insurance, tax and upkeep. */
export const carCost = (s: GameState) => {
  const c = s.car && carById(s.car.id);
  return c
    ? Math.round((c.ev ? 70 : 140) * Math.pow(1.02, yf(s) - 1998) + c.price * 0.002)
    : Math.round(30 * Math.pow(1.025, yf(s) - 1998));
};
export const outgoings = (s: GameState) => baseLiving(s) + housingCost(s) + carCost(s) + kidsCost(s) - partnerShare(s, housingCost(s)); // [#30]
/** Cars lose about 15% of their value a year (declining balance). */
export const carValue = (s: GameState) => (s.car ? Math.round(s.car.price * Math.pow(0.85, (s.day - s.car.day) / 365)) : 0);
export const homeEquity = (s: GameState) => (s.home.own ? Math.round(s.home.value - (s.home.loan?.bal ?? 0)) : 0);
export const lifeMorale = (s: GameState) =>
  (HOMES.find((h) => h.id === s.home.id)?.mor ?? 0) +
  (s.home.cond != null ? Math.round((s.home.cond - 60) / 20) : 0) +
  (s.car ? (carById(s.car.id)?.mor ?? 0) : 0) +
  (s.home.own ? 1 : 0);

export const TERMS = [10, 15, 20, 25, 30];
/** down = share of the price you pay yourself: at least 1 − LTV (20%), up to 100% (cash, no mortgage). */
export function mortgageFor(s: GameState, id: string, years = 30, down = 1 - LTV, f = 1) {
  down = Math.max(1 - LTV, Math.min(1, down));
  const price = Math.round((priceOf(s, id) * f) / 500) * 500,
    loan = Math.round(price * (1 - down)),
    rate = mortRate(s);
  const pay = loan > 0 ? Math.round(annuity(loan, rate, years * 12)) : 0;
  const interest = Math.round(pay * years * 12 - loan);
  const upfront = Math.round(price * down + price * BUY_COSTS);
  const ok = pay <= income(s) * MAX_EFFORT;
  return {
    price,
    loan,
    rate,
    pay,
    upfront,
    ok,
    years,
    interest,
    down,
    why: ok
      ? ""
      : tr("The bank wants the payment under 35% of your income: {{v0}} vs {{v1}}.", {
          v0: fmt$(pay),
          v1: fmt$(Math.round(income(s) * MAX_EFFORT)),
        }),
  };
}

/** Keeping your current home to let: the bank counts both mortgages against income plus 70% of the rent it will bring. */
export function keepTest(s: GameState, newPay: number) {
  const rent = homeRent(s),
    lets0 = (s.props ?? []).reduce((a, p) => a + (p.tenant?.rent ?? 0), 0);
  const paying = newPay + (s.home.loan?.pay ?? 0) + (s.props ?? []).reduce((a, p) => a + (p.loan?.pay ?? 0), 0);
  const cap = (income(s) + 0.7 * (rent + lets0)) * MAX_EFFORT;
  return {
    ok: paying <= cap,
    why: tr("Keeping it, the bank counts both mortgages: {{v0}} a month vs {{v1}} allowed (35% of income plus 70% of rents).", {
      v0: fmt$(paying),
      v1: fmt$(Math.round(cap)),
    }),
  };
}

/** [M120] Move into a home you own. Your current home: if you own it, it joins your properties (empty, for you to let or
 * sell); if you rent, the lease ends. Movers paid; no agency, no notary. A tenant must be gone first. */
/** The removal van: €400 in 1998, +2.5% a year (inflation) */
export const moversCost = (s: GameState) => Math.round(400 * Math.pow(1.025, yf(s) - 1998));
/** [#111] the early-repayment fee, as a share of what you repay: under the law of the lender's country (#115) */
export const prepayFee = (s: GameState, L: { left: number; months: number; rate?: number; bank?: string }, cc: string) =>
  propRules(lenderOf(s, L, cc).cc).prepay(yf(s), L.months - L.left, L.rate);
export const carsNow = (s: GameState) => CARS.filter((c) => year(s) >= c.from && year(s) <= c.to);
