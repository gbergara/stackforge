// [M88] The wider world: countries and cities beyond the original fifteen. For each country: corporate tax and employer
// social security by year (OECD Tax Database, KPMG/PwC tax summaries), days to set up a company (World Bank Doing Business
// 2004–2020), developer pay relative to Spain by year (Stack Overflow / Glassdoor / national statistics, converted at the
// year's exchange rate — currency crises included), severance and statutory holidays (ILO EPLex, national labour codes),
// public holidays (fixed dates and Easter-based; lunar and Islamic holidays are not modelled), and cities with office
// rents, prices and coworking desks (CBRE / JLL / Cushman & Wakefield, 2019).
import type { Steps } from "./countries";
import { parseCountries } from "./atlas/parse";
import { EUROPE } from "./atlas/europe";
import { ASIA } from "./atlas/asia";
import { AFRICA } from "./atlas/africa";
import { AMERICAS } from "./atlas/americas";

type Add = (label: string, v: number) => void;
export interface WorldCountry {
  cc: string;
  l: string;
  cit: Steps;
  ss: Steps;
  setup: Steps;
  notes: (y: number) => string[];
  distributed?: (y: number) => boolean;
  /** developer pay relative to Spain; the 2024 anchor = the first city's level */
  path: [number, number][];
  /** first names (women), first names (men), surnames */
  names: [string[], string[], string[]];
  /** statutory paid holiday, working days */
  vac: number | ((y: number) => number);
  /** severance + notice in lieu; returns the law's name. m = monthly pay, d = daily pay, yrs = years worked */
  sev: (yrs: number, m: number, d: number, y: number, add: Add) => string;
  /** the same as numbers, where that says it all: months of notice, weeks of pay per year worked, most months */
  terms?: [number, number, number];
  /** public holidays: "M-D" fixed dates, Easter codes (GF, EM, AS, WM, CC, HT, CM, CT; O-prefix = Orthodox), nth weekday "2Mon-1" / "LMon-5"; [from, to] years */
  hol: (string | [string, number, number?])[];
  /** relative size of the developer talent pool (weights remote applicants) */
  pool: number;
}
export interface WorldCity {
  id: string;
  l: string;
  cc: string;
  rent: number;
  price: number;
  desk: number;
  pay: number;
  cycle: "SPAIN" | "STEADY" | "BOOM" | "UA" | "UA_WEST" | "UA_EAST";
  areas?: [string, number][];
}

const wk = (yrs: number, n: number) => n * 7 * yrs; // n weeks per year, in days
export const WORLD: WorldCountry[] = [
  {
    cc: "NL",
    l: "Netherlands",
    cit: [
      [1998, 35],
      [2007, 25.5],
      [2011, 25],
      [2022, 25.8],
    ],
    ss: [
      [1998, 20],
      [2010, 18],
    ],
    setup: [
      [1998, 30],
      [2007, 7],
    ],
    pool: 3,
    notes: (y) => [
      y >= 2001 ? "30% ruling: tax-free allowance for skilled foreign hires (2001)" : "",
      "Innovation box: low tax on income from your own software (2007)",
    ],
    path: [
      [1998, 1.55],
      [2008, 1.5],
      [2015, 1.6],
      [2024, 1.65],
    ],
    names: [
      ["Sanne", "Fleur"],
      ["Daan", "Bram"],
      ["de Jong", "Jansen", "Visser", "Bakker"],
    ],
    vac: 20,
    sev: (yrs, m, _d, y, add) => {
      add("Notice paid in lieu", (yrs < 5 ? 1 : yrs < 10 ? 2 : yrs < 15 ? 3 : 4) * m);
      add(
        y >= 2015 ? "Transition payment: a third of a month per year (2015)" : "Court formula: about a month per year",
        (y >= 2015 ? 1 / 3 : 1) * m * yrs,
      );
      return "Dutch Civil Code (Burgerlijk Wetboek)";
    },
    hol: ["1-1", "GF", "EM", ["4-30", 1998, 2013], ["4-27", 2014], ["5-5", 1998], "AS", "WM", "12-25", "12-26"],
  },
  {
    cc: "IE",
    l: "Ireland",
    cit: [
      [1998, 32],
      [1999, 28],
      [2000, 24],
      [2001, 20],
      [2002, 16],
      [2003, 12.5],
      [2024, 15],
    ],
    ss: [
      [1998, 12],
      [2001, 10.75],
      [2024, 11.05],
    ],
    setup: [
      [1998, 21],
      [2010, 5],
    ],
    pool: 2,
    notes: (y) => [
      "12.5% tax on trading profits from 2003: Europe's headquarters for US tech",
      y >= 2016 ? "Knowledge Development Box (2016)" : "",
    ],
    path: [
      [1998, 1.45],
      [2007, 1.8],
      [2011, 1.6],
      [2024, 1.9],
    ],
    names: [
      ["Aoife", "Siobhán"],
      ["Cian", "Oisín"],
      ["Murphy", "Kelly", "Byrne", "Walsh"],
    ],
    vac: 20,
    sev: (yrs, m, _d, y, add) => {
      add("Notice paid in lieu", (yrs < 2 ? 0.25 : yrs < 5 ? 0.5 : yrs < 10 ? 1 : 1.5) * m);
      if (yrs >= 2)
        add(
          `Statutory redundancy: 2 weeks per year${y < 2012 ? " + 1 week" : ""}, capped at €600/week`,
          Math.min(600, (m * 12) / 52) * (2 * yrs + (y < 2012 ? 1 : 0)),
        );
      return "Redundancy Payments Acts";
    },
    hol: ["1-1", ["2-1", 2023], "3-17", "EM", "1Mon-5", "1Mon-6", "1Mon-8", "LMon-10", "12-25", "12-26"],
  },
  {
    cc: "BE",
    l: "Belgium",
    cit: [
      [1998, 40.2],
      [2003, 34],
      [2018, 29.6],
      [2020, 25],
    ],
    ss: [
      [1998, 33],
      [2016, 30],
      [2018, 27],
    ],
    setup: [
      [1998, 30],
      [2003, 4],
    ],
    pool: 1.2,
    notes: () => ["Notional interest deduction (2006–2017)", "Very high taxes on labour; company cars as pay"],
    path: [
      [1998, 1.45],
      [2008, 1.45],
      [2024, 1.5],
    ],
    names: [
      ["Lotte", "Manon"],
      ["Wout", "Thomas"],
      ["Peeters", "Janssens", "Maes", "Dubois"],
    ],
    vac: 20,
    sev: (yrs, m, d, y, add) => {
      add(
        y >= 2014
          ? "Notice paid in lieu (2014 single status: weeks by seniority)"
          : "Notice paid in lieu (Claeys formula: 3 months per 5 years)",
        y >= 2014 ? wk(1, Math.min(62, 3 * yrs + 3)) * d : 3 * Math.max(1, Math.ceil(yrs / 5)) * m,
      );
      return "Belgian employment law";
    },
    hol: ["1-1", "EM", "5-1", "AS", "WM", "7-21", "8-15", "11-1", "11-11", "12-25"],
  },
  {
    cc: "CH",
    l: "Switzerland",
    cit: [
      [1998, 25],
      [2007, 21.2],
      [2020, 19.7],
    ],
    ss: [[1998, 12.5]],
    setup: [
      [1998, 30],
      [2008, 10],
    ],
    pool: 1.2,
    notes: () => ["Low tax by canton; very high salaries", "Not in the EU: work permits for non-Europeans are scarce"],
    path: [
      [1998, 2.9],
      [2008, 3.0],
      [2011, 3.6],
      [2015, 3.7],
      [2024, 3.3],
    ],
    names: [
      ["Laura", "Nina"],
      ["Luca", "Noah"],
      ["Müller", "Meier", "Keller", "Weber"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 1 ? 1 : yrs < 10 ? 2 : 3) * m);
      if (yrs >= 20) add("Severance after 20 years (over 50s)", 2 * m);
      return "Swiss Code of Obligations";
    },
    hol: ["1-1", "1-2", "GF", "EM", "AS", "WM", "8-1", "12-25", "12-26"],
  },
  {
    cc: "AT",
    l: "Austria",
    cit: [
      [1998, 34],
      [2005, 25],
      [2023, 24],
      [2024, 23],
    ],
    ss: [
      [1998, 30],
      [2017, 29],
      [2020, 28],
    ],
    setup: [
      [1998, 30],
      [2010, 7],
    ],
    pool: 1,
    notes: (y) => [
      y >= 2003
        ? "“Abfertigung neu” (2003): severance pre-paid into a fund, 1.53% of pay"
        : "Old severance: 2 to 12 months' pay after 3+ years",
      "14 salaries a year",
    ],
    path: [
      [1998, 1.4],
      [2008, 1.4],
      [2024, 1.45],
    ],
    names: [
      ["Anna", "Katharina"],
      ["Lukas", "Tobias"],
      ["Gruber", "Huber", "Wagner", "Pichler"],
    ],
    vac: 25,
    sev: (yrs, m, _d, y, add) => {
      add("Notice paid in lieu", (yrs < 2 ? 1.5 : yrs < 5 ? 2 : yrs < 15 ? 3 : 4) * m);
      if (y < 2003 && yrs >= 3) add("Old Abfertigung", (yrs < 5 ? 2 : yrs < 10 ? 3 : yrs < 15 ? 4 : yrs < 20 ? 6 : 9) * m);
      return "Austrian employment law (AngG)";
    },
    hol: ["1-1", "1-6", "EM", "5-1", "AS", "WM", "CC", "8-15", "10-26", "11-1", "12-8", "12-25", "12-26"],
  },
  {
    cc: "SE",
    l: "Sweden",
    cit: [
      [1998, 28],
      [2009, 26.3],
      [2013, 22],
      [2019, 21.4],
      [2021, 20.6],
    ],
    ss: [
      [1998, 33],
      [2009, 31.42],
    ],
    setup: [
      [1998, 30],
      [2008, 7],
    ],
    pool: 2,
    notes: () => ["Spotify, Skype, Klarna: a startup powerhouse", "Strong unions and collective agreements"],
    path: [
      [1998, 1.6],
      [2008, 1.55],
      [2013, 1.75],
      [2024, 1.35],
    ],
    names: [
      ["Elsa", "Maja"],
      ["Oscar", "Erik"],
      ["Andersson", "Johansson", "Karlsson", "Nilsson"],
    ],
    vac: 25,
    sev: (yrs, m, _d, _y, add) => {
      add(
        "Notice paid in lieu (LAS: 1–6 months by tenure)",
        (yrs < 2 ? 1 : yrs < 4 ? 2 : yrs < 6 ? 3 : yrs < 8 ? 4 : yrs < 10 ? 5 : 6) * m,
      );
      return "Swedish Employment Protection Act (LAS)";
    },
    hol: ["1-1", "1-6", "GF", "EM", "5-1", "AS", ["WM", 1998, 2004], ["6-6", 2005], "6-24", "12-24", "12-25", "12-26", "12-31"],
  },
  {
    cc: "DK",
    l: "Denmark",
    cit: [
      [1998, 34],
      [1999, 32],
      [2001, 30],
      [2005, 28],
      [2007, 25],
      [2014, 24.5],
      [2015, 23.5],
      [2016, 22],
    ],
    ss: [[1998, 1.5]],
    setup: [
      [1998, 30],
      [2010, 2],
    ],
    pool: 1,
    notes: () => [
      "Flexicurity: easy to hire and fire, generous unemployment benefits",
      "Almost no employer social security: it's paid through income tax",
    ],
    path: [
      [1998, 1.9],
      [2008, 2.0],
      [2024, 2.0],
    ],
    names: [
      ["Freja", "Ida"],
      ["Mads", "Frederik"],
      ["Nielsen", "Jensen", "Hansen", "Pedersen"],
    ],
    vac: 25,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu (Salaried Employees Act)", (yrs < 0.5 ? 1 : yrs < 3 ? 3 : yrs < 6 ? 4 : yrs < 9 ? 5 : 6) * m);
      if (yrs >= 12) add("Severance after 12+ years", (yrs >= 18 ? 3 : yrs >= 15 ? 2 : 1) * m);
      return "Danish Salaried Employees Act (Funktionærloven)";
    },
    hol: ["1-1", "HT", "GF", "EM", ["GF+26", 1998, 2023], "AS", "WM", "12-25", "12-26"],
  },
  {
    cc: "NO",
    l: "Norway",
    cit: [
      [1998, 28],
      [2014, 27],
      [2016, 25],
      [2017, 24],
      [2018, 23],
      [2019, 22],
    ],
    ss: [[1998, 14.1]],
    setup: [
      [1998, 30],
      [2010, 7],
    ],
    pool: 0.8,
    notes: (y) => ["Oil wealth and high salaries", y >= 2014 ? "Weak krone since the 2014 oil-price fall" : ""],
    path: [
      [1998, 2.1],
      [2008, 2.3],
      [2013, 2.5],
      [2016, 1.9],
      [2024, 1.75],
    ],
    names: [
      ["Nora", "Ingrid"],
      ["Jakob", "Henrik"],
      ["Hansen", "Johansen", "Olsen", "Larsen"],
    ],
    vac: 21,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 5 ? 1 : yrs < 10 ? 2 : 3) * m);
      return "Norwegian Working Environment Act";
    },
    hol: ["1-1", "HT", "GF", "EM", "5-1", "5-17", "AS", "WM", "12-25", "12-26"],
  },
  {
    cc: "FI",
    l: "Finland",
    cit: [
      [1998, 28],
      [2000, 29],
      [2005, 26],
      [2012, 24.5],
      [2014, 20],
    ],
    ss: [
      [1998, 25],
      [2010, 22],
      [2020, 20],
    ],
    setup: [
      [1998, 30],
      [2010, 7],
    ],
    pool: 1,
    notes: (y) => [y < 2012 ? "Nokia's home: a deep pool of mobile engineers" : "After Nokia: Supercell, Rovio, a games scene", ""],
    path: [
      [1998, 1.4],
      [2008, 1.45],
      [2024, 1.45],
    ],
    names: [
      ["Aino", "Emma"],
      ["Eetu", "Juho"],
      ["Korhonen", "Virtanen", "Mäkinen", "Nieminen"],
    ],
    vac: 25,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu (14 days to 6 months)", (yrs < 1 ? 0.5 : yrs < 4 ? 1 : yrs < 8 ? 2 : yrs < 12 ? 4 : 6) * m);
      return "Finnish Employment Contracts Act";
    },
    hol: ["1-1", "1-6", "GF", "EM", "5-1", "AS", "6-20", "6-21", "11-1", "12-6", "12-24", "12-25", "12-26"],
  },
  {
    cc: "CZ",
    l: "Czechia",
    cit: [
      [1998, 35],
      [1999, 31],
      [2004, 28],
      [2005, 26],
      [2006, 24],
      [2008, 21],
      [2009, 20],
      [2010, 19],
      [2024, 21],
    ],
    ss: [
      [1998, 35],
      [2009, 34],
      [2024, 33.8],
    ],
    setup: [
      [1998, 60],
      [2010, 15],
    ],
    pool: 1.5,
    notes: (y) => [y >= 2004 ? "EU member from 2004" : "Not yet in the EU", "Avast, JetBrains (Prague office): strong engineering schools"],
    path: [
      [1998, 0.3],
      [2008, 0.45],
      [2014, 0.5],
      [2024, 0.7],
    ],
    names: [
      ["Tereza", "Eliška"],
      ["Jakub", "Tomáš"],
      ["Novák", "Svoboda", "Dvořák", "Černý"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", 2 * m);
      add("Severance (1–3 months by tenure)", (yrs < 1 ? 1 : yrs < 2 ? 2 : 3) * m);
      return "Czech Labour Code";
    },
    hol: ["1-1", ["GF", 2016], "EM", "5-1", "5-8", "7-5", "7-6", "9-28", "10-28", "11-17", "12-24", "12-25", "12-26"],
  },
  {
    cc: "HU",
    l: "Hungary",
    cit: [
      [1998, 18],
      [2004, 16],
      [2010, 19],
      [2017, 9],
    ],
    ss: [
      [1998, 40],
      [2009, 32],
      [2012, 28.5],
      [2017, 22],
      [2019, 17.5],
      [2022, 13],
    ],
    setup: [
      [1998, 60],
      [2008, 7],
    ],
    pool: 1,
    notes: (y) => [y >= 2017 ? "9% corporate tax: the EU's lowest (2017)" : "", y >= 2004 ? "EU member from 2004 (keeps the forint)" : ""],
    path: [
      [1998, 0.28],
      [2008, 0.45],
      [2014, 0.42],
      [2024, 0.55],
    ],
    names: [
      ["Eszter", "Réka"],
      ["Bence", "Máté"],
      ["Nagy", "Kovács", "Tóth", "Szabó"],
    ],
    vac: 21,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 3 ? 1 : yrs < 5 ? 1.2 : yrs < 8 ? 1.5 : 2) * m);
      if (yrs >= 3) add("Severance (1–6 months after 3+ years)", (yrs < 5 ? 1 : yrs < 10 ? 2 : yrs < 15 ? 3 : yrs < 20 ? 4 : 5) * m);
      return "Hungarian Labour Code";
    },
    hol: ["1-1", "3-15", ["GF", 2017], "EM", "5-1", "WM", "8-20", "10-23", "11-1", "12-25", "12-26"],
  },
  {
    cc: "LT",
    l: "Lithuania",
    cit: [
      [1998, 29],
      [2002, 15],
      [2006, 19],
      [2007, 18],
      [2008, 15],
      [2009, 20],
      [2010, 15],
      [2025, 16],
    ],
    ss: [
      [1998, 31],
      [2019, 1.8],
    ],
    setup: [
      [1998, 30],
      [2010, 3],
    ],
    pool: 0.6,
    notes: (y) => [y >= 2019 ? "2019 reform: social security moved onto the employee" : "", "Vinted, Nord Security: a fast-growing scene"],
    path: [
      [1998, 0.2],
      [2008, 0.38],
      [2010, 0.33],
      [2024, 0.6],
    ],
    names: [
      ["Gabija", "Austėja"],
      ["Lukas", "Matas"],
      ["Kazlauskas", "Jankauskas", "Petrauskas", "Stankevičius"],
    ],
    vac: 20,
    sev: (yrs, m, _d, y, add) => {
      add("Notice paid in lieu", (yrs < 1 ? 0.5 : 1) * m);
      add(
        y >= 2017 ? "Severance: 2 months (2017 Labour Code)" : "Severance: 1–6 months by tenure",
        y >= 2017 ? 2 * m : (yrs < 1 ? 1 : yrs < 5 ? 2 : yrs < 10 ? 3 : 5) * m,
      );
      return "Lithuanian Labour Code";
    },
    hol: ["1-1", "2-16", "3-11", "EM", "5-1", "6-24", "7-6", "8-15", "11-1", ["11-2", 2020], "12-24", "12-25", "12-26"],
  },
  {
    cc: "LV",
    l: "Latvia",
    cit: [
      [1998, 25],
      [2002, 22],
      [2003, 19],
      [2004, 15],
      [2018, 20],
    ],
    ss: [
      [1998, 28],
      [2003, 24],
      [2014, 23.6],
      [2019, 24.1],
      [2021, 23.6],
    ],
    setup: [
      [1998, 30],
      [2010, 5],
    ],
    pool: 0.4,
    distributed: (y) => y >= 2018,
    notes: (y) => [y >= 2018 ? "Estonian-style tax: 0% on retained profits (2018)" : "", y >= 2014 ? "Euro from 2014" : ""],
    path: [
      [1998, 0.2],
      [2008, 0.38],
      [2010, 0.32],
      [2024, 0.55],
    ],
    names: [
      ["Anna", "Elīza"],
      ["Roberts", "Kārlis"],
      ["Bērziņš", "Kalniņš", "Ozoliņš", "Jansons"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", 1 * m);
      add("Severance (1–4 months by tenure)", (yrs < 5 ? 1 : yrs < 10 ? 2 : yrs < 20 ? 3 : 4) * m);
      return "Latvian Labour Law";
    },
    hol: ["1-1", "GF", "EM", "5-1", "5-4", "6-23", "6-24", "11-18", "12-24", "12-25", "12-26", "12-31"],
  },
  {
    cc: "BG",
    l: "Bulgaria",
    cit: [
      [1998, 37],
      [2000, 32.5],
      [2001, 28],
      [2002, 23.5],
      [2004, 19.5],
      [2005, 15],
      [2007, 10],
    ],
    ss: [
      [1998, 37],
      [2007, 28],
      [2010, 18.9],
    ],
    setup: [
      [1998, 60],
      [2008, 7],
    ],
    pool: 0.8,
    notes: (y) => [y >= 2007 ? "10% flat tax on profits and income (2007/08)" : "", y >= 2007 ? "EU member from 2007" : ""],
    path: [
      [1998, 0.12],
      [2008, 0.25],
      [2016, 0.32],
      [2024, 0.5],
    ],
    names: [
      ["Maria", "Viktoria"],
      ["Georgi", "Nikolay"],
      ["Ivanov", "Georgiev", "Dimitrov", "Petrov"],
    ],
    vac: 20,
    sev: (_yrs, m, _d, _y, add) => {
      add("Notice paid in lieu (30 days)", m);
      add("Unemployment compensation (1 month)", m);
      return "Bulgarian Labour Code";
    },
    hol: ["1-1", "3-3", "OGF", "OEM", "5-1", "5-6", "5-24", "9-6", "9-22", "12-24", "12-25", "12-26"],
  },
  {
    cc: "RS",
    l: "Serbia",
    cit: [
      [1998, 20],
      [2002, 14],
      [2003, 10],
      [2013, 15],
    ],
    ss: [
      [1998, 18],
      [2019, 16.7],
      [2021, 15.15],
    ],
    setup: [
      [1998, 60],
      [2009, 5],
    ],
    pool: 0.6,
    notes: () => ["Not in the EU; low costs and strong maths schools", "Many developers work as entrepreneurs (paušal flat tax)"],
    path: [
      [1998, 0.15],
      [2008, 0.25],
      [2016, 0.3],
      [2024, 0.45],
    ],
    names: [
      ["Milica", "Jelena"],
      ["Nikola", "Stefan"],
      ["Jovanović", "Petrović", "Nikolić", "Marković"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("Severance: a third of a month per year", (m * yrs) / 3);
      return "Serbian Labour Law";
    },
    hol: ["1-1", "1-2", "1-7", "2-15", "2-16", "OGF", "OEM", "5-1", "5-2", "11-11"],
  },
  {
    cc: "HR",
    l: "Croatia",
    cit: [
      [1998, 35],
      [2001, 20],
      [2017, 18],
    ],
    ss: [
      [1998, 17.2],
      [2019, 16.5],
    ],
    setup: [
      [1998, 60],
      [2012, 7],
    ],
    pool: 0.4,
    notes: (y) => [y >= 2013 ? "EU member from 2013; euro from 2023" : "", "Infobip, Rimac: home-grown tech"],
    path: [
      [1998, 0.4],
      [2008, 0.5],
      [2014, 0.45],
      [2024, 0.6],
    ],
    names: [
      ["Ana", "Petra"],
      ["Luka", "Ivan"],
      ["Horvat", "Kovačević", "Babić", "Marić"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 1 ? 0.5 : yrs < 2 ? 1 : yrs < 5 ? 1.5 : yrs < 10 ? 2 : 3) * m);
      if (yrs >= 2) add("Severance: a third of a month per year (max 6)", Math.min(6, yrs / 3) * m);
      return "Croatian Labour Act";
    },
    hol: [
      "1-1",
      "1-6",
      "EM",
      "5-1",
      ["5-30", 2020],
      "CC",
      "6-22",
      ["6-25", 1998, 2019],
      "8-5",
      "8-15",
      "11-1",
      ["11-18", 2020],
      "12-25",
      "12-26",
    ],
  },
  {
    cc: "GR",
    l: "Greece",
    cit: [
      [1998, 35],
      [2004, 32],
      [2005, 29],
      [2007, 25],
      [2010, 24],
      [2011, 20],
      [2013, 26],
      [2015, 29],
      [2019, 28],
      [2020, 24],
      [2021, 22],
    ],
    ss: [
      [1998, 28],
      [2016, 25],
      [2020, 22.3],
    ],
    setup: [
      [1998, 60],
      [2011, 5],
    ],
    pool: 0.6,
    notes: (y) => [y >= 2010 && y <= 2018 ? "Debt crisis: bailouts, capital controls in 2015" : "", "14 salaries a year"],
    path: [
      [1998, 0.8],
      [2008, 0.95],
      [2013, 0.65],
      [2024, 0.7],
    ],
    names: [
      ["Eleni", "Katerina"],
      ["Giorgos", "Dimitris"],
      ["Papadopoulos", "Georgiou", "Nikolaou", "Ioannou"],
    ],
    vac: 20,
    sev: (yrs, m, _d, y, add) => {
      add(
        y >= 2012 ? "Severance (2012 reform: up to 12 months)" : "Severance (up to 24 months)",
        Math.min(y >= 2012 ? 12 : 24, Math.max(1, yrs)) * m,
      );
      return "Greek labour law";
    },
    hol: ["1-1", "1-6", "OCM", "3-25", "OGF", "OEM", "5-1", "OWM", "8-15", "10-28", "12-25", "12-26"],
  },
  {
    cc: "TR",
    l: "Turkey",
    cit: [
      [1998, 30],
      [2006, 20],
      [2018, 22],
      [2021, 25],
      [2022, 23],
      [2023, 25],
    ],
    ss: [
      [1998, 22.5],
      [2008, 20.5],
    ],
    setup: [
      [1998, 30],
      [2008, 6],
    ],
    pool: 2,
    notes: (y) => [
      y >= 2018
        ? "The lira lost most of its value 2018–2023: cheap in euros, high inflation"
        : y >= 2001 && y <= 2002
          ? "2001 banking crisis"
          : "",
      "Peak, Getir, Trendyol: a big mobile market",
    ],
    path: [
      [1998, 0.45],
      [2000, 0.5],
      [2001, 0.25],
      [2008, 0.45],
      [2013, 0.55],
      [2018, 0.32],
      [2021, 0.22],
      [2024, 0.4],
    ],
    names: [
      ["Elif", "Zeynep"],
      ["Mehmet", "Emre"],
      ["Yılmaz", "Kaya", "Demir", "Şahin"],
    ],
    vac: 14,
    sev: (yrs, _m, d, _y, add) => {
      add("Notice paid in lieu (2–8 weeks)", wk(1, yrs < 0.5 ? 2 : yrs < 1.5 ? 4 : yrs < 3 ? 6 : 8) * d);
      if (yrs >= 1) add("Kıdem: 30 days' pay per year", 30 * d * yrs);
      return "Turkish Labour Law No. 4857";
    },
    hol: ["1-1", "4-23", "5-1", "5-19", ["7-15", 2017], "8-30", "10-29"],
  },
  {
    cc: "IL",
    l: "Israel",
    cit: [
      [1998, 36],
      [2004, 35],
      [2005, 34],
      [2006, 31],
      [2007, 29],
      [2008, 27],
      [2009, 26],
      [2010, 25],
      [2011, 24],
      [2012, 25],
      [2014, 26.5],
      [2016, 25],
      [2017, 24],
      [2018, 23],
    ],
    ss: [
      [1998, 5],
      [2009, 5.9],
      [2015, 7.6],
    ],
    setup: [
      [1998, 30],
      [2010, 7],
    ],
    pool: 1.5,
    notes: () => ["Startup nation: more startups per person than anywhere", "Work week Sunday to Thursday"],
    path: [
      [1998, 1.4],
      [2008, 1.5],
      [2015, 2.0],
      [2024, 2.4],
    ],
    names: [
      ["Noa", "Tamar"],
      ["Yonatan", "Itai"],
      ["Cohen", "Levi", "Mizrahi", "Peretz"],
    ],
    vac: (y) => (y >= 2017 ? 12 : 10),
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 1 ? 0.5 : 1) * m);
      if (yrs >= 1) add("Severance: one month per year", m * yrs);
      return "Israeli Severance Pay Law";
    },
    hol: [],
  },
  {
    cc: "US",
    l: "United States",
    cit: [
      [1998, 40.7],
      [2018, 28],
    ],
    ss: [[1998, 8.5]],
    setup: [
      [1998, 7],
      [2005, 1],
    ],
    pool: 10,
    notes: (y) => [
      "Federal plus state tax (California shown)",
      "At-will employment: no notice, no severance",
      "Employers also pay health insurance (not modelled)",
      y >= 2001 && y <= 2002 ? "Dot-com bust" : "",
    ],
    path: [
      [1998, 3.0],
      [2000, 3.6],
      [2008, 2.7],
      [2014, 3.4],
      [2015, 4.0],
      [2022, 4.6],
      [2024, 4.4],
    ],
    names: [
      ["Emily", "Madison"],
      ["Ethan", "Tyler"],
      ["Smith", "Johnson", "Brown", "Miller"],
    ],
    vac: 10,
    sev: () => "at-will employment (no statutory notice or severance)",
    hol: ["1-1", "3Mon-1", "3Mon-2", "LMon-5", ["6-19", 2021], "7-4", "1Mon-9", "2Mon-10", "11-11", "4Thu-11", "12-25"],
  },
  {
    cc: "CA",
    l: "Canada",
    cit: [
      [1998, 44.6],
      [2001, 42.1],
      [2004, 36.1],
      [2010, 31],
      [2011, 28.3],
      [2012, 26.5],
    ],
    ss: [[1998, 7]],
    setup: [
      [1998, 7],
      [2010, 1],
    ],
    pool: 3,
    notes: () => ["Ontario rates shown; SR&ED tax credits refund much of R&D pay", "Same time zones as the US; easier visas"],
    path: [
      [1998, 1.5],
      [2008, 1.9],
      [2012, 1.95],
      [2016, 1.6],
      [2024, 1.65],
    ],
    names: [
      ["Chloé", "Sarah"],
      ["Liam", "William"],
      ["Tremblay", "Martin", "Roy", "Wilson"],
    ],
    vac: 10,
    sev: (yrs, _m, d, _y, add) => {
      add("Notice paid in lieu: 1 week per year (max 8)", wk(1, Math.max(1, Math.min(8, Math.floor(yrs)))) * d);
      return "Ontario Employment Standards Act";
    },
    hol: ["1-1", ["3Mon-2", 2008], "GF", "LMon-5*", "7-1", "1Mon-8", "1Mon-9", "2Mon-10", "12-25", "12-26"],
  },
  {
    cc: "CO",
    l: "Colombia",
    cit: [
      [1998, 35],
      [2003, 38.5],
      [2007, 34],
      [2008, 33],
      [2013, 25],
      [2019, 33],
      [2020, 32],
      [2021, 31],
      [2022, 35],
    ],
    ss: [
      [1998, 29],
      [2013, 20],
    ],
    setup: [
      [1998, 50],
      [2012, 7],
    ],
    pool: 1.2,
    notes: (y) => [y >= 2010 ? "Medellín reinvented: from violence to an innovation hub" : "", "Same time zones as US clients"],
    path: [
      [1998, 0.25],
      [2008, 0.3],
      [2013, 0.33],
      [2016, 0.25],
      [2024, 0.32],
    ],
    names: [
      ["Valentina", "Daniela"],
      ["Santiago", "Sebastián"],
      ["Rodríguez", "Gómez", "Restrepo", "Vargas"],
    ],
    vac: 15,
    sev: (yrs, _m, d, _y, add) => {
      add("Unjust dismissal: 30 days, then 20 days per extra year", yrs < 1 ? 30 * d : (30 + 20 * (yrs - 1)) * d);
      return "Colombian Labour Code";
    },
    hol: ["1-1", "2Mon-1", "HT", "GF", "5-1", "7-20", "8-7", "12-8", "12-25"],
  },
  {
    cc: "CL",
    l: "Chile",
    cit: [
      [1998, 15],
      [2002, 16],
      [2003, 16.5],
      [2004, 17],
      [2011, 20],
      [2014, 21],
      [2015, 22.5],
      [2016, 24],
      [2017, 25.5],
      [2018, 27],
    ],
    ss: [[1998, 3]],
    setup: [
      [1998, 30],
      [2013, 1],
    ],
    pool: 0.6,
    notes: (y) => [y >= 2010 ? "Start-Up Chile (2010): grants for founders from abroad" : "", "Pensions are paid by employees (AFP)"],
    path: [
      [1998, 0.4],
      [2008, 0.45],
      [2013, 0.55],
      [2016, 0.45],
      [2024, 0.45],
    ],
    names: [
      ["Catalina", "Javiera"],
      ["Benjamín", "Vicente"],
      ["Muñoz", "Rojas", "Contreras", "Silva"],
    ],
    vac: 15,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", m);
      if (yrs >= 1) add("One month per year (max 11)", Math.min(11, Math.floor(yrs)) * m);
      return "Chilean Labour Code";
    },
    hol: ["1-1", "GF", "5-1", "5-21", "6-29", "7-16", "8-15", "9-18", "9-19", "10-12", "11-1", "12-8", "12-25"],
  },
  {
    cc: "UY",
    l: "Uruguay",
    cit: [
      [1998, 30],
      [2007, 25],
    ],
    ss: [[1998, 12.6]],
    setup: [
      [1998, 60],
      [2016, 1],
    ],
    pool: 0.3,
    notes: () => ["Software exports are tax-exempt", "Ceibal (2007): a laptop for every child"],
    path: [
      [1998, 0.45],
      [2003, 0.3],
      [2013, 0.5],
      [2024, 0.6],
    ],
    names: [
      ["Lucía", "Martina"],
      ["Joaquín", "Facundo"],
      ["Pereira", "Rodríguez", "Fernández", "Sosa"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("One month per year (max 6)", Math.min(6, Math.max(1, Math.ceil(yrs))) * m);
      return "Uruguayan labour law";
    },
    hol: ["1-1", "1-6", "CM", "CT", "HT", "GF", "5-1", "7-18", "8-25", "12-25"],
  },
  {
    cc: "PH",
    l: "Philippines",
    cit: [
      [1998, 34],
      [2000, 32],
      [2009, 30],
      [2021, 25],
    ],
    ss: [
      [1998, 8],
      [2025, 10],
    ],
    setup: [
      [1998, 60],
      [2019, 30],
    ],
    pool: 3,
    notes: () => ["Outsourcing hub: support and QA at scale", "English-speaking workforce"],
    path: [
      [1998, 0.12],
      [2008, 0.15],
      [2024, 0.2],
    ],
    names: [
      ["Maria", "Angelica"],
      ["John Paul", "Mark"],
      ["Santos", "Reyes", "Cruz", "Bautista"],
    ],
    vac: 5,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice (30 days)", m);
      add("Redundancy: one month per year", Math.max(1, Math.ceil(yrs)) * m);
      return "Philippine Labor Code";
    },
    hol: ["1-1", "HT", "GF", "4-9", "5-1", "6-12", "LMon-8", "11-30", "12-25", "12-30"],
  },
  {
    cc: "VN",
    l: "Vietnam",
    cit: [
      [1998, 32],
      [2004, 28],
      [2009, 25],
      [2014, 22],
      [2016, 20],
    ],
    ss: [
      [1998, 17],
      [2014, 22],
      [2018, 21.5],
    ],
    setup: [
      [1998, 60],
      [2015, 5],
    ],
    pool: 2,
    notes: () => ["Fast-growing outsourcing and engineering hub", "Tết (lunar new year) closes the country for a week: not modelled"],
    path: [
      [1998, 0.06],
      [2008, 0.12],
      [2018, 0.2],
      [2024, 0.25],
    ],
    names: [
      ["Linh", "Trang"],
      ["Minh", "Huy"],
      ["Nguyễn", "Trần", "Lê", "Phạm"],
    ],
    vac: 12,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice (30–45 days)", 1.5 * m);
      add("Job-loss allowance: one month per year (min 2)", Math.max(2, yrs) * m);
      return "Vietnamese Labour Code";
    },
    hol: ["1-1", "4-30", "5-1", "9-2"],
  },
  {
    cc: "SG",
    l: "Singapore",
    cit: [
      [1998, 26],
      [2001, 24.5],
      [2002, 22],
      [2005, 20],
      [2008, 18],
      [2010, 17],
    ],
    ss: [
      [1998, 20],
      [1999, 10],
      [2001, 16],
      [2003, 13],
      [2007, 14.5],
      [2016, 17],
    ],
    setup: [
      [1998, 7],
      [2005, 1],
    ],
    pool: 0.8,
    notes: () => ["Asia's business hub; most startups pay little tax at first", "CPF: employer pension contributions (citizens and PRs)"],
    path: [
      [1998, 1.5],
      [2008, 1.5],
      [2014, 1.9],
      [2024, 2.2],
    ],
    names: [
      ["Wei Ling", "Hui Min"],
      ["Jun Jie", "Wei Jie"],
      ["Tan", "Lim", "Lee", "Ng"],
    ],
    vac: 7,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 2 ? 0.25 : yrs < 5 ? 0.5 : 1) * m);
      return "Singapore Employment Act";
    },
    hol: ["1-1", "GF", "5-1", "8-9", "12-25"],
  },
  {
    cc: "JP",
    l: "Japan",
    cit: [
      [1998, 46.4],
      [1999, 40.9],
      [2012, 38],
      [2015, 33],
      [2016, 30.9],
      [2018, 29.7],
    ],
    ss: [
      [1998, 13],
      [2017, 15.5],
    ],
    setup: [
      [1998, 30],
      [2010, 20],
    ],
    pool: 2,
    notes: (y) => ["Lifetime employment culture: dismissals are rare and hard", y >= 2013 ? "Abenomics: a much weaker yen" : ""],
    path: [
      [1998, 2.2],
      [2008, 2.0],
      [2012, 2.4],
      [2015, 1.6],
      [2024, 1.25],
    ],
    names: [
      ["Yui", "Haruka"],
      ["Haruto", "Ren"],
      ["Satō", "Suzuki", "Takahashi", "Tanaka"],
    ],
    vac: 10,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu (30 days)", m);
      add("Settlement customary to avoid an unfair-dismissal claim", Math.min(12, 3 + yrs) * m * 0.5);
      return "Japanese Labour Standards Act";
    },
    hol: [
      "1-1",
      "2Mon-1",
      "2-11",
      ["2-23", 2020],
      "3-20",
      "4-29",
      "5-3",
      "5-4",
      "5-5",
      "3Mon-7",
      ["8-11", 2016],
      "3Mon-9",
      "9-23",
      "2Mon-10",
      "11-3",
      "11-23",
      ["12-23", 1998, 2018],
    ],
  },
  {
    cc: "AU",
    l: "Australia",
    cit: [
      [1998, 36],
      [2001, 34],
      [2002, 30],
    ],
    ss: [
      [1998, 6],
      [2002, 9],
      [2014, 9.5],
      [2021, 10],
      [2022, 10.5],
      [2023, 11],
      [2025, 12],
    ],
    setup: [
      [1998, 7],
      [2005, 2],
    ],
    pool: 1.5,
    notes: () => ["Superannuation: employer-paid pensions on top of salary", "Atlassian, Canva: home-grown giants"],
    path: [
      [1998, 1.5],
      [2001, 1.3],
      [2008, 1.9],
      [2012, 2.4],
      [2016, 1.8],
      [2024, 1.8],
    ],
    names: [
      ["Charlotte", "Mia"],
      ["Jack", "Lachlan"],
      ["Smith", "Jones", "Williams", "Nguyen"],
    ],
    vac: 20,
    sev: (yrs, _m, d, y, add) => {
      add("Notice paid in lieu (1–4 weeks)", wk(1, yrs < 1 ? 1 : yrs < 3 ? 2 : yrs < 5 ? 3 : 4) * d);
      if (yrs >= 1 && y >= 2010)
        add(
          "Redundancy pay (NES scale, 4–16 weeks)",
          wk(
            1,
            yrs < 2
              ? 4
              : yrs < 3
                ? 6
                : yrs < 4
                  ? 7
                  : yrs < 5
                    ? 8
                    : yrs < 6
                      ? 10
                      : yrs < 7
                        ? 11
                        : yrs < 8
                          ? 13
                          : yrs < 9
                            ? 14
                            : yrs < 10
                              ? 16
                              : 12,
          ) * d,
        );
      return "Fair Work Act (National Employment Standards)";
    },
    hol: ["1-1", "1-26", "GF", "EM", "4-25", "2Mon-6", "12-25", "12-26"],
  },
  {
    cc: "ZA",
    l: "South Africa",
    cit: [
      [1998, 35],
      [2000, 30],
      [2006, 29],
      [2008, 28],
      [2023, 27],
    ],
    ss: [[1998, 2]],
    setup: [
      [1998, 60],
      [2015, 5],
    ],
    pool: 1,
    notes: (y) => ["Cape Town: English-speaking, European time zone", y >= 2008 ? "Load shedding: scheduled power cuts" : ""],
    path: [
      [1998, 0.5],
      [2002, 0.35],
      [2008, 0.5],
      [2016, 0.38],
      [2024, 0.35],
    ],
    names: [
      ["Thandiwe", "Lerato"],
      ["Sipho", "Pieter"],
      ["Nkosi", "Botha", "Dlamini", "van der Merwe"],
    ],
    vac: 15,
    sev: (yrs, _m, d, _y, add) => {
      add("Notice paid in lieu (1–4 weeks)", wk(1, yrs < 0.5 ? 1 : yrs < 1 ? 2 : 4) * d);
      add("Severance: one week per year", wk(yrs, 1) * d);
      return "Basic Conditions of Employment Act";
    },
    hol: ["1-1", "3-21", "GF", "EM", "4-27", "5-1", "6-16", "8-9", "9-24", "12-16", "12-25", "12-26"],
  },
  {
    cc: "KE",
    l: "Kenya",
    cit: [
      [1998, 32.5],
      [2000, 30],
    ],
    ss: [[1998, 5]],
    setup: [
      [1998, 60],
      [2018, 7],
    ],
    pool: 0.8,
    notes: (y) => [y >= 2007 ? "M-Pesa (2007): mobile money first" : "", "Nairobi's “Silicon Savannah”"],
    path: [
      [1998, 0.1],
      [2014, 0.15],
      [2024, 0.18],
    ],
    names: [
      ["Wanjiru", "Akinyi"],
      ["Kamau", "Otieno"],
      ["Mwangi", "Odhiambo", "Kiprop", "Njoroge"],
    ],
    vac: 21,
    sev: (yrs, m, d, _y, add) => {
      add("Notice paid in lieu", m);
      add("Redundancy: 15 days per year", 15 * d * Math.max(1, yrs));
      return "Kenyan Employment Act";
    },
    hol: ["1-1", "GF", "EM", "5-1", "6-1", ["10-10", 2018], "10-20", "12-12", "12-25", "12-26"],
  },
  {
    cc: "EG",
    l: "Egypt",
    cit: [
      [1998, 40],
      [2005, 20],
      [2014, 25],
      [2016, 22.5],
    ],
    ss: [
      [1998, 26],
      [2020, 18.75],
    ],
    setup: [
      [1998, 60],
      [2018, 1],
    ],
    pool: 1.5,
    notes: (y) => [y >= 2016 ? "2016 and 2022–24 devaluations: very cheap in euros" : "", "Large pool of engineering graduates"],
    path: [
      [1998, 0.18],
      [2003, 0.12],
      [2010, 0.18],
      [2017, 0.08],
      [2024, 0.07],
    ],
    names: [
      ["Nour", "Salma"],
      ["Omar", "Youssef"],
      ["Hassan", "Mostafa", "Ibrahim", "Mahmoud"],
    ],
    vac: 21,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu", (yrs < 10 ? 2 : 3) * m);
      add("Compensation: two months per year (unfair dismissal)", 2 * m * Math.max(1, yrs));
      return "Egyptian Labour Law 12/2003";
    },
    hol: ["1-7", "1-25", "4-25", "5-1", "6-30", "7-23", "10-6"],
  },
  {
    cc: "AE",
    l: "United Arab Emirates",
    cit: [
      [1998, 0],
      [2023, 9],
    ],
    ss: [[1998, 0]],
    setup: [
      [1998, 60],
      [2015, 5],
    ],
    pool: 0.8,
    notes: (y) => [
      "No personal income tax",
      y >= 2023 ? "9% corporate tax from 2023" : "No corporate tax for most companies",
      "Free zones: 100% foreign ownership",
    ],
    path: [
      [1998, 1.6],
      [2008, 1.7],
      [2024, 1.9],
    ],
    names: [
      ["Fatima", "Mariam"],
      ["Ahmed", "Khalid"],
      ["Al Mansouri", "Al Hashimi", "Haddad", "Khoury"],
    ],
    vac: 22,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice paid in lieu (30 days)", m);
      if (yrs >= 1)
        add(
          "End-of-service gratuity: 21 days per year (30 after 5)",
          (21 * Math.min(5, yrs) + 30 * Math.max(0, yrs - 5)) * ((m * 12) / 365),
        );
      return "UAE Labour Law";
    },
    hol: ["1-1", "12-2", "12-3"],
  },
  // [M120] Moldova and Central Asia. Tax: KPMG/PwC worldwide tax summaries and national tax codes; set-up: World Bank Doing
  // Business; pay: national statistics and IT-park salary surveys, at each year's exchange rate (devaluations included).
  {
    cc: "MD",
    l: "Moldova",
    cit: [
      [1998, 32],
      [2001, 25],
      [2003, 22],
      [2004, 20],
      [2005, 18],
      [2006, 15],
      [2008, 0],
      [2012, 12],
    ],
    ss: [
      [1998, 30],
      [2004, 28],
      [2005, 27],
      [2009, 23],
      [2018, 18],
      [2019, 24],
    ],
    setup: [
      [1998, 40],
      [2006, 30],
      [2010, 9],
      [2015, 4],
    ],
    pool: 0.2,
    notes: (y) => [
      y >= 2008 && y < 2012 ? "0% tax on company profits (2008–2011)" : "",
      y >= 2018 ? "Moldova IT Park (2018): one 7% tax on revenue replaces profit tax and payroll taxes" : "",
      "Romanian- and Russian-speaking developers; EU candidate from 2022",
    ],
    path: [
      [1998, 0.08],
      [2008, 0.25],
      [2015, 0.3],
      [2019, 0.45],
      [2024, 0.55],
    ],
    names: [
      ["Ana", "Elena"],
      ["Ion", "Andrei"],
      ["Rusu", "Ceban", "Ciobanu", "Popa"],
    ],
    vac: 20,
    sev: (yrs, m, _d, _y, add) => {
      add("Notice: two months", 2 * m);
      add("Severance: a week's pay per year worked", ((m * 12) / 52) * Math.max(1, yrs));
      return "Moldovan Labour Code (2003), arts. 184–186";
    },
    hol: ["1-1", "1-7", "1-8", "3-8", "OEM", "5-1", "5-9", "8-27", "8-31", ["12-25", 2013]],
  },
  {
    cc: "KZ",
    l: "Kazakhstan",
    cit: [
      [1998, 30],
      [2009, 20],
    ],
    ss: [
      [1998, 26],
      [2001, 21],
      [2009, 11],
      [2024, 12.5],
    ],
    setup: [
      [1998, 40],
      [2006, 20],
      [2012, 12],
      [2016, 5],
    ],
    pool: 0.6,
    notes: (y) => [
      y >= 2018 ? "Astana Hub (2018): tech residents pay no profit tax" : "",
      y >= 2014 && y <= 2016 ? "Tenge devaluations (2014, 2015): salaries in euros fall by half" : "",
      "Oil money; Almaty is the business capital, Astana the political one",
    ],
    path: [
      [1998, 0.12],
      [2008, 0.4],
      [2014, 0.45],
      [2016, 0.28],
      [2024, 0.45],
    ],
    names: [
      ["Aigerim", "Aliya"],
      ["Arman", "Daniyar"],
      ["Akhmetov", "Omarov", "Iskakov", "Sultanov"],
    ],
    vac: 17,
    sev: (_yrs, m, _d, _y, add) => {
      add("Notice: one month", m);
      add("Redundancy: a month's pay", m);
      return "Labour Code of Kazakhstan (2015), art. 131";
    },
    hol: [
      "1-1",
      "1-2",
      ["1-7", 2006],
      "3-8",
      "3-21",
      "3-22",
      ["3-23", 2010],
      "5-1",
      ["5-7", 2013],
      "5-9",
      ["7-6", 2009],
      "8-30",
      ["12-1", 2012, 2021],
      "12-16",
      "12-17",
    ],
  },
  {
    cc: "UZ",
    l: "Uzbekistan",
    cit: [
      [1998, 31],
      [2001, 24],
      [2003, 20],
      [2004, 18],
      [2005, 15],
      [2007, 10],
      [2012, 9],
      [2014, 8],
      [2016, 7.5],
      [2019, 12],
      [2022, 15],
    ],
    ss: [
      [1998, 37],
      [2004, 33],
      [2006, 25],
      [2019, 12],
    ],
    setup: [
      [1998, 60],
      [2005, 30],
      [2010, 15],
      [2015, 5],
      [2018, 2],
    ],
    pool: 0.6,
    notes: (y) => [
      y >= 2019 ? "IT Park (2019): residents pay no profit tax or VAT, staff 7.5% income tax" : "",
      y >= 2017 ? "Currency freed in Sept 2017: the som halved overnight" : "Currency controls: hard to move money abroad",
      "A young population and a fast-growing developer pool",
    ],
    path: [
      [1998, 0.06],
      [2008, 0.12],
      [2016, 0.15],
      [2017.7, 0.09],
      [2024, 0.25],
    ],
    names: [
      ["Dilnoza", "Malika"],
      ["Aziz", "Sardor"],
      ["Karimov", "Rakhimov", "Yusupov", "Tursunov"],
    ],
    vac: 15,
    sev: (_yrs, m, _d, _y, add) => {
      add("Notice: two months", 2 * m);
      add("Severance: at least a month's pay", m);
      return "Labour Code of Uzbekistan (1995), art. 109";
    },
    hol: ["1-1", "1-14", "3-8", "3-21", "5-9", "9-1", "10-1", "12-8"],
  },
  {
    cc: "KG",
    l: "Kyrgyzstan",
    cit: [
      [1998, 30],
      [2000, 20],
      [2006, 10],
    ],
    ss: [
      [1998, 33],
      [2004, 21],
      [2010, 17.25],
    ],
    setup: [
      [1998, 30],
      [2009, 10],
      [2020, 3],
    ],
    pool: 0.2,
    notes: (y) => [
      y >= 2011 ? "High Technology Park (2011): residents pay about 1% of revenue instead of profit and payroll taxes" : "",
      "Low costs; Russian-speaking developers in Bishkek",
    ],
    path: [
      [1998, 0.05],
      [2008, 0.12],
      [2015, 0.15],
      [2024, 0.25],
    ],
    names: [
      ["Aizhan", "Aigul"],
      ["Nurbek", "Azamat"],
      ["Asanov", "Osmonov", "Kadyrov", "Akmatov"],
    ],
    vac: 20,
    sev: (_yrs, m, _d, _y, add) => {
      add("Notice: one month", m);
      add("Severance: a month's pay", m);
      return "Labour Code of Kyrgyzstan (2004)";
    },
    hol: ["1-1", "1-7", "2-23", "3-8", "3-21", ["4-7", 2016], "5-1", "5-5", "5-9", "8-31", ["11-7", 2017], ["11-8", 2017]],
  },
];

/** New cities, including more in countries that already had one. */
export const WORLD_CITIES: WorldCity[] = [
  { id: "opo", l: "Porto", cc: "PT", rent: 13, price: 2200, desk: 160, pay: 0.72, cycle: "BOOM" },
  { id: "muc", l: "Munich", cc: "DE", rent: 35, price: 7000, desk: 380, pay: 1.68, cycle: "STEADY" },
  { id: "man", l: "Manchester", cc: "GB", rent: 30, price: 4500, desk: 300, pay: 1.4, cycle: "STEADY" },
  { id: "lys", l: "Lyon", cc: "FR", rent: 22, price: 4500, desk: 280, pay: 1.25, cycle: "STEADY" },
  { id: "waw", l: "Warsaw", cc: "PL", rent: 22, price: 3000, desk: 220, pay: 0.72, cycle: "BOOM" },
  { id: "mil", l: "Milan", cc: "IT", rent: 32, price: 6000, desk: 330, pay: 0.95, cycle: "STEADY" },
  { id: "buh", l: "Bucharest", cc: "RO", rent: 17, price: 1800, desk: 150, pay: 0.55, cycle: "BOOM" },
  { id: "clj", l: "Cluj-Napoca", cc: "RO", rent: 13, price: 1500, desk: 120, pay: 0.5, cycle: "BOOM" },
  { id: "sao", l: "São Paulo", cc: "BR", rent: 20, price: 2500, desk: 220, pay: 0.4, cycle: "STEADY" },
  { id: "los", l: "Lagos", cc: "NG", rent: 30, price: 2500, desk: 250, pay: 0.25, cycle: "BOOM" },
  {
    id: "ams",
    l: "Amsterdam",
    cc: "NL",
    rent: 35,
    price: 7000,
    desk: 400,
    pay: 1.65,
    cycle: "BOOM",
    areas: [
      ["Grachtengordel", 1.4],
      ["De Pijp", 1.25],
      ["Jordaan", 1.3],
      ["Oost", 1.1],
      ["Noord", 0.95],
      ["Nieuw-West", 0.8],
    ],
  },
  {
    id: "dub",
    l: "Dublin",
    cc: "IE",
    rent: 50,
    price: 8000,
    desk: 450,
    pay: 1.9,
    cycle: "BOOM",
    areas: [
      ["Ballsbridge", 1.4],
      ["Ranelagh", 1.3],
      ["Docklands", 1.2],
      ["Phibsborough", 1],
      ["Tallaght", 0.75],
    ],
  },
  { id: "bru", l: "Brussels", cc: "BE", rent: 22, price: 4000, desk: 300, pay: 1.5, cycle: "STEADY" },
  { id: "zrh", l: "Zurich", cc: "CH", rent: 45, price: 12000, desk: 600, pay: 3.3, cycle: "STEADY" },
  { id: "vie", l: "Vienna", cc: "AT", rent: 22, price: 5000, desk: 300, pay: 1.45, cycle: "STEADY" },
  {
    id: "sto",
    l: "Stockholm",
    cc: "SE",
    rent: 55,
    price: 9000,
    desk: 450,
    pay: 1.35,
    cycle: "BOOM",
    areas: [
      ["Östermalm", 1.4],
      ["Södermalm", 1.25],
      ["Vasastan", 1.25],
      ["Kungsholmen", 1.15],
      ["Hammarby Sjöstad", 1.05],
      ["Rinkeby", 0.65],
    ],
  },
  { id: "cph", l: "Copenhagen", cc: "DK", rent: 30, price: 6500, desk: 400, pay: 2.0, cycle: "STEADY" },
  { id: "osl", l: "Oslo", cc: "NO", rent: 40, price: 8000, desk: 450, pay: 1.75, cycle: "STEADY" },
  { id: "hel", l: "Helsinki", cc: "FI", rent: 30, price: 5500, desk: 350, pay: 1.45, cycle: "STEADY" },
  {
    id: "prg",
    l: "Prague",
    cc: "CZ",
    rent: 22,
    price: 4000,
    desk: 230,
    pay: 0.7,
    cycle: "BOOM",
    areas: [
      ["Malá Strana", 1.4],
      ["Vinohrady", 1.25],
      ["Karlín", 1.2],
      ["Žižkov", 1.0],
      ["Smíchov", 1.05],
      ["Černý Most", 0.7],
    ],
  },
  { id: "bud", l: "Budapest", cc: "HU", rent: 18, price: 2500, desk: 180, pay: 0.55, cycle: "BOOM" },
  { id: "vno", l: "Vilnius", cc: "LT", rent: 15, price: 2200, desk: 160, pay: 0.6, cycle: "BOOM" },
  { id: "rix", l: "Riga", cc: "LV", rent: 14, price: 1800, desk: 150, pay: 0.55, cycle: "BOOM" },
  { id: "sof", l: "Sofia", cc: "BG", rent: 14, price: 1500, desk: 130, pay: 0.5, cycle: "BOOM" },
  { id: "beg", l: "Belgrade", cc: "RS", rent: 15, price: 2000, desk: 140, pay: 0.45, cycle: "BOOM" },
  { id: "zag", l: "Zagreb", cc: "HR", rent: 14, price: 2200, desk: 140, pay: 0.6, cycle: "STEADY" },
  { id: "ath", l: "Athens", cc: "GR", rent: 15, price: 2500, desk: 180, pay: 0.7, cycle: "SPAIN" },
  { id: "ist", l: "Istanbul", cc: "TR", rent: 18, price: 2000, desk: 150, pay: 0.4, cycle: "BOOM" },
  { id: "tlv", l: "Tel Aviv", cc: "IL", rent: 35, price: 9000, desk: 400, pay: 2.4, cycle: "BOOM" },
  {
    id: "sfo",
    l: "San Francisco",
    cc: "US",
    rent: 70,
    price: 10000,
    desk: 700,
    pay: 4.4,
    cycle: "BOOM",
    areas: [
      ["Pacific Heights", 1.4],
      ["SoMa", 1.2],
      ["Mission", 1.1],
      ["Sunset", 0.95],
      ["Oakland", 0.8],
    ],
  },
  {
    id: "nyc",
    l: "New York",
    cc: "US",
    rent: 65,
    price: 12000,
    desk: 650,
    pay: 3.9,
    cycle: "STEADY",
    areas: [
      ["Tribeca", 1.5],
      ["West Village", 1.4],
      ["Williamsburg", 1.15],
      ["Astoria", 0.95],
      ["Bronx", 0.7],
    ],
  },
  { id: "aus", l: "Austin", cc: "US", rent: 40, price: 4000, desk: 400, pay: 3.3, cycle: "BOOM" },
  { id: "yto", l: "Toronto", cc: "CA", rent: 30, price: 6000, desk: 400, pay: 1.65, cycle: "BOOM" },
  { id: "yvr", l: "Vancouver", cc: "CA", rent: 30, price: 7000, desk: 400, pay: 1.6, cycle: "BOOM" },
  { id: "bog", l: "Bogotá", cc: "CO", rent: 15, price: 1500, desk: 150, pay: 0.32, cycle: "STEADY" },
  {
    id: "mde",
    l: "Medellín",
    cc: "CO",
    rent: 12,
    price: 1200,
    desk: 120,
    pay: 0.3,
    cycle: "BOOM",
    areas: [
      ["El Poblado", 1.4],
      ["Laureles", 1.15],
      ["Envigado", 1.05],
      ["Belén", 0.85],
      ["Bello", 0.65],
    ],
  },
  { id: "scl", l: "Santiago", cc: "CL", rent: 20, price: 2500, desk: 200, pay: 0.45, cycle: "STEADY" },
  { id: "mvd", l: "Montevideo", cc: "UY", rent: 18, price: 2500, desk: 200, pay: 0.6, cycle: "STEADY" },
  { id: "mnl", l: "Manila", cc: "PH", rent: 15, price: 2500, desk: 150, pay: 0.2, cycle: "BOOM" },
  { id: "sgn", l: "Ho Chi Minh City", cc: "VN", rent: 25, price: 3000, desk: 150, pay: 0.25, cycle: "BOOM" },
  { id: "sin", l: "Singapore", cc: "SG", rent: 60, price: 15000, desk: 500, pay: 2.2, cycle: "STEADY" },
  {
    id: "tyo",
    l: "Tokyo",
    cc: "JP",
    rent: 45,
    price: 12000,
    desk: 450,
    pay: 1.25,
    cycle: "STEADY",
    areas: [
      ["Minato", 1.45],
      ["Shibuya", 1.35],
      ["Meguro", 1.2],
      ["Setagaya", 1.05],
      ["Nerima", 0.85],
    ],
  },
  { id: "syd", l: "Sydney", cc: "AU", rent: 55, price: 10000, desk: 500, pay: 1.8, cycle: "BOOM" },
  { id: "cpt", l: "Cape Town", cc: "ZA", rent: 12, price: 1500, desk: 150, pay: 0.35, cycle: "STEADY" },
  { id: "nbo", l: "Nairobi", cc: "KE", rent: 12, price: 1500, desk: 150, pay: 0.18, cycle: "BOOM" },
  { id: "cai", l: "Cairo", cc: "EG", rent: 12, price: 1000, desk: 120, pay: 0.07, cycle: "STEADY" },
  {
    id: "dxb",
    l: "Dubai",
    cc: "AE",
    rent: 30,
    price: 4000,
    desk: 400,
    pay: 1.9,
    cycle: "BOOM",
    areas: [
      ["Downtown", 1.4],
      ["Dubai Marina", 1.3],
      ["JLT", 1.05],
      ["Al Barsha", 0.95],
      ["International City", 0.6],
    ],
  },
  // [M120] more cities. Office rents, prices and desks: CBRE / Colliers / Cushman & Wakefield city reports 2019; Spanish
  // towns from idealista 2019 housing reports (San Sebastián: Spain's dearest housing; Noia: a small Galician town)
  {
    id: "eas",
    l: "San Sebastián",
    cc: "ES",
    rent: 15,
    price: 3900,
    desk: 200,
    pay: 0.97,
    cycle: "SPAIN",
    areas: [
      ["Centro", 1.4],
      ["Ondarreta", 1.4],
      ["Gros", 1.25],
      ["Parte Vieja", 1.2],
      ["Amara", 1.05],
      ["Egia", 0.95],
      ["Intxaurrondo", 0.9],
      ["Altza", 0.75],
    ],
  },
  {
    id: "noi",
    l: "Noia",
    cc: "ES",
    rent: 6,
    price: 1100,
    /* [#76] O Coworking: €150 a desk in 2025 ÷ 1.15 */ desk: 130,
    pay: 0.8,
    cycle: "SPAIN",
    areas: [
      ["Casco histórico", 1.15],
      ["Centro", 1.1],
      ["Boa", 0.95],
      ["Obre", 0.9],
      ["Barro", 0.85],
      ["Roo", 0.8],
    ],
  },
  {
    id: "ods",
    l: "Odesa",
    cc: "UA",
    rent: 9,
    price: 1100,
    desk: 90,
    pay: 0.3,
    cycle: "UA",
    areas: [
      ["Arkadia", 1.35],
      ["Center", 1.25],
      ["Fontan", 1.1],
      ["Tairove", 0.9],
      ["Cheryomushki", 0.85],
      ["Peresyp", 0.7],
    ],
  },
  {
    id: "dnk",
    l: "Dnipro",
    cc: "UA",
    rent: 8,
    price: 900,
    desk: 80,
    pay: 0.3,
    cycle: "UA",
    areas: [
      ["Center", 1.25],
      ["Naberezhna", 1.2],
      ["Tsentralnyi", 1.1],
      ["Pobeda", 1.0],
      ["Sobornyi", 0.95],
      ["Livoberezhnyi", 0.75],
    ],
  },
  {
    id: "wro",
    l: "Wrocław",
    cc: "PL",
    rent: 15,
    price: 2300,
    desk: 170,
    pay: 0.68,
    cycle: "BOOM",
    areas: [
      ["Stare Miasto", 1.3],
      ["Krzyki", 1.1],
      ["Śródmieście", 1.1],
      ["Psie Pole", 0.85],
      ["Fabryczna", 0.9],
    ],
  },
  {
    id: "gdn",
    l: "Gdańsk",
    cc: "PL",
    rent: 14,
    price: 2400,
    desk: 160,
    pay: 0.66,
    cycle: "BOOM",
    areas: [
      ["Główne Miasto", 1.35],
      ["Oliwa", 1.2],
      ["Wrzeszcz", 1.05],
      ["Przymorze", 1.0],
      ["Orunia", 0.75],
    ],
  },
  {
    id: "bsv",
    l: "Brașov",
    cc: "RO",
    rent: 11,
    price: 1300,
    desk: 110,
    pay: 0.45,
    cycle: "BOOM",
    areas: [
      ["Centrul Vechi", 1.35],
      ["Schei", 1.15],
      ["Tractorul", 1.0],
      ["Răcădău", 0.95],
      ["Bartolomeu", 0.85],
    ],
  },
  {
    id: "pdv",
    l: "Plovdiv",
    cc: "BG",
    rent: 9,
    price: 1000,
    desk: 90,
    pay: 0.4,
    cycle: "BOOM",
    areas: [
      ["Old Town", 1.3],
      ["Tsentar", 1.2],
      ["Kapana", 1.15],
      ["Trakia", 0.9],
      ["Stolipinovo", 0.6],
    ],
  },
  {
    id: "var",
    l: "Varna",
    cc: "BG",
    rent: 10,
    price: 1100,
    desk: 100,
    pay: 0.42,
    cycle: "BOOM",
    areas: [
      ["Primorski", 1.3],
      ["Odesos", 1.2],
      ["Chayka", 1.15],
      ["Vladislav Varnenchik", 0.85],
      ["Asparuhovo", 0.8],
    ],
  },
  {
    id: "kiv",
    l: "Chișinău",
    cc: "MD",
    rent: 10,
    price: 800,
    desk: 90,
    pay: 0.55,
    cycle: "BOOM",
    areas: [
      ["Centru", 1.3],
      ["Botanica", 1],
      ["Râșcani", 0.95],
      ["Ciocana", 0.85],
      ["Buiucani", 0.95],
    ],
  },
  {
    id: "ala",
    l: "Almaty",
    cc: "KZ",
    rent: 16,
    price: 1400,
    desk: 130,
    pay: 0.45,
    cycle: "BOOM",
    areas: [
      ["Medeu", 1.35],
      ["Bostandyk", 1.2],
      ["Almaly", 1.1],
      ["Auezov", 0.9],
      ["Alatau", 0.7],
    ],
  },
  {
    id: "nqz",
    l: "Astana",
    cc: "KZ",
    rent: 14,
    price: 1200,
    desk: 120,
    pay: 0.42,
    cycle: "BOOM",
    areas: [
      ["Yesil (Left Bank)", 1.3],
      ["Almaty district", 1],
      ["Saryarka", 0.95],
      ["Baikonur", 0.85],
    ],
  },
  {
    id: "tas",
    l: "Tashkent",
    cc: "UZ",
    rent: 13,
    price: 900,
    desk: 80,
    pay: 0.25,
    cycle: "BOOM",
    areas: [
      ["Mirabad", 1.3],
      ["Yunusabad", 1.15],
      ["Chilanzar", 0.9],
      ["Sergeli", 0.7],
    ],
  },
  {
    id: "fru",
    l: "Bishkek",
    cc: "KG",
    rent: 9,
    price: 800,
    desk: 70,
    pay: 0.25,
    cycle: "BOOM",
    areas: [
      ["Centre", 1.3],
      ["Asanbay", 1.1],
      ["Dzhal", 1],
      ["Vostok-5", 0.85],
      ["Alamedin", 0.75],
    ],
  },
];
// [M122] every other country, from the compact tables in data/atlas/
{
  const { countries, cities } = parseCountries([EUROPE, ASIA, AFRICA, AMERICAS].join("\n"));
  for (const c of countries)
    if (!WORLD.some((w) => w.cc === c.cc) && !["ES", "PT", "DE", "GB", "FR", "PL", "EE", "UA", "IN", "MX", "AR"].includes(c.cc))
      WORLD.push(c);
  for (const c of cities) if (!WORLD_CITIES.some((x) => x.id === c.id)) WORLD_CITIES.push(c);
}
export const worldOf = (cc: string) => WORLD.find((w) => w.cc === cc);
