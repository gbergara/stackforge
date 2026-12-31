import { tr } from "../../i18n/core";
// [#95] Your side of an employment contract, by country: the notice you give when you resign, and how many payments the
// year's pay comes in. Notice from the labour codes (ILO EPLex summaries; the article is next to each country). Where the
// law leaves it to collective agreements, the usual figure in them. Payments: the number of monthly pays a year by law or
// near-universal agreement (Spain's two "pagas extra", Italy's "tredicesima", Brazil's "13º salário"…).

/** the law behind the notice you give when you resign; the days are in dzygar/game/src/dayjob.rs */
const NOTICE: Record<string, string> = {
  ES: "Estatuto de los Trabajadores art. 49.1.d (15 days in most collective agreements)",
  DE: "BGB §622(1): four weeks",
  FR: "Code du travail L1237-1: set by the collective agreement, usually one month",
  IT: "Codice civile art. 2118: set by the CCNL, usually about a month",
  PT: "Código do Trabalho art. 400: 30 days, 60 after two years",
  GB: "Employment Rights Act 1996 s.86(2): one week",
  IE: "Minimum Notice and Terms of Employment Act 1973: one week",
  NL: "Burgerlijk Wetboek 7:672: one month",
  BE: "Loi sur les contrats de travail (2014 single status): one to four weeks",
  AT: "Angestelltengesetz §20(4): one month",
  CH: "Code des obligations art. 335c: one month, then two",
  PL: "Kodeks pracy art. 36: two weeks, one month, three months after three years",
  RO: "Codul muncii art. 81: 20 working days",
  EE: "Töölepingu seadus §85: 30 calendar days",
  SE: "Lagen om anställningsskydd §11: one month",
  DK: "Funktionærloven §2(3): one month",
  FI: "Työsopimuslaki 6:4: 14 days, one month after five years",
  NO: "Arbeidsmiljøloven §15-3: one month",
  CZ: "Zákoník práce §51: two months",
  HU: "Munka Törvénykönyve §69: 30 days",
  GR: "Law 4808/2021 and before: usually one month",
  US: "At-will employment: no notice by law (two weeks is the custom)",
  CA: "Provincial employment standards: two weeks is the usual expectation",
  UA: "Labour Code art. 38: two weeks",
  BR: "CLT art. 487: 30 days",
  MX: "Ley Federal del Trabajo: no notice required to resign",
  AR: "Ley de Contrato de Trabajo art. 231: 15 days",
  IN: "Set by the contract: usually 30 to 90 days",
};
export const noticeLaw = (cc: string) => NOTICE[cc] ?? "Usual local practice: about a month";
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
