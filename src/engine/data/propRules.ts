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
  /** tax on a month's rent, in euros: gross rent, net after costs and interest, the year, and the home's equity */
  rentTax: (gross: number, net: number, y: number, equity?: number) => number;
  /** the shortest lease a tenant can claim, in years */
  lease: (y: number) => number;
  /** [#111] early-repayment fee, as a share of what you repay, by year, months since the loan began and its rate */
  prepay: (y: number, monthsIn: number, rate?: number) => number;
  /** [#112] what Countries says about each rule that year (English keys, translated where shown) */
  info: (y: number) => { tax: string; rent: string; lease: string; prepay: string };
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
  info: (y) => ({
    tax: tr("IBI, the municipal property tax: about 0.4% of the value a year"),
    rent:
      y >= 2007
        ? tr("Taxed as income after costs and interest, with a 60% reduction for a home let to live in (Ley 35/2006)")
        : y >= 2003
          ? tr("Taxed as income after costs and interest, with a 50% reduction for a home let to live in (Ley 46/2002)")
          : tr("Taxed as income after costs and interest"),
    lease: y >= 2019 || y < 2013 ? tr("5 years (Ley de Arrendamientos Urbanos)") : tr("3 years (Ley 4/2013)"),
    prepay: tr("At most 0.25% on a variable-rate mortgage (Ley 41/2007; Ley 5/2019)"),
  }),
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
  info: (y) => ({
    tax: tr("Podatek od nieruchomości: a few złoty per m² of floor area a year, set by the municipality up to a national maximum"),
    rent:
      y >= 2023
        ? tr("A flat 8.5% of the rent received, 12.5% above PLN 100,000 a year (Polski Ład)")
        : y >= 1999
          ? tr("A flat 8.5% of the rent received (Act of 20 November 1998)")
          : tr("Taxed as income at the income-tax scale"),
    lease: tr("No minimum: leases are agreed freely, usually for a year (Civil Code)"),
    prepay: tr("Up to 3% in the first three years, nothing after (Mortgage Credit Act 2017)"),
  }),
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
  info: () => ({
    tax: tr("A local property tax, approximated at 0.3% of the value a year"),
    rent: tr("Taxed as income at the country's income-tax rates (approximate)"),
    lease: tr("Taken as 1 year (approximate)"),
    prepay: tr("Taken as 0.5% (approximate)"),
  }),
  own: false,
});

/** scale-taxed rent: the country's income-tax rate on a year of this net rent */
const scale = (cc: string) => (net: number, y: number) => personalTax(cc, y, Math.max(0, net) * 12).rate * Math.max(0, net);
/** France: taxe foncière ≈ one month's rent a year, ≈ 0.4% of value (UNPI, Observatoire des taxes foncières); rent under
 * the micro-foncier regime: 30% allowance, then income tax and social charges (CSG/CRDS…: 10% 1998, 15.5% from 2012,
 * 17.2% from 2018); unfurnished leases 3 years (Loi 89-462); early repayment at most 3% and six months' interest
 * (Code de la consommation, art. L313-47, from the Loi Scrivener 1979). */
const FR: PropRules = {
  costsLabel: "Co-ownership charges, taxe foncière, upkeep",
  tax: (v) => v * 0.004,
  rentTax: (g, _n, y) => scale("FR")(g * 0.7, y) + g * 0.7 * (y >= 2018 ? 0.172 : y >= 2012 ? 0.155 : y >= 2005 ? 0.11 : 0.1),
  lease: () => 3,
  prepay: (_y, _m, r = 0.05) => Math.min(0.03, r / 2),
  info: () => ({
    tax: tr("Taxe foncière: about one month's rent a year (≈ 0.4% of the value)"),
    rent: tr("Micro-foncier: 30% allowance, then income tax and social charges"),
    lease: tr("3 years unfurnished (Loi du 6 juillet 1989)"),
    prepay: tr("At most 3% of what you repay, and no more than six months' interest (Code de la consommation)"),
  }),
  own: true,
};
/** Germany: Grundsteuer on old assessed values, ≈ 0.2% of market value (Destatis, Grundsteuer revenue vs housing stock);
 * rent taxed as income after costs (§21 EStG); open-ended leases, the landlord needs a legal reason to end one (BGB §573),
 * taken as 10 years; fixed-rate loans owe compensation (Vorfälligkeitsentschädigung, BGB §490), none after 10 years (§489). */
const DE: PropRules = {
  costsLabel: "Service charges (Hausgeld), Grundsteuer, upkeep",
  tax: (v) => v * 0.002,
  rentTax: (_g, n, y) => scale("DE")(n, y),
  lease: () => 10,
  prepay: (_y, m) => (m < 120 ? 0.02 : 0),
  info: () => ({
    tax: tr("Grundsteuer: about 0.2% of the value a year"),
    rent: tr("Taxed as income after costs, interest and depreciation (§21 EStG)"),
    lease: tr("Open-ended: the landlord needs a legal reason to end it (BGB §573)"),
    prepay: tr("Compensation for the lost interest on a fixed rate (taken as 2%); nothing after 10 years (BGB §489)"),
  }),
  own: true,
};
/** Italy: ICI (1993–2011) and IMU (2012+) on the cadastral value, ≈ 0.3% of market value; rent: IRPEF on 85% of it until
 * 2011, then the cedolare secca, a flat 21% (D.Lgs. 23/2011); leases 4 + 4 years (L. 431/1998); no early-repayment fee
 * on home mortgages since the Bersani decree (DL 7/2007). */
const IT: PropRules = {
  costsLabel: "Condominium fees, ICI/IMU, upkeep",
  tax: (v) => v * 0.003,
  rentTax: (g, _n, y) => (y >= 2011 ? g * 0.21 : scale("IT")(g * 0.85, y)),
  lease: (y) => (y >= 1999 ? 8 : 4),
  prepay: (y) => (y >= 2007 ? 0 : 0.01),
  info: (y) => ({
    tax:
      y >= 2012
        ? tr("IMU on the cadastral value: about 0.3% of the market value")
        : tr("ICI on the cadastral value: about 0.3% of the market value"),
    rent: y >= 2011 ? tr("Cedolare secca: a flat 21% of the rent") : tr("IRPEF on 85% of the rent"),
    lease: y >= 1999 ? tr("4 + 4 years (Legge 431/1998)") : tr("4 years"),
    prepay: y >= 2007 ? tr("None on a home mortgage (Decreto Bersani, 2007)") : tr("About 1%"),
  }),
  own: true,
};
/** Portugal: Contribuição Autárquica until 2003 (≈ 0.8% of the old values), then IMI 0.3–0.45% (CIMI); rent: 28% flat
 * from 2013 (Lei 66-B/2012), IRS scale before; leases at least 1 year from 2019 (Lei 13/2019); early repayment at most
 * 0.5% variable, 2% fixed (DL 51/2007). */
const PT: PropRules = {
  costsLabel: "Condominium fees, IMI, upkeep",
  tax: (v, _m, y) => v * (y >= 2004 ? 0.004 : 0.008),
  rentTax: (_g, n, y) => (y >= 2013 ? Math.max(0, n) * 0.28 : scale("PT")(n, y)),
  lease: () => 1,
  prepay: (y) => (y >= 2007 ? 0.005 : 0.01),
  info: (y) => ({
    tax: y >= 2004 ? tr("IMI: 0.3–0.45% of the taxable value a year") : tr("Contribuição Autárquica: about 0.8% a year"),
    rent: y >= 2013 ? tr("A flat 28% of the rent after costs") : tr("Taxed as income at the IRS scale"),
    lease: y >= 2019 ? tr("At least 1 year (Lei 13/2019)") : tr("Agreed freely, usually a year"),
    prepay: y >= 2007 ? tr("At most 0.5% on a variable rate, 2% fixed (DL 51/2007)") : tr("About 1%"),
  }),
  own: true,
};
/** United Kingdom: council tax is the occupier's, so a let home's tenant pays it; rent taxed as income (ITTOIA 2005);
 * assured shorthold tenancies, 6 months minimum (Housing Act 1988/1996); early repayment charges in a fixed period
 * are the lender's (typically 1–5%, taken as 2% in the first 5 years). */
const GB: PropRules = {
  costsLabel: "Service charge, upkeep (the tenant pays council tax)",
  tax: () => 0,
  rentTax: (_g, n, y) => scale("GB")(n, y),
  lease: () => 1,
  prepay: (_y, m) => (m < 60 ? 0.02 : 0),
  info: () => ({
    tax: tr("Council tax: paid by whoever lives there, so your tenant pays it"),
    rent: tr("Taxed as income after costs"),
    lease: tr("Assured shorthold tenancy: 6 months at least (Housing Act 1988)"),
    prepay: tr("The lender's charge during a fixed or discount period (taken as 2% in the first 5 years)"),
  }),
  own: true,
};
/** Netherlands: OZB ≈ 0.1% of the WOZ value; from 2001 a let home is taxed in box 3 on a deemed return (4% × 30% = 1.2% of
 * its net value a year), not on the rent; open-ended leases with strong protection (BW 7:271), taken as 10 years;
 * mortgages let you repay 10–20% a year free, more costs the lender's interest difference (taken as 1%). */
const NL: PropRules = {
  costsLabel: "Owners' association (VvE), OZB, upkeep",
  tax: (v) => v * 0.001,
  rentTax: (_g, n, y, eq = 0) => (y >= 2001 ? (Math.max(0, eq) * 0.012) / 12 : scale("NL")(n, y)),
  lease: () => 10,
  prepay: () => 0.01,
  info: (y) => ({
    tax: tr("OZB, the municipal property tax: about 0.1% of the WOZ value"),
    rent: y >= 2001 ? tr("Box 3: a deemed return on the home's value, not the rent") : tr("Taxed as income"),
    lease: tr("Open-ended, with strong tenant protection (Burgerlijk Wetboek 7:271)"),
    prepay: tr("10–20% a year free; more pays the lender's interest difference (taken as 1%)"),
  }),
  own: true,
};
/** Ireland: Local Property Tax from 2013, 0.18% of value (Finance (Local Property Tax) Act 2012); rent taxed as income;
 * Part 4 tenancies, 4 years (RTA 2004) and 6 from 2016; no fee on variable-rate mortgages. */
const IE: PropRules = {
  costsLabel: "Management fees, Local Property Tax, upkeep",
  tax: (v, _m, y) => (y >= 2013 ? v * 0.0018 : 0),
  rentTax: (_g, n, y) => scale("IE")(n, y),
  lease: (y) => (y >= 2016 ? 6 : y >= 2004 ? 4 : 1),
  prepay: () => 0,
  info: (y) => ({
    tax: y >= 2013 ? tr("Local Property Tax: 0.18% of the value a year") : tr("No tax on homes this year"),
    rent: tr("Taxed as income after costs"),
    lease:
      y >= 2016
        ? tr("6 years (Residential Tenancies Act)")
        : y >= 2004
          ? tr("4 years (Residential Tenancies Act 2004)")
          : tr("Agreed freely"),
    prepay: tr("None on a variable rate"),
  }),
  own: true,
};
/** Romania: building tax ≈ 0.1% of the taxable value (Cod fiscal); rent: 16% on 60% of it (a 40% allowance) until 2017,
 * 10% from 2018, allowance 20% from 2023; no minimum lease; no fee on variable rates (OUG 50/2010). */
const RO: PropRules = {
  costsLabel: "Association fees, building tax, upkeep",
  tax: (v) => v * 0.001,
  rentTax: (g, _n, y) => g * (y >= 2023 ? 0.8 : 0.6) * (y >= 2018 ? 0.1 : y >= 2005 ? 0.16 : 0.2),
  lease: () => 1,
  prepay: (y) => (y >= 2010 ? 0 : 0.01),
  info: (y) => ({
    tax: tr("Building tax: about 0.1% of the taxable value a year"),
    rent:
      y >= 2023
        ? tr("10% of the rent after a 20% allowance")
        : y >= 2018
          ? tr("10% of the rent after a 40% allowance")
          : tr("16% of the rent after a 40% allowance"),
    lease: tr("No minimum"),
    prepay: y >= 2010 ? tr("None on a variable rate (OUG 50/2010)") : tr("About 1%"),
  }),
  own: true,
};
/** United States: property tax ≈ 1.1% of value a year on average (Tax Foundation, effective rates by state); rent taxed as
 * income (Schedule E); 1-year leases by custom; prepayment penalties rare, banned on most loans from 2014 (Dodd–Frank). */
const US: PropRules = {
  costsLabel: "HOA fees, property tax, upkeep",
  tax: (v) => v * 0.011,
  rentTax: (_g, n, y) => scale("US")(n, y),
  lease: () => 1,
  prepay: () => 0,
  info: () => ({
    tax: tr("Property tax: about 1.1% of the value a year on average"),
    rent: tr("Taxed as income after costs and depreciation (Schedule E)"),
    lease: tr("1 year by custom"),
    prepay: tr("Usually none (Dodd–Frank Act, 2014)"),
  }),
  own: true,
};
const OWN: Record<string, PropRules> = { FR, DE, IT, PT, GB, NL, IE, RO, US };
export const propRules = (cc: string): PropRules => (cc === "ES" ? ES : cc === "PL" ? PL : (OWN[cc] ?? fallback(cc)));
/** the cost labels, for the language files */
export const propRulesLabels = () => [
  tr("Community, IBI, upkeep"),
  tr("Housing association fees, property tax, upkeep"),
  tr("Community fees, property tax, upkeep"),
  tr("Co-ownership charges, taxe foncière, upkeep"),
  tr("Service charges (Hausgeld), Grundsteuer, upkeep"),
  tr("Condominium fees, ICI/IMU, upkeep"),
  tr("Condominium fees, IMI, upkeep"),
  tr("Service charge, upkeep (the tenant pays council tax)"),
  tr("Owners' association (VvE), OZB, upkeep"),
  tr("Management fees, Local Property Tax, upkeep"),
  tr("Association fees, building tax, upkeep"),
  tr("HOA fees, property tax, upkeep"),
];
