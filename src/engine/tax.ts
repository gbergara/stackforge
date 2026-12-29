import { tr } from "../i18n/core";
import { idx, personalTax, selfMonthly, selfScheme } from "./pit";
import { ssRate } from "./data/countries";
import { fxRate } from "./countryInfo";
import { feedMsg } from "../i18n/messages";
import { hqCountry } from "./ledger";
import { homeCc } from "./data/offices";
// Self-employment in Spain: RETA social security, the minimum-wage "habitual activity" threshold,
// Modelo 347 cross-checks, and what happens if you're caught (or come forward). [M55]
import type { GameState } from "./types";
import { feed, fmt$, rng, year, dateOf } from "./core";
import { spend } from "./ledger";

/** Spanish minimum wage (SMI), € per month, paid 14 times a year (BOE royal decrees). */
export const SMI: Record<number, number> = {
  1996: 390.18,
  1997: 400.45,
  1998: 408.93,
  1999: 416.32,
  2000: 424.8,
  2001: 433.45,
  2002: 442.2,
  2003: 451.2,
  2004: 460.5,
  2005: 513,
  2006: 540.9,
  2007: 570.6,
  2008: 600,
  2009: 624,
  2010: 633.3,
  2011: 641.4,
  2012: 641.4,
  2013: 645.3,
  2014: 645.3,
  2015: 648.6,
  2016: 655.2,
  2017: 707.7,
  2018: 735.9,
  2019: 900,
  2020: 950,
  2021: 965,
  2022: 1000,
  2023: 1080,
  2024: 1134,
  2025: 1184,
};
const at = (t: Record<number, number>, y: number) => t[Math.min(2025, Math.max(1996, y))];
/** Yearly income below which freelancing isn't "habitual" (Spanish case law, e.g. STS 29-10-1997). */
const spainLimit = (y: number) => Math.round(at(SMI, y) * 14);
/** [#119] Poland's monthly minimum wage (PLN, Rada Ministrów yearly regulations), for its unregistered-activity limit */
const PL_MIN: [number, number][] = [
  [2018, 2100],
  [2019, 2250],
  [2020, 2600],
  [2021, 2800],
  [2022, 3010],
  [2023, 3545],
  [2024, 4271],
  [2025, 4666],
];
/** [#119] How much you may earn freelancing a year before you must register, where you live:
 * Spain: one year of minimum wage (case law); Poland: nothing before the Prawo przedsiębiorców of 30 April 2018, then
 * revenue up to 50% of the monthly minimum wage a month, 75% from 2024 (225% a quarter); United Kingdom: nothing before the
 * £1,000 trading allowance (Finance Act 2017); elsewhere Spain's rule moved to local pay (approximate). */
export function informalLimit(y: number, cc = "ES"): number {
  if (cc === "ES") return spainLimit(y);
  if (cc === "PL") {
    if (y < 2018) return 0;
    const w = PL_MIN.reduce((v, [yr, x]) => (y >= yr ? x : v), PL_MIN[0][1]);
    return Math.round((w * (y >= 2024 ? 0.75 : 0.5) * 12) / (fxRate("PL", y)?.rate ?? 4.3));
  }
  if (cc === "GB") return y < 2017 ? 0 : Math.round(1000 / (fxRate("GB", y)?.rate ?? 0.86));
  return Math.round(spainLimit(y) * (idx(cc, y) / idx("ES", y)));
}
/** [#119] what you'd pay a month once registered, where you live (no start relief) */
export function regFee(s: GameState): { name: string; v: number } {
  const cc = homeCc(s),
    y = year(s);
  if (cc === "ES") return { name: "RETA", v: fullCuota(y) };
  const pay = s.people.find((p) => p.founder)?.salary ?? 0;
  return { name: selfScheme(cc, y)?.sch.name ?? tr("self-employed contributions"), v: selfMonthly(cc, y, pay) ?? selfFallback(cc, y, pay) };
}
/** Clients report each supplier paid more than this a year to Hacienda (Modelo 347). */
export const M347 = 3005.06;

/** Minimum RETA contribution base (€/month), interpolated between official anchor years, and the rate. */
export const BASE: [number, number][] = [
  [1998, 677],
  [2003, 756],
  [2008, 817],
  [2013, 858],
  [2018, 932],
  [2022, 960],
  [2023, 751],
  [2024, 735],
  [2025, 653],
];
function baseMin(y: number) {
  for (let i = 1; i < BASE.length; i++) {
    const [y0, b0] = BASE[i - 1],
      [y1, b1] = BASE[i];
    if (y <= y1) return y <= y0 ? b0 : b0 + ((b1 - b0) * (y - y0)) / (y1 - y0);
  }
  return BASE[BASE.length - 1][1];
}
const rate = (y: number) => (y < 2009 ? 0.265 : y < 2018 ? 0.298 : y < 2023 ? 0.3 : 0.312);
export const fullCuota = (y: number) => Math.round(baseMin(y) * rate(y));
/** The flat rate for new registrants: Ley 11/2013, Ley 6/2017, RDL 13/2022. */
export function plana(y: number): { fee: number; months: number } | null {
  return y < 2013
    ? null
    : y < 2018
      ? { fee: 50, months: 6 }
      : y < 2019
        ? { fee: 50, months: 12 }
        : y < 2023
          ? { fee: 60, months: 12 }
          : { fee: 80, months: 12 };
}
/** What you pay this month as a registered self-employed founder. */
export function cuota(s: GameState): number {
  if (!s.company) return 0;
  const y = year(s),
    regY = s.regDay != null ? year(s, s.regDay) : 1990,
    pl = plana(regY);
  if (homeCc(s) === "ES" && pl && !s.noPlana && s.regDay != null && s.day - s.regDay < pl.months * 30.4) return pl.fee;
  if (homeCc(s) !== "ES") {
    // [#23] the local scheme, on the pay you take; no start relief after an inspection
    const months = s.noPlana || s.regDay == null ? Infinity : (s.day - s.regDay) / 30.4,
      pay = s.people.find((p) => p.founder)?.salary ?? 0;
    const v = selfMonthly(homeCc(s), y, pay, months);
    if (v != null) return v;
  }
  if (homeCc(s) === "ES") return fullCuota(y);
  return selfFallback(homeCc(s), y, s.people.find((p) => p.founder)?.salary ?? 0);
}
/** [#91] Where we have no scheme of the country's own: its social security rate on the pay you take, with Spain's
 * minimum contribution base moved to local pay as the floor (the minimum-base design most schemes share: OECD, The
 * Future of Social Protection, 2019). Labelled approximate where it's shown. */
export function selfFallback(cc: string, y: number, monthlyPay: number): number {
  const minBase = baseMin(y) * (idx(cc, y) / idx("ES", y));
  return Math.round(ssRate(cc, y) * Math.max(monthlyPay, minBase));
}

/** Record client income earned while unregistered. */
export function informalIncome(s: GameState, client: string, amt: number) {
  if (s.company) return;
  roll(s);
  const f = s.informal,
    lim = informalLimit(f.yr, homeCc(s)),
    before = f.inc;
  f.inc += amt;
  f.by[client] = (f.by[client] || 0) + amt;
  if (f.inc > lim) f.untaxed += f.inc - Math.max(lim, before);
  if (before <= lim * 0.75 && f.inc > lim * 0.75 && f.inc <= lim)
    feed(
      s,
      "",
      feedMsg("Nearly a habitual freelancer"),
      feedMsg(
        "You've invoiced {{v0}} unregistered this year. Above {{v1}} (the yearly minimum wage) the law says you must register as self-employed.",
        { v0: fmt$(f.inc), v1: fmt$(lim) },
      ),
    );
  if (before <= lim && f.inc > lim)
    feed(
      s,
      "bad",
      feedMsg("You should be registered now"),
      feedMsg(
        "{{v0}} this year is over the {{v1}} limit. Every month unregistered builds up social security you owe. Register in Company. Coming forward costs a 10% surcharge; getting caught costs far more.",
        { v0: fmt$(f.inc), v1: fmt$(lim) },
      ),
    );
}
function roll(s: GameState) {
  const y = year(s);
  if (s.informal.yr !== y) {
    s.informal.yr = y;
    s.informal.inc = 0;
    s.informal.by = {};
  }
}
/** Who tells Hacienda about you: business clients over €3,005 a year (Modelo 347). Product sales to consumers aren't
 * reported, except through platforms from 2023 (DAC7, Ley 13/2023: app stores and marketplaces report sellers over 30 sales or €2,000). */
export const onlineIncome = (s: GameState) =>
  Object.entries(s.informal.by)
    .filter(([k]) => k.startsWith("online:"))
    .reduce((a, [, v]) => a + v, 0);
export const reported = (s: GameState) =>
  Object.entries(s.informal.by).filter(([k, v]) => !k.startsWith("online:") && v > M347).length +
  (year(s) >= 2023 && onlineIncome(s) > 2000 ? 1 : 0);
/** Detection hazard per year: random inspections plus cross-checks of clients' Modelo 347 returns. */
export const inspectLambda = (s: GameState) => (s.informal.owed > 0 ? 0.1 + 0.45 * reported(s) : 0);

export function taxTick(s: GameState) {
  if (s.company) return;
  roll(s);
  const f = s.informal;
  if (f.inc > informalLimit(f.yr, homeCc(s))) f.owed += 12 / 365;
  const lam = inspectLambda(s);
  if (lam && rng(s).chance(lam / 365)) inspection(s);
}
export const backBill = (s: GameState, surcharge: number, penalty: number) => {
  // [#23] months owed at your country's full contribution; income tax at your own rate where you live
  const cc = homeCc(s),
    y = year(s),
    full = cc === "ES" ? fullCuota(y) : (selfMonthly(cc, y, s.informal.untaxed / 12) ?? selfFallback(cc, y, s.informal.untaxed / 12));
  const ss = Math.round(s.informal.owed * full * (1 + surcharge));
  const tr0 = cc === "ES" ? 0.2 : Math.max(0.1, personalTax(cc, y, s.informal.untaxed).rate); // Spain: ≈ the first IRPF bracket on top of other income
  const irpf = Math.round(s.informal.untaxed * tr0 * (1 + (penalty || surcharge)));
  return { ss, irpf, total: ss + irpf };
};
function settle(s: GameState, surcharge: number, penalty: number, why: string) {
  const b = backBill(s, surcharge, penalty);
  if (b.ss)
    spend(
      s,
      "Taxes|Back social security",
      b.ss,
      `${s.informal.owed.toFixed(1)} months of ${homeCc(s) === "ES" ? "RETA" : (selfScheme(homeCc(s), year(s))?.sch.name ?? "self-employed contributions")} + ${Math.round(surcharge * 100)}% ${why}`,
    );
  if (b.irpf)
    spend(
      s,
      "Taxes|Back income tax",
      b.irpf,
      `Tax on ${fmt$(s.informal.untaxed)} undeclared${penalty ? ` + ${Math.round(penalty * 100)}% penalty` : ` + ${Math.round(surcharge * 100)}% late surcharge`}`,
    );
  s.informal.owed = 0;
  s.informal.untaxed = 0;
  return b;
}
function inspection(s: GameState) {
  const me = s.people.find((p) => p.founder)!;
  const b = settle(s, 0.2, 0.5, "surcharge");
  s.company = { name: me.name, form: "sole", founded: year(s) };
  s.entities ??= [{ cc: hqCountry(s), kind: "hq", opened: s.day, ready: s.day }]; // [M123]
  s.regDay = s.day;
  s.noPlana = true;
  if (s.teams[0]?.name === "Just me") s.teams[0].name = "Founding team";
  feed(
    s,
    "bad",
    feedMsg("Labour inspection"),
    feedMsg(
      "Your clients' tax returns showed payments to you. You've been registered as self-employed ex officio and must pay {{v0}}: back social security with a 20% surcharge, and the income tax you skipped plus a 50% penalty. No new-registrant discount for you.",
      { v0: fmt$(b.total) },
    ),
  );
}
/** Called when you register: come forward voluntarily if you owe anything. */
export function onRegister(s: GameState) {
  s.regDay = s.day;
  if (s.informal.owed > 0 || s.informal.untaxed > 0) {
    s.noPlana = true;
    const b = settle(s, 0.1, 0, "late-registration surcharge");
    feed(
      s,
      "",
      feedMsg("Back payments settled"),
      feedMsg(
        "You registered late, so you paid {{v0}} of back social security and tax with a 10% surcharge. No penalty for coming forward, but no new-registrant discount either.",
        { v0: fmt$(b.total) },
      ),
    );
  }
  void dateOf;
}
