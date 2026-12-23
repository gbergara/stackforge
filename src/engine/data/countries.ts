import { WORLD } from "./world";
/** [M71] Country rules that change the economics of an office: corporate income tax, employer social security,
 *  how long it takes to set up, and what's special. Headline rates by year, from the OECD Tax Database,
 *  KPMG's corporate tax rate tables and national sources; small-company and startup regimes noted. */
export type Steps = [number, number][];
export const at = (t: Steps, y: number) => t.reduce((v, [yr, x]) => (y >= yr ? x : v), t[0][1]);
export interface Country {
  cc: string;
  l: string;
  /** corporate income tax on profits (%), by year */
  cit: Steps;
  /** employer social security on top of gross salary (%), by year */
  ss: Steps;
  /** days to register a company, by year */
  setup: Steps;
  notes: (y: number) => string[];
  /** taxed only when profits are paid out (Estonia from 2000): retained profits pay 0% */
  distributed?: (y: number) => boolean;
}
export const COUNTRIES: Record<string, Country> = {
  ES: {
    cc: "ES",
    l: "Spain",
    cit: [
      [1998, 30],
      [2008, 25],
    ],
    ss: [[1998, 30]],
    setup: [
      [1998, 45],
      [2010, 14],
      [2015, 7],
    ],
    notes: (y) => [
      y >= 2013
        ? "New companies: 15% for their first two profitable years (Ley 14/2013; Ley de Startups 2022: four years)"
        : "Small companies: reduced 30% rate (general 35%)",
      "Hiring and firing heavily regulated; 14 payments a year",
    ],
  },
  PT: {
    cc: "PT",
    l: "Portugal",
    cit: [
      [1998, 34],
      [2001, 30],
      [2004, 25],
      [2014, 23],
      [2015, 21],
    ],
    ss: [[1998, 23.75]],
    setup: [
      [1998, 60],
      [2005, 1],
    ],
    notes: (y) => [
      y >= 2005 ? "“Empresa na Hora”: a company in one hour (2005)" : "Slow notary-based registration",
      y >= 2009 ? "Non-habitual resident regime: low tax for newcomers (2009–2023)" : "",
    ],
  },
  DE: {
    cc: "DE",
    l: "Germany",
    cit: [
      [1998, 52],
      [2001, 38.6],
      [2008, 29.8],
    ],
    ss: [[1998, 21]],
    setup: [
      [1998, 45],
      [2008, 15],
    ],
    notes: () => ["Corporate tax plus municipal trade tax (Gewerbesteuer)", "GmbH needs €25,000 share capital (UG from 2008: €1)"],
  },
  GB: {
    cc: "GB",
    l: "United Kingdom",
    cit: [
      [1998, 31],
      [1999, 30],
      [2008, 28],
      [2011, 26],
      [2012, 24],
      [2013, 23],
      [2014, 21],
      [2015, 20],
      [2017, 19],
      [2023, 25],
    ],
    ss: [
      [1998, 12.2],
      [2001, 11.9],
      [2003, 12.8],
      [2011, 13.8],
      [2022, 15.05],
      [2023, 13.8],
      [2025, 15],
    ],
    setup: [
      [1998, 7],
      [2005, 1],
    ],
    notes: (y) => [
      "Small companies paid lower rates for most of this period",
      y >= 2020 && y < 2025
        ? "Brexit: EU staff need visas from 2021"
        : y >= 2021
          ? "Brexit: EU staff need visas"
          : "EU member: hire Europeans freely",
    ],
  },
  FR: {
    cc: "FR",
    l: "France",
    cit: [
      [1998, 41.6],
      [2000, 36.7],
      [2002, 34.4],
      [2018, 33.3],
      [2019, 31],
      [2020, 28],
      [2021, 26.5],
      [2022, 25],
    ],
    ss: [[1998, 45]],
    setup: [
      [1998, 40],
      [2008, 7],
    ],
    notes: (y) => [
      y >= 2004 ? "JEI status: young innovative companies pay less social security (2004)" : "Very high employer charges",
      "35-hour week from 2000",
    ],
  },
  PL: {
    cc: "PL",
    l: "Poland",
    cit: [
      [1998, 36],
      [1999, 34],
      [2000, 30],
      [2001, 28],
      [2004, 19],
    ],
    ss: [[1998, 20]],
    setup: [
      [1998, 60],
      [2012, 7],
    ],
    notes: (y) => [y >= 2004 ? "EU member from 2004" : "Not yet in the EU", "Many developers work as B2B contractors (flat 19% tax)"],
  },
  EE: {
    cc: "EE",
    l: "Estonia",
    cit: [
      [1998, 26],
      [2005, 24],
      [2006, 23],
      [2007, 22],
      [2008, 21],
      [2015, 20],
      [2025, 22],
    ],
    ss: [[1998, 33]],
    setup: [
      [1998, 30],
      [2001, 5],
      [2007, 1],
    ],
    distributed: (y) => y >= 2000,
    notes: (y) => [
      y >= 2000 ? "0% tax on profits you keep in the company: taxed only when paid out (since 2000)" : "26% on profits",
      y >= 2014 ? "e-Residency (Dec 2014): run the company online from anywhere" : y >= 2007 ? "Company registered online in hours" : "",
      y >= 2004 ? "EU member from 2004" : "",
    ],
  },
  UA: {
    cc: "UA",
    l: "Ukraine",
    cit: [
      [1998, 30],
      [2004, 25],
      [2011, 23],
      [2012, 21],
      [2013, 19],
      [2014, 18],
    ],
    ss: [
      [1998, 37.5],
      [2011, 37],
      [2015, 41],
      [2016, 22],
    ],
    setup: [
      [1998, 60],
      [2010, 21],
      [2016, 1],
    ],
    notes: (y) => [
      "Most developers work as sole entrepreneurs (FOP) at a 5% flat tax",
      y >= 2022 ? "Diia City (2022): 5% personal tax for IT staff, 9% or 18% on profits" : "",
      y >= 2022
        ? "Russia's full-scale invasion (2022): power cuts and air-raid alerts; men 18–60 can't leave the country"
        : y >= 2014
          ? "Crimea and the Donbas war (2014): currency crisis"
          : "",
    ],
  },
  IN: {
    cc: "IN",
    l: "India",
    cit: [
      [1998, 35],
      [2005, 30],
      [2019, 25],
    ],
    ss: [[1998, 12]],
    setup: [
      [1998, 90],
      [2015, 20],
      [2020, 7],
    ],
    notes: () => ["Huge English-speaking talent pool; software export zones (STPI) tax holidays until 2011"],
  },
  MX: {
    cc: "MX",
    l: "Mexico",
    cit: [
      [1998, 34],
      [1999, 35],
      [2003, 34],
      [2004, 33],
      [2005, 30],
      [2007, 28],
      [2010, 30],
    ],
    ss: [[1998, 25]],
    setup: [
      [1998, 60],
      [2016, 1],
    ],
    notes: () => ["Mandatory 10% profit sharing with employees (PTU)", "Same time zones as the US"],
  },
  AR: {
    cc: "AR",
    l: "Argentina",
    cit: [
      [1998, 33],
      [1999, 35],
      [2018, 30],
      [2021, 35],
    ],
    ss: [[1998, 24]],
    setup: [[1998, 60]],
    notes: (y) => [
      "Software law (2004–2019, then the knowledge economy law): tax breaks for software firms",
      y >= 2001 && y <= 2002 ? "2001 crisis: the corralito freezes bank accounts" : "High inflation and currency controls",
    ],
  },
};
for (const w of WORLD)
  COUNTRIES[w.cc] ??= { cc: w.cc, l: w.l, cit: w.cit, ss: w.ss, setup: w.setup, notes: w.notes, distributed: w.distributed };
export const countryOf = (cc: string) => COUNTRIES[cc] ?? COUNTRIES.ES;
export const citRate = (cc: string, y: number) => at(countryOf(cc).cit, y) / 100;
export const ssRate = (cc: string, y: number) => at(countryOf(cc).ss, y) / 100;
