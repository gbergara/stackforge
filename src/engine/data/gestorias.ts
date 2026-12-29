// [M147] Outside accountants a freelancer or small company hires per job (issue #16), in every country: Spain's
// gestoría, Germany's Steuerberater, France's expert-comptable… Firms are fictional, named with local surnames.
// Fees follow typical small-business rates (≈€40–60 a month for a sole trader, €100–200 for a small company in the
// 2010s, in 1998 euros × each country's pay level); error rates are assumptions per kind of firm.
import { kept, perLang, tr } from "../../i18n/core";
export interface FirmKind {
  id: string;
  from: number;
  k: number;
  err: number;
  reg: number;
  note: string;
}
export const FIRM_KINDS: FirmKind[] = perLang(() => [
  {
    id: "small",
    from: 1990,
    k: 0.7,
    err: 0.06,
    reg: 0.9,
    note: tr("A one-person office round the corner: cheap and friendly, sometimes late with the details."),
  },
  { id: "firm", from: 1990, k: 1, err: 0.03, reg: 0.75, note: tr("A solid firm of advisers with a dozen staff.") },
  {
    id: "premium",
    from: 1990,
    k: 1.6,
    err: 0.01,
    reg: 0.6,
    note: tr("A premium advisory firm: careful, fast with registrations, expensive."),
  },
  {
    id: "online",
    from: 2014,
    k: 0.55,
    err: 0.03,
    reg: 0.8,
    note: tr("An online accountant: upload your invoices, they file everything. Cheap, but you do the sorting."),
  },
]);
/** fee per job, € of 1998 in Spain: periodic return, yearly return, registering a company */
export const GEST_FEE = { p: { sole: 45, co: 110 }, y: { sole: 60, co: 320 }, reg: 250 };
/** fixed fine for a late or wrong return (Spain: Ley 58/2003 General Tributaria art. 198, €200; elsewhere the same
 *  order of size: UK £100 late-filing penalty, Germany Verspätungszuschlag from €25 a month) */
export const FINE = 200;

type MD = [number, number]; // month, day
export interface Filing {
  /** the tax office, the adviser's name, the periodic return */
  office: string;
  adviser: string;
  ret: string;
  /** due dates of the periodic returns (4 = quarterly, 12 = monthly) */
  per: MD[];
  /** yearly return: sole trader, company */
  ySole: MD;
  yCo: MD;
  /** World Bank Doing Business 2020, Paying Taxes: hours a year to comply */
  hours: number;
}
const Q = (d: number, off = 1): MD[] => [
  [3 + off, d],
  [6 + off, d],
  [9 + off, d],
  [((12 + off - 1) % 12) + 1, d],
];
export const FILING: Record<string, Filing> = {
  ES: {
    office: "Agencia Tributaria",
    adviser: kept("gestoría"),
    ret: kept("VAT (IVA) and income-tax returns"),
    per: [
      [4, 20],
      [7, 20],
      [10, 20],
      [1, 30],
    ],
    ySole: [6, 30],
    yCo: [7, 25],
    hours: 143,
  },
  DE: {
    office: "Finanzamt",
    adviser: kept("Steuerberater"),
    ret: kept("VAT pre-return (Umsatzsteuer-Voranmeldung)"),
    per: Q(10),
    ySole: [5, 31],
    yCo: [5, 31],
    hours: 218,
  },
  FR: {
    office: "Service des impôts des entreprises",
    adviser: kept("expert-comptable"),
    ret: kept("VAT return (CA3)"),
    per: Q(24),
    ySole: [5, 31],
    yCo: [5, 3],
    hours: 139,
  },
  IT: {
    office: "Agenzia delle Entrate",
    adviser: kept("commercialista"),
    ret: kept("quarterly VAT settlement"),
    per: [
      [5, 16],
      [8, 20],
      [11, 16],
      [3, 16],
    ],
    ySole: [11, 30],
    yCo: [11, 30],
    hours: 238,
  },
  PT: {
    office: "Autoridade Tributária",
    adviser: kept("certified accountant"),
    ret: kept("VAT return (IVA)"),
    per: [
      [5, 20],
      [8, 20],
      [11, 20],
      [2, 20],
    ],
    ySole: [6, 30],
    yCo: [5, 31],
    hours: 243,
  },
  GB: {
    office: "HM Revenue & Customs",
    adviser: kept("accountant"),
    ret: kept("VAT return"),
    per: [
      [5, 7],
      [8, 7],
      [11, 7],
      [2, 7],
    ],
    ySole: [1, 31],
    yCo: [12, 31],
    hours: 114,
  },
  IE: { office: "Revenue", adviser: kept("accountant"), ret: kept("VAT return"), per: Q(19), ySole: [10, 31], yCo: [9, 23], hours: 82 },
  NL: {
    office: "Belastingdienst",
    adviser: kept("bookkeeper"),
    ret: kept("VAT return (btw-aangifte)"),
    per: [
      [4, 30],
      [7, 31],
      [10, 31],
      [1, 31],
    ],
    ySole: [5, 1],
    yCo: [6, 1],
    hours: 119,
  },
  EE: {
    office: "Maksu- ja Tolliamet",
    adviser: kept("accountant"),
    ret: kept("monthly VAT return"),
    per: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => [m, 20] as MD),
    ySole: [4, 30],
    yCo: [6, 30],
    hours: 50,
  },
  US: {
    office: "IRS",
    adviser: kept("accountant (CPA)"),
    ret: kept("estimated tax payment"),
    per: [
      [4, 15],
      [6, 15],
      [9, 15],
      [1, 15],
    ],
    ySole: [4, 15],
    yCo: [4, 15],
    hours: 175,
  },
  "*": {
    office: kept("the tax office"),
    adviser: kept("accountant"),
    ret: kept("VAT and income-tax returns"),
    per: [
      [4, 30],
      [7, 31],
      [10, 31],
      [1, 31],
    ],
    ySole: [6, 30],
    yCo: [6, 30],
    hours: 234,
  },
};
export const filingOf = (cc: string) => FILING[cc] ?? FILING["*"];
