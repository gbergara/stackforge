// [#78] The Countries page: everything the game knows about a country, for a given year, gathered from the systems that
// use it (taxes, companies, employment, permits, offices, pay). Pure data; amounts in euros, with the local currency
// alongside for display (data/currency.ts). No new formulas: each figure comes from the function the game itself uses.
import type { GameState } from "./types";
import { fmt$, year } from "./core";
import { COUNTRIES, countryOf, citRate, ssRate } from "./data/countries";
import { citiesIn } from "./data/offices";
import { CONTINENT_OF, type Continent } from "./data/atlas/parse";
import { CURRENCIES, type Cur } from "./data/currency";
import { personalTax, selfMonthly, selfScheme, idx } from "./pit";
import { regFee } from "./incorporation";
import { regInfo, type Form } from "./registry";
import { entityMonthly, probation } from "./employment";
import { severance } from "./labour";
import { ncLaw } from "./data/clauses";
import { inEea, permitRoutes } from "./permits";
import { ask } from "./ask";
import { BAND } from "./data/people";
import { deskRent, priceM2, rentM2 } from "./offices";

const FORMS3: Form[] = ["sole", "llc", "corp"];

/** units of local currency per euro in year y (null: euros only, or not modelled) */
export function fxRate(cc: string, y: number): { cur: Cur; rate: number } | null {
  const c = CURRENCIES[cc];
  if (!c || (c.euroFrom != null && y >= c.euroFrom)) return null;
  if (c.peg) {
    const base = fxRate(c.peg[0], y);
    return base ? { cur: c, rate: base.rate * c.peg[1] } : null;
  }
  const t = c.rate!;
  if (y < t[0][0]) return t[0][0] - y <= 4 ? { cur: c, rate: t[0][1] } : null;
  for (let i = t.length - 1; i >= 0; i--)
    if (y >= t[i][0]) {
      const [y0, v0] = t[i],
        nx = t[i + 1];
      return { cur: c, rate: nx ? v0 * Math.pow(nx[1] / v0, (y - y0) / (nx[0] - y0)) : v0 }; // geometric between anchors
    }
  return null;
}
/** "120.000 zł" or "₹2,40,000": a euro amount in the local currency, or null */
export function localStr(cc: string, y: number, eur: number): string | null {
  const fx = fxRate(cc, y);
  if (!fx) return null;
  const n = fmt$(eur * fx.rate)
      .replace(/[^\d.,\s\u00a0\u202f−-]/g, "")
      .trim(),
    sym = fx.cur.sym;
  return fx.cur.after ? `${n}\u00a0${sym}` : /[A-Za-z]$/.test(sym) ? `${sym}\u00a0${n}` : `${sym}${n}`;
}
/** "€27,900 (120,000 zł)": euros first, the local amount only in brackets */
export const money = (cc: string, y: number, eur: number) => {
  const l = localStr(cc, y, eur);
  return l ? `${fmt$(eur)} (${l})` : fmt$(eur);
};

export interface CountryRow {
  cc: string;
  l: string;
  cont: Continent;
  cit: number;
  kept: boolean;
  ss: number;
  dev: number;
  cost: number;
  net: number;
  setup: number;
  rent: number;
  vac: number;
  eu: boolean;
}
const firm = (s: GameState) => s.people.length;
/** [M84] Paid holiday by law after some years in a job, in working days on a 5-day week (calendar-day laws × 5/7).
 * ES Estatuto art. 38 (30 cal.) · PT Código do Trabalho art. 238 · FR Code du travail L3141-3 (5 weeks) · DE BUrlG §3 (24 Werktage)
 * · GB Working Time Regs 1998 (3 weeks, 4 from 1999; bank holidays on top) · IT D.Lgs 66/2003 · PL Kodeks pracy art. 154 (20; 26 after 10 years)
 * · EE Töölepingu seadus (28 cal.) · UA Law on Leave 1996 (24 cal.) · RO Codul muncii · IN Shops & Establishments Acts (~15)
 * · MX LFT art. 76 (6 days, 12 from 2023) · AR LCT art. 150 (14 cal.) · BR CLT art. 130 (30 cal.) · NG Labour Act s.18 (6). */
const vacLaw = (s: GameState, cc: string, years: number) => ask<number>(s, { q: "holidayLaw", cc, years });

/** one line per country for the overview and comparisons */
export function countryRows(s: GameState, y = year(s)): CountryRow[] {
  return Object.values(COUNTRIES).map((c) => {
    const dev = Math.round(idx(c.cc, y) / 10) * 10,
      ss = ssRate(c.cc, y),
      cities = citiesIn(c.cc);
    return {
      cc: c.cc,
      l: c.l,
      cont: CONTINENT_OF[c.cc] ?? "Europe",
      cit: citRate(c.cc, y) * 100,
      kept: !!c.distributed?.(y),
      ss: ss * 100,
      dev,
      cost: Math.round(dev * (1 + ss)),
      net: Math.round(personalTax(c.cc, y, dev * 12).net / 12),
      setup: at(c.setup, y),
      rent: cities.length ? Math.round(Math.min(...cities.map((x) => x.rent))) : 0,
      vac: vacLaw(s, c.cc, 3),
      eu: inEea(s, c.cc, y * 10000 + 701),
    };
  });
}
const at = (t: [number, number][], y: number) => t.reduce((v, [yr, x]) => (y >= yr ? x : v), t[0][1]);

/** the full profile of one country in year y */
export function countryFacts(s: GameState, cc: string, y = year(s)) {
  const c = countryOf(cc),
    dev = idx(cc, y),
    cities = citiesIn(cc);
  const pay = [0.5, 1, 2].map((k) => Math.round((dev * k) / 50) * 50);
  const scheme = selfScheme(cc, y);
  const d = y * 10000 + 701;
  return {
    cc,
    l: c.l,
    cont: CONTINENT_OF[cc] ?? "Europe",
    notes: c.notes(y).filter(Boolean),
    cur: fxRate(cc, y),
    taxes: {
      cit: citRate(cc, y) * 100,
      kept: !!c.distributed?.(y),
      ss: ssRate(cc, y) * 100,
      /** gross → net at half, once and twice a regular developer's pay */
      pay: pay.map((g) => {
        const t = personalTax(cc, y, g * 12);
        return {
          gross: g,
          net: Math.round(t.net / 12),
          ss: Math.round(t.ss / 12),
          tax: Math.round((t.tax + t.levy) / 12),
          rate: t.rate,
          own: t.own,
        };
      }),
      self: { name: scheme?.sch.name ?? null, monthly: cc === "ES" ? null : selfMonthly(cc, y, dev) },
    },
    company: {
      forms: FORMS3.map((f) => {
        const r = regInfo(cc, f, y, cities[0]?.id ?? "");
        return { form: f, local: r.formName, fee: regFee(cc, f, y), capital: r.capital, notary: r.notary, known: r.known };
      }),
      setup: at(c.setup, y),
      entity: entityMonthly(cc),
    },
    employment: {
      probation: probation(cc),
      vac: vacLaw(s, cc, 3),
      /** letting a regular developer go after 1, 3 and 10 years */
      sev: [1, 3, 10].map((yrs) => {
        const v = severance(s, cc, dev, yrs);
        return { yrs, amt: v.amt, law: v.law, months: v.amt / dev };
      }),
      nc: ncLaw(cc),
      firm: firm(s),
    },
    permits: {
      eu: inEea(s, cc, d),
      /** routes for a senior developer from outside the EU (India) */
      routes: cc === "IN" ? [] : permitRoutes(s, { cc: "IN", role: "backend", salary: Math.round((dev * BAND[2]) / BAND[1]) }, cc, y),
    },
    prices: cities
      .map((x) => ({
        id: x.id,
        l: x.l,
        rent: Math.round(rentM2(s, x.id) * 10) / 10,
        price: Math.round(priceM2(s, x.id) / 10) * 10,
        desk: deskRent(s, x.id),
        pay: Math.round((dev * x.pay) / Math.max(...cities.map((q) => q.pay))),
      }))
      .sort((a, b) => b.rent - a.rent),
    dev: {
      junior: Math.round((dev * BAND[0]) / BAND[1] / 10) * 10,
      regular: Math.round(dev / 10) * 10,
      senior: Math.round((dev * BAND[2]) / BAND[1] / 10) * 10,
    },
  };
}

/** history for the charts: one point per year, 1996 to y */
export function countrySeries(cc: string, y: number, from = 1996) {
  const out: { y: number; cit: number; ss: number; dev: number; net: number }[] = [];
  for (let k = from; k <= y; k++) {
    const dev = idx(cc, k);
    out.push({
      y: k,
      cit: citRate(cc, k) * 100,
      ss: ssRate(cc, k) * 100,
      dev: Math.round(dev),
      net: Math.round(personalTax(cc, k, dev * 12).net / 12),
    });
  }
  return out;
}
