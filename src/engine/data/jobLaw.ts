import { tr } from "../../i18n/core";
// [#95] Your side of an employment contract, by country: the notice you give when you resign, and how many payments the
// year's pay comes in. Notice from the labour codes (ILO EPLex summaries; the article is next to each country). Where the
// law leaves it to collective agreements, the usual figure in them. Payments: the number of monthly pays a year by law or
// near-universal agreement (Spain's two "pagas extra", Italy's "tredicesima", Brazil's "13º salário"…).

/** notice you give when you resign, in days, after `yrs` years in the job */
type Notice = (yrs: number) => number;
const NOTICE: Record<string, { n: Notice; law: string }> = {
  ES: { n: () => 15, law: "Estatuto de los Trabajadores art. 49.1.d (15 days in most collective agreements)" },
  DE: { n: () => 28, law: "BGB §622(1): four weeks" },
  FR: { n: () => 30, law: "Code du travail L1237-1: set by the collective agreement, usually one month" },
  IT: { n: () => 30, law: "Codice civile art. 2118: set by the CCNL, usually about a month" },
  PT: { n: (y) => (y < 2 ? 30 : 60), law: "Código do Trabalho art. 400: 30 days, 60 after two years" },
  GB: { n: () => 7, law: "Employment Rights Act 1996 s.86(2): one week" },
  IE: { n: () => 7, law: "Minimum Notice and Terms of Employment Act 1973: one week" },
  NL: { n: () => 30, law: "Burgerlijk Wetboek 7:672: one month" },
  BE: { n: (y) => (y < 0.25 ? 7 : y < 2 ? 14 : 28), law: "Loi sur les contrats de travail (2014 single status): one to four weeks" },
  AT: { n: () => 30, law: "Angestelltengesetz §20(4): one month" },
  CH: { n: (y) => (y < 1 ? 30 : 60), law: "Code des obligations art. 335c: one month, then two" },
  PL: { n: (y) => (y < 0.5 ? 14 : y < 3 ? 30 : 90), law: "Kodeks pracy art. 36: two weeks, one month, three months after three years" },
  RO: { n: () => 28, law: "Codul muncii art. 81: 20 working days" },
  EE: { n: () => 30, law: "Töölepingu seadus §85: 30 calendar days" },
  SE: { n: () => 30, law: "Lagen om anställningsskydd §11: one month" },
  DK: { n: () => 30, law: "Funktionærloven §2(3): one month" },
  FI: { n: (y) => (y < 5 ? 14 : 30), law: "Työsopimuslaki 6:4: 14 days, one month after five years" },
  NO: { n: () => 30, law: "Arbeidsmiljøloven §15-3: one month" },
  CZ: { n: () => 60, law: "Zákoník práce §51: two months" },
  HU: { n: () => 30, law: "Munka Törvénykönyve §69: 30 days" },
  GR: { n: () => 30, law: "Law 4808/2021 and before: usually one month" },
  US: { n: () => 0, law: "At-will employment: no notice by law (two weeks is the custom)" },
  CA: { n: () => 14, law: "Provincial employment standards: two weeks is the usual expectation" },
  UA: { n: () => 14, law: "Labour Code art. 38: two weeks" },
  BR: { n: () => 30, law: "CLT art. 487: 30 days" },
  MX: { n: () => 0, law: "Ley Federal del Trabajo: no notice required to resign" },
  AR: { n: () => 15, law: "Ley de Contrato de Trabajo art. 231: 15 days" },
  IN: { n: () => 30, law: "Set by the contract: usually 30 to 90 days" },
};
export function resignNotice(cc: string, yrs: number) {
  const r = NOTICE[cc];
  return r ? { days: r.n(yrs), law: r.law } : { days: 30, law: "Usual local practice: about a month" };
}
/** monthly payments a year: 14 where two extra pays are the law or near-universal, 13 with a 13th month */
const PAYS: Record<string, number> = { ES: 14, PT: 14, AT: 14, GR: 14, IT: 13, BR: 13, PH: 13, BE: 13, NL: 12, MX: 12 };
export const paysAYear = (cc: string) => PAYS[cc] ?? 12;
/** the notice rules, for the language files (shown with tr) */
export const jobLawLabels = () => [
  tr("Estatuto de los Trabajadores art. 49.1.d (15 days in most collective agreements)"),
  tr("BGB §622(1): four weeks"),
  tr("Code du travail L1237-1: set by the collective agreement, usually one month"),
  tr("Codice civile art. 2118: set by the CCNL, usually about a month"),
  tr("Código do Trabalho art. 400: 30 days, 60 after two years"),
  tr("Employment Rights Act 1996 s.86(2): one week"),
  tr("Minimum Notice and Terms of Employment Act 1973: one week"),
  tr("Burgerlijk Wetboek 7:672: one month"),
  tr("Loi sur les contrats de travail (2014 single status): one to four weeks"),
  tr("Angestelltengesetz §20(4): one month"),
  tr("Code des obligations art. 335c: one month, then two"),
  tr("Kodeks pracy art. 36: two weeks, one month, three months after three years"),
  tr("Codul muncii art. 81: 20 working days"),
  tr("Töölepingu seadus §85: 30 calendar days"),
  tr("Lagen om anställningsskydd §11: one month"),
  tr("Funktionærloven §2(3): one month"),
  tr("Työsopimuslaki 6:4: 14 days, one month after five years"),
  tr("Arbeidsmiljøloven §15-3: one month"),
  tr("Zákoník práce §51: two months"),
  tr("Munka Törvénykönyve §69: 30 days"),
  tr("Law 4808/2021 and before: usually one month"),
  tr("At-will employment: no notice by law (two weeks is the custom)"),
  tr("Provincial employment standards: two weeks is the usual expectation"),
  tr("Labour Code art. 38: two weeks"),
  tr("CLT art. 487: 30 days"),
  tr("Ley Federal del Trabajo: no notice required to resign"),
  tr("Ley de Contrato de Trabajo art. 231: 15 days"),
  tr("Set by the contract: usually 30 to 90 days"),
  tr("Usual local practice: about a month"),
  tr("On probation: either side can end it without notice"),
];
