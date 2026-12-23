// [#18] Who may work where without a permit, and the permits there are, by country and date.
//
// Free movement of workers in the EU/EEA (Regulation 1612/68 for the original six; each later member from the date
// its own transitional period ended), Switzerland through the EU–Swiss Agreement on the Free Movement of Persons
// (in force 1 June 2002), the Nordic passport union (1954) and the UK–Ireland Common Travel Area. The UK left free
// movement on 1 January 2021 (end of the Brexit transition period).
// Transitional limits on workers from the 2004, 2007 and 2013 members follow the European Commission's tables
// ("Transitional provisions on the free movement of workers"), country by country.
// Permit routes: Spain LO 4/2000, RD 557/2011 (EU Blue Card), Ley 14/2013 (highly qualified professionals, intra-company
// transfers); Germany IT-ArGV 2000 (the IT "Green Card"), AufenthG 2005, Blue Card from 1 Aug 2012, Fachkräfte-
// einwanderungsgesetz 2020; UK work permits, then the Points-Based System (Tier 2, 27 Nov 2008) and the Skilled Worker
// route (1 Dec 2020); US H-1B (INA §214(g), the cap lottery) and L-1; Netherlands kennismigrant (Oct 2004); Ireland
// Green Card (2007) and Critical Skills Employment Permit (2014); France Passeport talent (Nov 2016); Portugal Tech Visa
// (2019); Canada Global Talent Stream (June 2017); EU Blue Card (Directive 2009/50/EC) and ICT (Directive 2014/66/EU).
// Processing time (calendar days), fees and refusal odds are typical published figures (government guidance, OECD International
// Migration Outlook), rounded: the game uses them as a range, not one case.

/** dates as yyyymmdd numbers */
export type Ymd = number;

/** The day each country's citizens and employers are fully inside free movement (EEA). */
export const EEA_FROM: Record<string, Ymd> = {
  BE: 19680729,
  DE: 19680729,
  FR: 19680729,
  IT: 19680729,
  LU: 19680729,
  NL: 19680729,
  DK: 19730101,
  IE: 19730101,
  GB: 19730101,
  GR: 19880101,
  ES: 19920101,
  PT: 19920101,
  AT: 19940101,
  FI: 19940101,
  SE: 19940101,
  NO: 19940101,
  IS: 19940101,
  LI: 19950501,
  CZ: 20040501,
  EE: 20040501,
  HU: 20040501,
  LV: 20040501,
  LT: 20040501,
  PL: 20040501,
  SK: 20040501,
  SI: 20040501,
  CY: 20040501,
  MT: 20040501,
  BG: 20070101,
  RO: 20070101,
  HR: 20130701,
};
/** Left free movement on this day. */
export const EEA_TO: Record<string, Ymd> = { GB: 20210101 };
export const CH_FROM: Ymd = 20020601;
export const NORDIC = ["DK", "FI", "IS", "NO", "SE"];

/** Transitional periods: when workers from a group could work in each destination without a permit. */
export interface Transition {
  group: string[];
  dflt: Ymd;
  at: Record<string, Ymd> /** re-imposed: [from, to) */;
  gaps?: { cc: string; dest: string; from: Ymd; to: Ymd }[];
}
export const TRANSITIONS: Transition[] = [
  {
    group: ["CZ", "EE", "HU", "LV", "LT", "PL", "SK", "SI"],
    dflt: 20040501,
    at: {
      GB: 20040501,
      IE: 20040501,
      SE: 20040501,
      ES: 20060501,
      PT: 20060501,
      FI: 20060501,
      GR: 20060501,
      IS: 20060501,
      IT: 20060727,
      NL: 20070501,
      LU: 20071101,
      FR: 20080701,
      BE: 20090501,
      DK: 20090501,
      NO: 20090501,
      DE: 20110501,
      AT: 20110501,
      LI: 20110501,
      CH: 20110501,
    },
  },
  {
    group: ["BG", "RO"],
    dflt: 20070101,
    at: {
      ES: 20090101,
      PT: 20090101,
      GR: 20090101,
      HU: 20090101,
      DK: 20090501,
      IE: 20120101,
      IT: 20120101,
      IS: 20120101,
      NO: 20120601,
      DE: 20140101,
      FR: 20140101,
      GB: 20140101,
      NL: 20140101,
      BE: 20140101,
      AT: 20140101,
      LU: 20140101,
      MT: 20140101,
      LI: 20140101,
      CH: 20190601,
    },
    // Spain re-imposed the work permit for Romanians from 22 July 2011 to the end of 2013
    gaps: [{ cc: "RO", dest: "ES", from: 20110722, to: 20140101 }],
  },
  {
    group: ["HR"],
    dflt: 20130701,
    at: {
      BE: 20150701,
      CY: 20150701,
      FR: 20150701,
      DE: 20150701,
      GR: 20150701,
      IT: 20150701,
      LU: 20150701,
      MT: 20150701,
      NL: 20150701,
      ES: 20150701,
      SI: 20180701,
      GB: 20180701,
      AT: 20200701,
      CH: 20220101,
    },
  },
];
/** Workers from the EU15/EEA in Switzerland: the labour-market test and quotas ended on 1 June 2007. */
export const CH_EU15: Ymd = 20070601;

/** [#18] Candidates that may join after 2026 (never Russia). Yearly hazard of accession: a game assumption, ordered by
 * how far each is in negotiations (European Commission, 2024 Enlargement Package). */
export const CANDIDATES: [string, number][] = [
  ["ME", 0.22],
  ["AL", 0.18],
  ["MK", 0.1],
  ["MD", 0.1],
  ["RS", 0.08],
  ["UA", 0.08],
  ["BA", 0.05],
  ["GE", 0.04],
  ["XK", 0.03],
  ["TR", 0.01],
];
/** New members' workers: most members open after 2 years, the strictest after 7 (as in 2004 and 2007). */
export const NEW_MEMBER_OPEN = 2,
  NEW_MEMBER_STRICT: Record<string, number> = { DE: 7, AT: 7 };

export type Need = "blue" | "ict" | "h1b" | "eng" | "km" | { min: [number, number][] };
export interface Route {
  id: string;
  name: string;
  from?: Ymd;
  to?: Ymd;
  /** calendar days to a decision */ days: [number, number];
  /** fees the employer pays, € */ fee: number;
  /** refusal odds when eligible */ refuse: number;
  need?: Need;
  /** for relocations of your own staff only (intra-company transfer): months employed */ months?: number;
}
const BLUE = (from: Ymd): Route => ({ id: "blue", name: "EU Blue Card", from, days: [30, 75], fee: 150, refuse: 0.05, need: "blue" });
const ICT_EU: Route = {
  id: "ict",
  name: "EU intra-corporate transfer permit",
  from: 20161129,
  days: [30, 75],
  fee: 200,
  refuse: 0.05,
  need: "ict",
  months: 6,
};
/** Countries that never applied the Blue Card: Denmark and Ireland (opt-outs), the UK. */
const NO_BLUE = new Set(["DK", "IE", "GB"]);

export const ROUTES: Record<string, Route[]> = {
  ES: [
    { id: "national", name: "Residence and work authorisation (LO 4/2000)", days: [90, 180], fee: 190, refuse: 0.3 },
    BLUE(20110701),
    { id: "hqp", name: "Highly qualified professional (Ley 14/2013)", from: 20130929, days: [20, 30], fee: 80, refuse: 0.05, need: "blue" },
    {
      id: "ict",
      name: "Intra-company transfer (Ley 14/2013)",
      from: 20130929,
      days: [20, 30],
      fee: 80,
      refuse: 0.05,
      need: "ict",
      months: 3,
    },
  ],
  DE: [
    { id: "national", name: "Work permit (Arbeitserlaubnis)", to: 20050101, days: [90, 180], fee: 250, refuse: 0.6 },
    { id: "greencard", name: "IT Green Card (IT-ArGV)", from: 20000801, to: 20050101, days: [7, 30], fee: 0, refuse: 0.1, need: "eng" },
    { id: "national", name: "Residence permit for work (AufenthG)", from: 20050101, days: [60, 120], fee: 140, refuse: 0.3 },
    BLUE(20120801),
    { id: "fast", name: "Skilled-worker fast track (§81a AufenthG)", from: 20200301, days: [21, 42], fee: 411, refuse: 0.1 },
    ICT_EU,
  ],
  GB: [
    { id: "national", name: "UK work permit", to: 20081127, days: [30, 70], fee: 150, refuse: 0.2 },
    { id: "tier2", name: "Tier 2 (General) visa", from: 20081127, to: 20201201, days: [21, 60], fee: 900, refuse: 0.15 },
    { id: "skilled", name: "Skilled Worker visa", from: 20201201, days: [21, 56], fee: 3000, refuse: 0.1 },
    { id: "ict", name: "Intra-company transfer visa", from: 20081127, days: [15, 30], fee: 1500, refuse: 0.05, need: "ict", months: 12 },
  ],
  US: [
    { id: "h1b", name: "H-1B visa (cap lottery)", days: [0, 0], fee: 3000, refuse: 0, need: "h1b" },
    { id: "l1", name: "L-1 intracompany transferee visa", days: [60, 120], fee: 2500, refuse: 0.15, need: "ict", months: 12 },
  ],
  NL: [
    { id: "national", name: "Work permit (Wav)", days: [90, 150], fee: 0, refuse: 0.4 },
    { id: "km", name: "Highly skilled migrant (kennismigrant)", from: 20041001, days: [14, 30], fee: 300, refuse: 0.03, need: "km" },
    BLUE(20110620),
    ICT_EU,
  ],
  IE: [
    { id: "national", name: "Work permit", to: 20070201, days: [30, 60], fee: 500, refuse: 0.2 },
    {
      id: "green",
      name: "Green Card employment permit",
      from: 20070201,
      to: 20141001,
      days: [21, 42],
      fee: 1000,
      refuse: 0.05,
      need: { min: [[2007, 30000]] },
    },
    {
      id: "csep",
      name: "Critical Skills Employment Permit",
      from: 20141001,
      days: [14, 60],
      fee: 1000,
      refuse: 0.05,
      need: {
        min: [
          [2014, 32000],
          [2024, 38000],
        ],
      },
    },
    { id: "national", name: "General Employment Permit", from: 20070201, days: [30, 90], fee: 1000, refuse: 0.2 },
  ],
  FR: [
    { id: "national", name: "Work authorisation (autorisation de travail)", days: [60, 120], fee: 250, refuse: 0.35 },
    BLUE(20110701),
    { id: "talent", name: "Talent passport (passeport talent)", from: 20161101, days: [30, 60], fee: 270, refuse: 0.05, need: "blue" },
    ICT_EU,
  ],
  PT: [
    { id: "national", name: "Work visa", days: [60, 120], fee: 200, refuse: 0.3 },
    BLUE(20120801),
    { id: "tech", name: "Tech Visa", from: 20190101, days: [20, 45], fee: 200, refuse: 0.05, need: "eng" },
    ICT_EU,
  ],
  CA: [
    { id: "national", name: "Work permit with a labour market impact assessment", days: [90, 180], fee: 700, refuse: 0.3 },
    { id: "gts", name: "Global Talent Stream", from: 20170612, days: [14, 30], fee: 700, refuse: 0.05, need: "eng" },
    { id: "ict", name: "Intra-company transferee permit", days: [30, 60], fee: 300, refuse: 0.05, need: "ict", months: 12 },
  ],
};
/** Anywhere else: inside the EU a national permit, the Blue Card from its deadline and the ICT permit; outside it a
 * national work permit and an intra-company transfer. */
export function routesOf(cc: string, eu: boolean): Route[] {
  if (ROUTES[cc]) return ROUTES[cc];
  if (eu)
    return [
      { id: "national", name: "National work permit", days: [60, 150], fee: 300, refuse: 0.3 },
      ...(NO_BLUE.has(cc) ? [] : [BLUE(20110619)]),
      ICT_EU,
    ];
  return [
    { id: "national", name: "Work permit", days: [45, 120], fee: 400, refuse: 0.25 },
    { id: "ict", name: "Intra-company transfer", days: [30, 60], fee: 500, refuse: 0.1, need: "ict", months: 12 },
  ];
}

/** EU Blue Card salary threshold in Germany, € a year (BAMF; the November 2023 reform lowered it). Other countries:
 * scaled by their developer pay level (see Engine → Work permits). */
export const BLUE_DE: [number, number][] = [
  [2012, 44800],
  [2013, 46400],
  [2014, 47600],
  [2015, 48400],
  [2016, 49600],
  [2017, 50800],
  [2018, 52000],
  [2019, 53600],
  [2020, 55200],
  [2021, 56800],
  [2022, 56400],
  [2023, 58400],
  [2024, 45300],
  [2025, 48300],
];
/** Netherlands kennismigrant threshold for people 30 and over, € a year (IND). */
export const KM_NL: [number, number][] = [
  [2004, 45000],
  [2014, 51900],
  [2024, 68300],
];
/** H-1B: share of cap registrations selected, by the year you register (USCIS; first-come years count as almost sure). */
export const H1B_ODDS: Record<number, number> = {
  2004: 0.9,
  2005: 0.9,
  2006: 0.85,
  2007: 0.6,
  2008: 0.55,
  2013: 0.69,
  2014: 0.49,
  2015: 0.36,
  2016: 0.36,
  2017: 0.43,
  2018: 0.45,
  2019: 0.42,
  2020: 0.43,
  2021: 0.4,
  2022: 0.27,
  2023: 0.15,
  2024: 0.29,
  2025: 0.35,
};
export const h1bOdds = (y: number) => H1B_ODDS[y] ?? (y < 2004 || (y >= 2009 && y <= 2012) ? 1 : 0.35);
