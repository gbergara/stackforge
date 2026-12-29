import { tr } from "../../i18n/core";
// ECB main refinancing rate, yearly average (%), the base every lender prices from.
// Before the euro (1998) the Bank of Spain's intervention rate is used.
export const BASE_RATE: Record<number, number> = {
  1995: 9,
  1996: 7.5,
  1997: 5.25,
  1998: 4.25,
  1999: 2.75,
  2000: 4.25,
  2001: 3.75,
  2002: 3,
  2003: 2.25,
  2004: 2,
  2005: 2,
  2006: 3,
  2007: 4,
  2008: 3.75,
  2009: 1,
  2010: 1,
  2011: 1.25,
  2012: 0.75,
  2013: 0.5,
  2014: 0.15,
  2015: 0.05,
  2016: 0,
  2017: 0,
  2018: 0,
  2019: 0,
  2020: 0,
  2021: 0,
  2022: 1.25,
  2023: 4,
  2024: 4,
  2025: 2.15,
};
export const baseRate = (yr: number) => BASE_RATE[Math.min(2025, Math.max(1995, yr))];

export type ReqKey = "business" | "registered" | "hist12" | "hist6" | "hist3" | "product" | "vc";
export interface Lender {
  id: string;
  n: string;
  kind: string;
  from: number;
  min: number;
  max: number;
  terms: number[];
  spread: number;
  fee: number;
  /** minimum Altman Z'' for a fair chance; −99 = not scored */
  zMin: number;
  days: [number, number];
  guar: string;
  dscr: boolean;
  revCap?: number;
  grace?: number;
  match?: number;
  req: ReqKey[];
  /** [#366] the bank that lends, and what it is: a business loan, a personal loan or a card */
  bank?: string;
  prod?: LoanProduct;
}
export type LoanProduct = "biz" | "pers" | "card" | "other";
type Terms = Omit<Lender, "id" | "n" | "from">;
/** [#366] What each kind of bank lends. Big banks lend the most and look hardest at the accounts; savings and
 *  cooperative banks lend less, but to younger firms, because they know them (Berger, Miller, Petersen, Rajan & Stein
 *  2005); online and mobile banks answer in a day or two, without an arrangement fee, but only to you as a person. */
export const BANK_LOANS: Record<"bank" | "savings" | "online" | "neo", Terms[]> = {
  bank: [
    {
      prod: "biz",
      kind: "Business loan",
      min: 10000,
      max: 250000,
      terms: [24, 36, 60],
      spread: 3.5,
      fee: 0.01,
      zMin: 1.1,
      days: [7, 14],
      guar: "Personal guarantee from you",
      dscr: true,
      req: ["business", "hist12"],
    },
    {
      prod: "pers",
      kind: "Personal loan",
      min: 1000,
      max: 20000,
      terms: [12, 24, 36],
      spread: 6,
      fee: 0.015,
      zMin: -99,
      days: [3, 7],
      guar: "You are personally liable",
      dscr: true,
      req: ["hist3"],
    },
    {
      prod: "card",
      kind: "Credit card balance",
      min: 500,
      max: 5000,
      terms: [12],
      spread: 17,
      fee: 0,
      zMin: -99,
      days: [0, 1],
      guar: "You are personally liable",
      dscr: false,
      req: [],
    },
  ],
  savings: [
    {
      prod: "biz",
      kind: "Cooperative business loan",
      min: 5000,
      max: 60000,
      terms: [24, 36, 48],
      spread: 2.5,
      fee: 0.005,
      zMin: 0.6,
      days: [10, 20],
      guar: "Personal guarantee",
      dscr: true,
      req: ["registered", "hist6"],
    },
    {
      prod: "pers",
      kind: "Personal loan",
      min: 1000,
      max: 12000,
      terms: [12, 24, 36],
      spread: 5,
      fee: 0.01,
      zMin: -99,
      days: [5, 10],
      guar: "You are personally liable",
      dscr: true,
      req: ["hist3"],
    },
    {
      prod: "card",
      kind: "Credit card balance",
      min: 500,
      max: 3000,
      terms: [12],
      spread: 14,
      fee: 0,
      zMin: -99,
      days: [0, 1],
      guar: "You are personally liable",
      dscr: false,
      req: [],
    },
  ],
  online: [
    {
      prod: "pers",
      kind: "Personal loan",
      min: 1000,
      max: 30000,
      terms: [12, 24, 48],
      spread: 4.5,
      fee: 0,
      zMin: -99,
      days: [1, 3],
      guar: "You are personally liable",
      dscr: true,
      req: ["hist6"],
    },
  ],
  neo: [
    {
      prod: "pers",
      kind: "Personal loan",
      min: 500,
      max: 10000,
      terms: [6, 12, 24],
      spread: 7,
      fee: 0,
      zMin: -99,
      days: [0, 1],
      guar: "You are personally liable",
      dscr: true,
      req: ["hist3"],
    },
  ],
};
/** Lenders that aren't banks, plus the four made-up ones that old saves still owe money to. */
export const LENDERS: Lender[] = [
  {
    id: "med",
    n: "Banco Mediterráneo",
    kind: "Business loan",
    from: 1990,
    min: 10000,
    max: 250000,
    terms: [24, 36, 60],
    spread: 3.5,
    fee: 0.01,
    zMin: 1.1,
    days: [7, 14],
    guar: "Personal guarantee from you",
    dscr: true,
    req: ["business", "hist12"],
  },
  {
    id: "coop",
    n: "Caixa Popular",
    kind: "Cooperative business loan",
    from: 1990,
    min: 5000,
    max: 60000,
    terms: [24, 36, 48],
    spread: 2.5,
    fee: 0.005,
    zMin: 1.5,
    days: [10, 20],
    guar: "Personal guarantee",
    dscr: true,
    req: ["registered", "hist6"],
  },
  {
    id: "pers",
    n: "Banco Mediterráneo",
    kind: "Personal loan",
    from: 1990,
    min: 1000,
    max: 20000,
    terms: [12, 24, 36],
    spread: 6,
    fee: 0.015,
    zMin: -99,
    days: [3, 7],
    guar: "You are personally liable",
    dscr: true,
    req: ["hist3"],
  },
  {
    id: "card",
    n: "Visa Business",
    kind: "Credit card balance",
    from: 1990,
    min: 500,
    max: 5000,
    terms: [12],
    spread: 17,
    fee: 0,
    zMin: -99,
    days: [0, 1],
    guar: "You are personally liable",
    dscr: false,
    req: [],
  },
  {
    id: "online",
    n: "Online lender",
    kind: "Online business loan",
    from: 2005,
    min: 2000,
    max: 50000,
    terms: [6, 12, 24],
    spread: 9,
    fee: 0.03,
    zMin: 0,
    days: [1, 2],
    guar: "None",
    dscr: false,
    revCap: 0.5,
    req: ["registered", "hist3"],
  },
  {
    id: "gov",
    n: "Public Innovation Agency",
    kind: "Startup loan (2-year grace)",
    from: 2003,
    min: 25000,
    max: 300000,
    terms: [84],
    grace: 24,
    spread: 1.5,
    fee: 0.005,
    zMin: -99,
    days: [30, 60],
    guar: "None (subordinated to banks)",
    dscr: false,
    match: 0.5,
    req: ["business", "product"],
  },
];
export const REQ_LABEL: Record<ReqKey, string> = {
  business: "A limited company or corporation",
  registered: "A registered business",
  hist12: "12 months of income history",
  hist6: "6 months of income history",
  hist3: "3 months of income history",
  product: "A product in development",
  vc: "Venture-backed",
};

export const FORMS = [
  { id: "sole", l: "Sole proprietor", cost: 50, note: "Cheapest and fastest, but your savings are on the line. Can't hire employees." },
  { id: "llc", l: "Limited company", cost: 500, note: "Protects your personal assets. You can hire." },
  { id: "corp", l: "Corporation", cost: 1800, note: "Shares and a cap table, so investors can buy in. The most paperwork." },
] as const;

/** [#23] What registering costs (registry, notary, publication, state fees), € at 2024 prices: sole trader, limited company,
 * corporation. Sources: UK Companies House (£50 online from May 2024); Ireland CRO (€50 online); Estonia e-Business
 * Register (€265 state fee); Germany GNotKG notary and Handelsregister fees for a GmbH/AG; France greffe + legal notice
 * (SARL/SAS, SA); Netherlands notary + KvK (€80); Italy notary, registration tax and chamber of commerce for an SRL/SPA;
 * Portugal "Empresa na Hora" (€360); Poland S24 online registration (PLN 250 + court fees); Delaware Division of
 * Corporations + registered agent (US); Ukraine free state registration (since 2016) + notary; World Bank Doing Business
 * (cost of starting a business) for the rest. Spain: FORMS above. Other countries: Spain's, scaled to local pay. */
export const REG_FEES: Record<string, [number, number, number]> = {
  GB: [0, 60, 600],
  IE: [20, 50, 400],
  EE: [0, 265, 1000],
  DE: [40, 800, 3000],
  FR: [0, 250, 1200],
  NL: [80, 500, 2500],
  IT: [0, 2000, 4500],
  PT: [0, 360, 1500],
  PL: [0, 150, 1500],
  US: [30, 250, 800],
  UA: [0, 50, 600],
};

export const LAYOUTS = {
  home: { l: "Your apartment", cap: 1, rentPer: 0, rent: 0 },
  cowork: { l: "The Hive coworking", cap: 6, rentPer: 300, rent: 0 },
  office: { l: "Your office", cap: 19, rentPer: 0, rent: 9000 },
} as const;
/** The names above, listed so the language files get them (shown with tr(l)). */
export const layoutLabels = () => [tr("Your apartment"), tr("The Hive coworking"), tr("Your office")];
