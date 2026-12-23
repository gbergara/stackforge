// [#110] Owning a home where it stands: the local property tax, community or housing-association fees, how rent is
// taxed and the shortest lease a tenant can claim. Rent is taxed in the country where the home is (OECD Model Tax
// Convention, art. 6). Spain and Poland have their own rules; elsewhere a labelled approximation.
import { tr } from "../../i18n/core";
import { fxRate } from "../countryInfo";
import { personalTax } from "../pit";

export interface PropRules {
  /** the row's label on a home's card */
  costsLabel: string;
  /** yearly property tax, in euros */
  tax: (value: number, m2: number, y: number) => number;
  /** tax on a month's rent, in euros: gross rent, and net after costs and interest */
  rentTax: (gross: number, net: number, y: number) => number;
  /** the shortest lease a tenant can claim, in years */
  lease: (y: number) => number;
  /** [#111] early-repayment fee, as a share of what you repay, by year and months since the loan began */
  prepay: (y: number, monthsIn: number) => number;
  /** false: an approximation for a country without its own rules */
  own: boolean;
}
const interp = (t: [number, number][], y: number) => {
  if (y <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++)
    if (y <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (y - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
};
/** Spain: IBI ≈ 0.4% of value a year; rent taxed at 24% after the housing-rental reduction (Ley 46/2002, Ley 35/2006
 * art. 23.2); LAU 29/1994: 5 years, Ley 4/2013: 3, RDL 7/2019: 5. */
const ES: PropRules = {
  costsLabel: "Community, IBI, upkeep",
  tax: (v) => v * 0.004,
  rentTax: (_g, net, y) => Math.max(0, net) * (y >= 2007 ? 0.4 : y >= 2003 ? 0.5 : 1) * 0.24,
  lease: (y) => (y >= 2019 || y < 2013 ? 5 : 3),
  // variable-rate loans: capped at 0.25% (Ley 41/2007 art. 8 for the first five years, 0.25% after; Ley 5/2019 art. 23)
  prepay: () => 0.0025,
  own: true,
};
/** Poland: podatek od nieruchomości on a flat's floor area, at the national maximum per m² (Ministry of Finance yearly
 * notices, Ustawa o podatkach i opłatach lokalnych 1991); rent taxed at the flat 8.5% of gross rent from 1999 (Ustawa o
 * zryczałtowanym podatku dochodowym, 20 Nov 1998, art. 12), 12.5% above PLN 100,000 a year from 2023 (Polski Ład), and
 * at the income-tax scale before; no minimum lease in the Civil Code (art. 659+). */
const PL_M2: [number, number][] = [
  [1998, 0.43],
  [2004, 0.54],
  [2010, 0.65],
  [2015, 0.75],
  [2020, 0.81],
  [2023, 1.0],
  [2024, 1.15],
];
const PL: PropRules = {
  costsLabel: "Housing association fees, property tax, upkeep",
  tax: (_v, m2, y) => (m2 * interp(PL_M2, y)) / (fxRate("PL", y)?.rate ?? 4.3),
  rentTax: (gross, net, y) => {
    if (y < 1999) return (personalTax("PL", y, Math.max(0, net) * 12).rate || 0.19) * Math.max(0, net);
    const cap = 100000 / 12 / (fxRate("PL", y)?.rate ?? 4.3);
    return y >= 2023 ? Math.min(gross, cap) * 0.085 + Math.max(0, gross - cap) * 0.125 : gross * 0.085;
  },
  lease: () => 1,
  // banks' fees in the first three years; Ustawa o kredycie hipotecznym (2017) art. 39: at most 3%, and none after 3 years
  prepay: (_y, m) => (m < 36 ? 0.03 : 0),
  own: true,
};
/** elsewhere: a local property tax of ≈ 0.3% of value a year (OECD, Housing Taxation in OECD Countries, 2022: recurrent
 * taxes on housing are mostly well under 1%), and rent taxed as income at the country's rates */
const fallback = (cc: string): PropRules => ({
  costsLabel: "Community fees, property tax, upkeep",
  tax: (v) => v * 0.003,
  rentTax: (_g, net, y) => personalTax(cc, y, Math.max(0, net) * 12).rate * Math.max(0, net),
  lease: () => 1,
  // a fair, objective compensation (EU Mortgage Credit Directive 2014/17/EU art. 25); 0.5% is a typical cap
  prepay: () => 0.005,
  own: false,
});
export const propRules = (cc: string): PropRules => (cc === "ES" ? ES : cc === "PL" ? PL : fallback(cc));
/** the cost labels, for the language files */
export const propRulesLabels = () => [
  tr("Community, IBI, upkeep"),
  tr("Housing association fees, property tax, upkeep"),
  tr("Community fees, property tax, upkeep"),
];
