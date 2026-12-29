import { acctFlow, acctTx, routed } from "./accounts";
import { kidsCost, partnerShare } from "./family";
import { netMonthly, personalTax } from "./pit";
import { feedMsg } from "../i18n/messages";
import { lenderFor, lenderOf, odRate } from "./banks";
import { propRules } from "./data/propRules";
import { dateLoc } from "./core";
import { tr } from "../i18n/core";
// [M56] Your private finances: a personal account, a home to rent or buy, a car.
import { dateOf } from "./core";
import type { GameState } from "./types";
import { feed, fmt$, uid, year } from "./core";
import { jobHolidays } from "./vacation";
import { letSale, lets, propertyTick, sellLet } from "./property";
import { investIndex, type ExId } from "./market";
import { afterMove, homeMarketTick } from "./homes";
import { homeValue } from "./valuation";
import { cycle } from "./offices";
import { HOME_CITY, cityById, homeCc, priceLevel } from "./data/offices";
import { moveBlock } from "./residence";
import { pushPtx, stmtAdd } from "./statement";
import { buyBlock, buyTax } from "./buyRules";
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
function debtDay(s: GameState) {
  const d = s.pdebt;
  if (d?.plan) {
    // [#194] no overdraft during the plan: 30 days below zero, or three instalments short, and the court revokes it
    // (TRLC art. 499: revocation when the debtor doesn't keep to the plan); the whole remaining debt comes back
    if (s.savings < 0) d.plan.neg ??= s.day;
    else d.plan.neg = undefined;
    if ((d.plan.neg != null && s.day - d.plan.neg >= DEBT_STEPS.collect) || (d.plan.missed ?? 0) >= 3) {
      const left = d.plan.left;
      s.savings -= left;
      s.pdebt = { since: s.day, step: 1 };
      feed(
        s,
        "bad",
        feedMsg("The court revoked your payment plan"),
        feedMsg("You didn't keep to it: the {{v0}} still owed is due again, and a debt collector is chasing you.", { v0: fmt$(left) }),
      );
      s.people[0].morale = Math.max(0, s.people[0].morale - 12);
      return;
    }
    // the plan: a monthly instalment on the 1st, from money you have; what's left is written off at the end (exoneración del pasivo)
    if (dateOf(s).getDate() === 1) {
      const due = Math.min(d.plan.left, d.plan.monthly),
        pay = Math.min(due, Math.max(0, s.savings));
      if (pay < due - 0.5) d.plan.missed = (d.plan.missed ?? 0) + 1;
      s.savings -= pay;
      d.plan.left -= pay;
      d.plan.months--;
      if (d.plan.left <= 0.5 || d.plan.months <= 0) {
        const off = Math.max(0, d.plan.left);
        feed(
          s,
          "good",
          feedMsg("Your payment plan is finished"),
          feedMsg("{{v0}}You start again with a clean record. Banks will lend to you again.", {
            v0: off > 1 ? feedMsg("The court wrote off the last {{v0}}. ", { v0: fmt$(off) }) : "",
          }),
        );
        s.pdebt = undefined;
      }
    }
    return;
  }
  const L = odLimit(s);
  if (s.savings >= -L) {
    if (d) {
      feed(s, "good", feedMsg("Your account is back within its limit"), feedMsg("The bank stops chasing you."));
      s.pdebt = undefined;
    }
    return;
  }
  if (!d) {
    s.pdebt = { since: s.day, step: 0 };
    feed(
      s,
      "bad",
      feedMsg("Your bank refused a payment"),
      feedMsg(
        "You're {{v0}} past your {{v1}} overdraft limit. Card payments and direct debits bounce from now on. Get back within the limit in {{collect}} days, or the bank passes the debt to a collection agency.",
        { v0: fmt$(-s.savings - L), v1: fmt$(L), collect: DEBT_STEPS.collect },
      ),
    );
    s.people[0].morale = Math.max(0, s.people[0].morale - 5);
    return;
  }
  const age = s.day - d.since;
  if (d.step === 0 && age >= DEBT_STEPS.collect) {
    d.step = 1;
    s.savings -= DEBT_STEPS.fee * cpi(s);
    feed(
      s,
      "bad",
      feedMsg("A debt collector is chasing you"),
      feedMsg(
        "Your bank sold the overdraft to a collection agency, and you're on the debtors' list (ASNEF): no mortgage or loan until it's paid. They add their fees. If it's still unpaid by day {{insolvent}}, you'll have to declare personal insolvency.",
        { insolvent: DEBT_STEPS.insolvent },
      ),
    );
    s.people[0].morale = Math.max(0, s.people[0].morale - 8);
  } else if (d.step === 1 && age >= DEBT_STEPS.insolvent) {
    // [#194, #215] before insolvency, the creditor's court order sells only enough of what you own beyond your home to
    // pay the debt (LEC art. 584: nothing worth far more than the debt; art. 592: money and funds first, property last)
    const before = s.savings;
    seizeFor(s);
    const raised = Math.round(s.savings - before);
    if (s.savings >= 0) {
      feed(
        s,
        "bad",
        feedMsg("The court sold your assets"),
        feedMsg("Your property and investments raised {{v0}}: the debt is paid, and {{v1}} is left for you.", {
          v0: fmt$(raised),
          v1: fmt$(s.savings),
        }),
      );
      s.pdebt = undefined;
      return;
    }
    if (raised > 0)
      feed(
        s,
        "bad",
        feedMsg("The court sold your assets"),
        feedMsg("Your property and investments raised {{v0}} towards the debt.", { v0: fmt$(raised) }),
      );
    const debt = -s.savings;
    d.step = 2;
    d.plan = { left: debt, monthly: Math.ceil(debt / DEBT_STEPS.planMonths), months: DEBT_STEPS.planMonths };
    s.savings = 0;
    feed(
      s,
      "bad",
      feedMsg("You declared personal insolvency"),
      feedMsg(
        "Under the second-chance law the court froze your {{v0}} of debt: no more interest, and a five-year plan of {{v1}} a month from what you earn. What's left after five years is written off. Until then, no bank will lend to you.",
        { v0: fmt$(debt), v1: fmt$(d.plan.monthly) },
      ),
    );
    s.people[0].morale = Math.max(0, s.people[0].morale - 12);
  } else if (d.step >= 1 && dateOf(s).getDate() === 1) s.savings -= DEBT_STEPS.fee * cpi(s);
}
/** [#215] A court-ordered sale for a debt, in the order of LEC art. 592: index funds first, then property you don't live
 *  in. Of the properties, the one bringing least that still covers what's owed; if none does, the one bringing most,
 *  and again. Stops as soon as the account is back at zero. */
export function seizeFor(s: GameState) {
  for (let k = 0; k < 3 && s.savings < 0; k++)
    for (const ex of Object.keys(s.port ?? {})) if (s.savings < 0) investIndex(s, ex as ExId, -Math.ceil(-s.savings * 1.05) - 10);
  while (s.savings < 0) {
    const owed = -s.savings,
      ps = lets(s)
        .map((p) => ({ p, net: letSale(p).net }))
        .filter((x) => x.net > 0);
    if (!ps.length) break;
    const cover = ps.filter((x) => x.net >= owed).sort((a, b) => a.net - b.net)[0];
    const pick = cover ?? ps.sort((a, b) => b.net - a.net)[0];
    sellLet(s, pick.p.id);
  }
}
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
/** [M62][#23] Take-home pay from a monthly gross salary where you live, that year (pit.ts: each country's income tax and
 * employee social security). Without a game: Spain, 2024. */
export function incomeTax(annualGross: number, s?: GameState): number {
  const t = personalTax(s ? homeCc(s) : "ES", s ? year(s) : 2024, annualGross);
  return t.tax + t.levy;
}
export function netPay(gross: number, s?: GameState): number {
  return netMonthly(s ? homeCc(s) : "ES", s ? year(s) : 2024, gross);
}
const isParents = (s: GameState) => !!HOMES.find((h) => h.id === s.home.id)?.parents;
export const rentOf = (s: GameState, id: string) => {
  const h = HOMES.find((x) => x.id === id)!;
  if (h.parents) return 0;
  return Math.round((h.m2 * interp(RENT_M2, yf(s)) * (h.share ?? 1)) / 5) * 5;
};
const drift0 = (s: GameState, city?: string) => (city ? cycle(s, city) / cycle(s, HOME_CITY) : 1);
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
/** No business, no business account: whatever work money there is lives in your personal account. */
export function foldWork(s: GameState) {
  if (s.company || !s.cash) return;
  s.savings += s.cash;
  s.cash = 0;
}
/** How Spanish job offers are stated: gross a year, with roughly what lands in your account each month. */
export const salaryStr = (monthly: number, s?: GameState) =>
  `${fmt$(monthly * 12)} gross a year (≈ ${fmt$(netPay(monthly, s))} net a month)`;
/** A movement in your personal account. */
export function personal(s: GameState, amt: number, note: string) {
  s.savings += amt;
  pushPtx(s, { day: s.day, amt, note });
}
/** Salary from a job is paid monthly (Spanish nómina): on the 1st for the month before, and pro rata when you leave. */
export function payday(s: GameState, final = false) {
  const e = s.employment;
  if (!e || (!(e.accrued! > 0) && !final)) return;
  // leaving: unused holidays are paid out (finiquito)
  const unused = final ? jobHolidays(s).left : 0,
    hp = Math.round((unused * netPay(e.salary, s)) / 22);
  const v = Math.round(e.accrued!) + hp;
  e.accrued = 0;
  const note = final ? `Final pay from ${e.client}${unused ? ` (incl. ${unused} unused holiday days)` : ""}` : `Salary from ${e.client}`,
    P = routed(s, "pay"); // [#118]
  if (P) acctTx(s, P, v, note);
  else personal(s, v, note);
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

/** Daily: income in, costs out, the mortgage amortises at month end, the house tracks the market. */
export function lifeTick(s: GameState) {
  const day = 12 / 365;
  // your pay from the business is a daily transfer; a job's salary builds up until payday
  // [#98] each flow into its statement bucket
  const pay = s.company ? (s.people.find((p) => p.founder)?.salary ?? 0) * day : (s.today.drawn ?? 0);
  // [#118] your pay into the account you chose; living costs from the account you chose, while it can cover them
  const P = s.company ? routed(s, "pay") : undefined,
    out = outgoings(s) * day,
    L = routed(s, "living"),
    paid = L && L.bal >= out ? L : undefined;
  s.savings += (P ? 0 : pay) - (paid ? 0 : out);
  if (P) acctFlow(P, "pay", pay);
  else if (s.company) stmtAdd(s, "pay", pay);
  for (const [k, v] of [
    ["living", dailyLiving(s)],
    ["utilities", utilities(s)],
    ["housing", housingCost(s)],
    ["car", carCost(s)],
    ["kids", kidsCost(s)],
    ["partner", -partnerShare(s, housingCost(s))],
  ] as const)
    if (paid) acctFlow(paid, k, -v * day);
    else stmtAdd(s, k, -v * day);
  // payday on the 1st for the month before; each day of the month earns salary / days in that month
  if (dateOf(s).getDate() === 1) payday(s);
  // [M129] an overdrawn personal account is revolving credit: daily interest at ≈20% a year (Banco de España,
  // average rate on revolving card credit; overdrafts are capped at 2.5× the legal rate under Ley 16/2011)
  if (s.savings < 0 && !s.pdebt?.plan) {
    const i = -s.savings * (odRate(s) / 365);
    s.savings -= i; /* [M146] your bank's rate */
    stmtAdd(s, "od", -i);
    s.odInt = (s.odInt ?? 0) + i;
  }
  debtDay(s);
  propertyTick(s);
  homeMarketTick(s);
  if (s.employment) {
    const d = dateOf(s);
    s.employment.accrued =
      (s.employment.accrued ?? 0) + netPay(s.employment.salary, s) / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  }
  const h = s.home;
  if (h.own) {
    h.value = homeValue(s, { ...h, type: h.id }).value;
    h.cyc0 ??= drift0(s, h.city);
    if (h.loan && s.day % 30 === 0) {
      const L = h.loan,
        interest = (L.bal * L.rate) / 12;
      L.left--;
      L.bal = L.left <= 0 ? 0 : Math.max(0, L.bal - (L.pay - interest));
      if (L.bal <= 0) {
        h.loan = null;
        feed(
          s,
          "good",
          feedMsg("Mortgage paid off"),
          feedMsg("{{months}} payments later, the {{v1}} is all yours. No more monthly payment.", {
            months: L.months,
            v1: HOMES.find((x) => x.id === h.id)?.l.toLowerCase(),
          }),
        );
      }
    }
  }
  s.hist.savings.push(Math.round(s.savings));
  if (s.hist.savings.length > 180) s.hist.savings.shift();
}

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
function keepAsLet(s: GameState, empty = false) {
  const h = s.home;
  s.props = s.props ?? [];
  s.props.push({
    ...(empty ? { use: "empty" as const } : {}),
    id: uid(s, "pr"),
    osmId: h.osmId,
    rooms: h.rooms,
    baths: h.baths,
    type: h.id,
    area: h.area ?? "your old street",
    f: h.f,
    fr: h.fr,
    city: h.city,
    m2: h.m2,
    value: h.value,
    paid: h.value,
    since: h.since,
    loan: h.loan,
    tenant: null,
    vacantSince: s.day,
  });
}
function sellCurrent(s: GameState): number {
  const h = s.home;
  if (!h.own) return 0;
  const net = Math.round(h.value * 0.97 - (h.loan?.bal ?? 0)); // agency and notary ≈3%
  s.savings += net;
  return net;
}

export function moveHome(
  s: GameState,
  id: string,
  buy: boolean,
  years = 30,
  down = 1 - LTV,
  keep = false,
  lid?: string,
  empty = false,
): string {
  const li = lid ? (s.homeMarket ?? []).find((x) => x.id === lid) : undefined;
  if (lid && !li) return tr("That listing is gone.");
  if (li) {
    id = li.type;
    if (buy !== li.sale) return li.sale ? tr("That one is for sale, not to rent.") : tr("That one is to rent, not for sale.");
  }
  const home = HOMES.find((h) => h.id === id);
  if (!home) return "";
  if (!li && id === s.home.id && buy === s.home.own) return tr("You already live there.");
  const block = li ? moveBlock(s, cityById(li.city).cc) : ""; // [#90] abroad: free movement or a residence permit
  if (block) return block;
  // [#159] an on-site job means the office every day: a home in another city (another metro area) is out of reach
  const job = s.employment,
    jobCity = job && !job.remote ? (job.city ?? s.home.city ?? HOME_CITY) : null;
  if (li && jobCity && li.city !== jobCity)
    return tr(
      "Your job at {{client}} is on site in {{city}}: you'd have to get there from {{to}} every day. Leave the job first (Personal → Jobs for you), or take a remote one, then move.",
      { client: job!.client, city: tr(cityById(jobCity).l), to: tr(cityById(li.city).l) },
    );
  // [parents] your parents live in your hometown: an on-site job elsewhere means you can't go back to them
  const town = s.hometown ?? HOME_CITY;
  if (home.parents && s.employment && !s.employment.remote) {
    const jc = s.employment.city ?? s.home.city ?? HOME_CITY;
    if (jc !== town)
      return tr(
        "Your parents live in {{town}}, and your job at {{client}} is on site in {{city}}. Leave the job first, or take a remote one, then move back.",
        { town: tr(cityById(town).l), client: s.employment.client, city: tr(cityById(jc).l) },
      );
  }
  const where = li
    ? { city: li.city, area: li.area, m2: li.m2, rooms: li.rooms, baths: li.baths, cond: li.cond, f: li.f, fr: li.fr }
    : home.parents
      ? town === HOME_CITY
        ? {}
        : { city: town }
      : id === s.home.id
        ? {
            city: s.home.city,
            area: s.home.area,
            m2: s.home.m2,
            rooms: s.home.rooms,
            baths: s.home.baths,
            cond: s.home.cond,
            f: s.home.f,
            fr: s.home.fr,
          }
        : s.home.city
          ? { city: s.home.city } // [#211] a home found without a listing is in the city you live in
          : {};
  const f = where.f ?? 1;
  const done = (msg: string) => {
    if (li) s.homeMarket = (s.homeMarket ?? []).filter((x) => x !== li);
    return msg + afterMove(s);
  };
  if (buy && !home.buy) return tr("You can't buy a room.");
  const stay = !li && id === s.home.id; // buying the place you rent: no move, no agency
  const movers = stay ? 0 : moversCost(s);
  if (buy) {
    const m = mortgageFor(s, id, years, down, f);
    // [#96] rules for foreign buyers there: a ban, a permit, or a surcharge
    const city0 = li?.city ?? s.home.city ?? HOME_CITY,
      blk = buyBlock(s, city0, id, true);
    if (blk) return blk;
    const ftax = buyTax(s, city0, id, m.price, true);
    if (m.loan > 0 && personalBan(s)) return personalBan(s);
    keep = keep && s.home.own && !stay;
    const sale = s.home.own && !keep ? Math.round(s.home.value * 0.97 - (s.home.loan?.bal ?? 0)) : 0;
    if (!m.ok) return m.why;
    if (keep) {
      const k = keepTest(s, m.pay);
      if (!k.ok) return k.why;
    }
    if (s.savings + sale < m.upfront + movers + ftax)
      return tr("You need {{v0}}: {{v1}}% down plus ≈10% taxes and notary, and the move. You have {{v2}}{{v3}}.", {
        v0: fmt$(m.upfront + movers + ftax),
        v1: Math.round(m.down * 100),
        v2: fmt$(s.savings),
        v3: sale ? tr(" plus {{v0}} from selling your home", { v0: fmt$(sale) }) : "",
      });
    if (keep) keepAsLet(s);
    else sellCurrent(s);
    s.savings -= m.upfront + movers;
    if (ftax) personal(s, -ftax, "Foreign buyer tax");
    s.home = {
      id,
      own: true,
      value: m.price,
      since: s.day,
      loan:
        m.loan > 0
          ? {
              bal: m.loan,
              rate: m.rate,
              pay: m.pay,
              left: years * 12,
              months: years * 12,
              bank: lenderFor(s, cityById((where as { city?: string }).city ?? HOME_CITY).cc),
            }
          : null,
      ...where,
    };
    feed(
      s,
      "good",
      feedMsg("You bought a {{v0}}", { v0: home.l.toLowerCase() }),
      m.loan
        ? feedMsg("{{v0}}: {{v1}}% down, and a {{v2}} mortgage at {{v3}}% over {{years}} years: {{v5}} a month.", {
            v0: fmt$(m.price),
            v1: Math.round(m.down * 100),
            v2: fmt$(m.loan),
            v3: (m.rate * 100).toFixed(1),
            years,
            v5: fmt$(m.pay),
          })
        : feedMsg("{{v0}}, paid in cash. No mortgage.", { v0: fmt$(m.price) }),
    );
    if (stay)
      return tr("You bought the place you were renting.{{v0}}", {
        v0: m.loan ? tr(" Mortgage {{v0}}/month.", { v0: fmt$(m.pay) }) : tr(" Paid in full."),
      });
    return done(m.loan ? tr("Welcome home. Mortgage {{v0}}/month.", { v0: fmt$(m.pay) }) : tr("Welcome home. Paid in full."));
  }
  const rentNew = Math.round((rentOf(s, id) * (where.fr ?? 1)) / 5) * 5,
    fee = rentNew,
    mv = home.parents ? 0 : movers; // agency fee: one month
  if (keep && s.home.own) {
    // moving out (to rent, or back to your parents), keeping your flat and letting it
    if (fee + mv > 0 && s.savings < fee + mv)
      return tr("Moving costs {{v0}} (agency fee and movers). Your account has {{v1}}.", { v0: fmt$(fee + mv), v1: fmt$(s.savings) });
    keepAsLet(s, empty);
    s.savings -= fee + mv;
    s.home = { id, own: false, value: 0, since: s.day, loan: null, ...where };
    // [owners] back to your parents, letting your home (the rent pays its mortgage) or keeping it empty (you pay its costs)
    if (home.parents)
      return done(
        empty
          ? tr("Back to your old room. Your home stays empty on Properties: you keep paying its mortgage and costs.")
          : tr("Back to your old room. Your home is now on Properties, looking for a tenant."),
      );
    return done(
      tr("You moved into a {{v0}}{{v1}}. Rent {{v2}}/month. Your old home is now on Properties, looking for a tenant.", {
        v0: tr(home.l).toLowerCase(),
        v1: li ? tr(" in {{area}}", { area: tr(li.area) }) : "",
        v2: fmt$(rentNew),
      }),
    );
  }
  const sale = sellCurrent(s);
  // [Run 0.72.3] a free move (back to your parents) needs no money: an overdrawn account mustn't trap you in rent
  if (fee + mv > 0 && s.savings < fee + mv) {
    s.savings -= sale;
    return tr("Moving costs {{v0}} (agency fee and movers). Your account has {{v1}}.", { v0: fmt$(fee + mv), v1: fmt$(s.savings) });
  }
  s.savings -= fee + mv;
  s.home = { id, own: false, value: 0, since: s.day, loan: null, ...where };
  if (home.parents)
    return done(
      sale
        ? tr("Back to your old room. Your home sold for {{v0}} after the mortgage.", { v0: fmt$(sale) })
        : tr("Back to your old room. Your parents are delighted. Mostly."),
    );
  return done(
    tr("You moved into a {{v0}}{{v1}}. Rent {{v2}}/month.{{v3}}", {
      v0: tr(home.l).toLowerCase(),
      v1: li ? tr(" in {{area}}", { area: tr(li.area) }) : "",
      v2: fmt$(rentNew),
      v3: sale ? tr(" Your old home sold for {{v0}} after the mortgage.", { v0: fmt$(sale) }) : "",
    }),
  );
}

/** [M120] Move into a home you own. Your current home: if you own it, it joins your properties (empty, for you to let or
 * sell); if you rent, the lease ends. Movers paid; no agency, no notary. A tenant must be gone first. */
/** The removal van: €400 in 1998, +2.5% a year (inflation) */
export const moversCost = (s: GameState) => Math.round(400 * Math.pow(1.025, yf(s) - 1998));
export function moveIntoProp(s: GameState, id: string): string {
  const p = (s.props ?? []).find((x) => x.id === id);
  if (!p) return "";
  if (p.tenant)
    return tr("There's a tenant until {{v0}}. Stop letting it and move in once they've left.", {
      v0: dateOf(s, p.tenant.out ?? p.tenant.until).toLocaleDateString(dateLoc(), { month: "short", year: "numeric" }),
    });
  const block = p.city ? moveBlock(s, cityById(p.city).cc) : "";
  if (block) return block;
  // [#120] one move a day: a second click doesn't move you back and pay the movers again
  if (s.movedDay === s.day) return tr("You moved today. Give it a day before moving again.");
  const movers = moversCost(s);
  if (s.savings < movers) return tr("The move costs {{v0}}. Your account has {{v1}}.", { v0: fmt$(movers), v1: fmt$(s.savings) });
  if (s.home.own) {
    keepAsLet(s);
    const k = s.props![s.props!.length - 1];
    k.use = "empty";
  }
  s.props = (s.props ?? []).filter((x) => x !== p);
  s.savings -= movers;
  s.movedDay = s.day;
  s.home = {
    id: p.type,
    osmId: p.osmId,
    rooms: p.rooms,
    baths: p.baths,
    own: true,
    value: p.value,
    since: s.day,
    loan: p.loan,
    city: p.city,
    area: p.area,
    m2: p.m2,
    cond: p.cond,
    f: p.f,
    fr: p.fr,
    idio: p.idio,
    cyc0: p.cyc0,
  };
  const home = HOMES.find((h) => h.id === p.type);
  return tr("You moved into your {{home}} in {{area}}.{{notice}}", {
    home: home ? tr(home.l).split(",")[0].toLowerCase() : tr("home"),
    area: p.area,
    notice: afterMove(s),
  });
}
/** Pay off the rest of the mortgage from your account. Early-repayment fee capped at 0.25% (Ley 5/2019, variable rate). */
export const PREPAY_FEE = 0.0025;
/** [#111] the early-repayment fee, as a share of what you repay: under the law of the lender's country (#115) */
export const prepayFee = (s: GameState, L: { left: number; months: number; rate?: number; bank?: string }, cc: string) =>
  propRules(lenderOf(s, L, cc).cc).prepay(yf(s), L.months - L.left, L.rate); // the loan's law: the lender's country
export function payOffMortgage(s: GameState, amt?: number, mode: "pay" | "term" = "pay"): string {
  const L = s.home.loan;
  if (!L) return tr("No mortgage.");
  const part = Math.min(L.bal, Math.max(0, Math.round(amt ?? L.bal))),
    fee = Math.round(part * prepayFee(s, L, cityById(s.home.city ?? HOME_CITY).cc));
  if (part <= 0) return "";
  if (s.savings < part + fee)
    return tr("You need {{v0}} in your account (including a {{v1}} fee).", { v0: fmt$(part + fee), v1: fmt$(fee) });
  s.savings -= part + fee;
  const msg = prepay(L, part, fee, mode);
  if (L.bal <= 1) s.home.loan = null;
  return msg;
}
/** Pay part of a mortgage early: lower the payment (same end date) or shorten the term (same payment). */
export function prepay(
  L: { bal: number; rate: number; pay: number; left: number },
  part: number,
  fee: number,
  mode: "pay" | "term",
): string {
  L.bal -= part;
  if (L.bal <= 1) return tr("Mortgage paid off early. {{v0}} fee.", { v0: fmt$(fee) });
  if (mode === "term") {
    // same payment, fewer payments: n = −ln(1 − r·B/P) / ln(1 + r)
    const r = L.rate / 12,
      n = r ? -Math.log(1 - (r * L.bal) / L.pay) / Math.log(1 + r) : L.bal / L.pay;
    const was = L.left;
    L.left = Math.max(1, Math.ceil(n));
    return tr("Paid {{v0}} off{{v1}}. Same {{v2}}/month, {{v3}} payments fewer: done {{v4}}.", {
      v0: fmt$(part),
      v1: fee ? tr(" ({{v0}} fee)", { v0: fmt$(fee) }) : "",
      v2: fmt$(L.pay),
      v3: was - L.left,
      v4: L.left > 12 ? tr("in {{v0}} years", { v0: (L.left / 12).toFixed(1) }) : tr("in {{left}} months", { left: L.left }),
    });
  }
  L.pay = Math.round(annuity(L.bal, L.rate, L.left)); // same end date, lower payment
  return tr("Paid {{v0}} off{{v1}}. New payment {{v2}}/month until the same end date.", {
    v0: fmt$(part),
    v1: fee ? tr(" ({{v0}} fee)", { v0: fmt$(fee) }) : "",
    v2: fmt$(L.pay),
  });
}
export const carsNow = (s: GameState) => CARS.filter((c) => year(s) >= c.from && year(s) <= c.to);
export function buyCar(s: GameState, id: string): string {
  const c = carById(id);
  if (!c || year(s) < c.from || year(s) > c.to) return tr("Not on sale this year.");
  const trade = carValue(s);
  if (s.savings + trade < c.price)
    return tr("{{brand}} {{name}} costs {{v2}}. You have {{v3}}{{v4}}.", {
      brand: c.brand,
      name: c.name,
      v2: fmt$(c.price),
      v3: fmt$(s.savings),
      v4: trade ? tr(" plus {{v0}} for your car", { v0: fmt$(trade) }) : "",
    });
  s.savings += trade - c.price;
  s.car = { id, price: c.price, day: s.day };
  return tr("You drive a {{brand}} {{name}} now.{{v2}}", {
    brand: c.brand,
    name: c.name,
    v2: trade ? tr(" Your old car went for {{v0}}.", { v0: fmt$(trade) }) : "",
  });
}
export function sellCar(s: GameState): string {
  if (!s.car) return "";
  const v = carValue(s);
  s.savings += v;
  s.car = null;
  return tr("Sold for {{v0}}. Back to the metro.", { v0: fmt$(v) });
}
