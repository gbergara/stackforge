import { tr } from "../../i18n/core";
// [#33] Industries your business products can sell to: Eurostat Structural Business Statistics (sbs_ovw_act, EU-27,
// 2022): the number of enterprises and their value added by NACE Rev. 2 section, for the business economy (B–S
// without public administration and membership organisations). share = the section's enterprises ÷ all; value =
// its value added per enterprise ÷ the average (€312k). The rules are the ones a software supplier meets there.
export type IndustryId =
  "retail" | "pro" | "construction" | "health" | "manufacturing" | "hospitality" | "transport" | "education" | "finance";
export interface Rule {
  from: number;
  l: string;
  /** compliance work a product must ship before it may sell there (from that year; announced a year ahead) */
  f?: string;
}
export interface Industry {
  id: IndustryId;
  nace: string;
  l: string;
  /** [#135] a picture for the industry, shown beside its name (decorative) */
  icon: string;
  share: number;
  value: number;
  rules: Rule[];
}
export const INDUSTRY: Record<string, Industry> = {} as never;
export const INDUSTRIES: Industry[] = [
  {
    id: "retail",
    nace: "G",
    icon: "🛒",
    l: "Retail and wholesale",
    share: 0.181,
    value: 0.87,
    rules: [{ from: 2004, l: "Card payments: PCI DSS (from December 2004)" }],
  },
  { id: "pro", nace: "M", icon: "💼", l: "Professional services", share: 0.156, value: 0.46, rules: [] },
  { id: "construction", nace: "F", icon: "🏗️", l: "Construction", share: 0.121, value: 0.55, rules: [] },
  {
    id: "health",
    nace: "Q",
    icon: "🏥",
    l: "Health and social care",
    share: 0.073,
    value: 0.81,
    rules: [
      {
        from: 1999,
        l: "Health data needs the highest security level (Spain: RD 994/1999, then RD 1720/2007)",
        f: "High-level data security",
      },
      { from: 2018, l: "Health data is a special category (GDPR art. 9, from 25 May 2018)", f: "GDPR special-category safeguards" },
      { from: 2021, l: "Software used for diagnosis or treatment is a medical device (EU MDR 2017/745, from 26 May 2021)" },
    ],
  },
  { id: "manufacturing", nace: "C", icon: "🏭", l: "Manufacturing", share: 0.067, value: 3.6, rules: [] },
  { id: "hospitality", nace: "I", icon: "🍽️", l: "Hotels and restaurants", share: 0.061, value: 0.46, rules: [] },
  { id: "transport", nace: "H", icon: "🚚", l: "Transport and logistics", share: 0.044, value: 1.45, rules: [] },
  {
    id: "education",
    nace: "P",
    icon: "🎓",
    l: "Education",
    share: 0.029,
    value: 0.24,
    rules: [{ from: 2018, l: "Children's data needs parental consent under 13–16 (GDPR art. 8)", f: "Parental consent" }],
  },
  {
    id: "finance",
    nace: "K",
    icon: "🏦",
    l: "Finance and insurance",
    share: 0.027,
    value: 3.34,
    rules: [
      { from: 2018, l: "Payment services: PSD2 (Directive 2015/2366, from 13 January 2018)" },
      { from: 2025, l: "Banks' software suppliers: DORA (Regulation 2022/2554, from 17 January 2025)", f: "DORA resilience testing" },
    ],
  },
];
for (const i of INDUSTRIES) INDUSTRY[i.id] = i;

/** The names and rules above, listed so the language files get them (shown with tr(i.l) and tr(r.l)). */
export const industryLabels = () => [
  tr("Retail and wholesale"),
  tr("Card payments: PCI DSS (from December 2004)"),
  tr("Professional services"),
  tr("Construction"),
  tr("Health and social care"),
  tr("Health data needs the highest security level (Spain: RD 994/1999, then RD 1720/2007)"),
  tr("Health data is a special category (GDPR art. 9, from 25 May 2018)"),
  tr("Software used for diagnosis or treatment is a medical device (EU MDR 2017/745, from 26 May 2021)"),
  tr("Manufacturing"),
  tr("High-level data security"),
  tr("GDPR special-category safeguards"),
  tr("Parental consent"),
  tr("DORA resilience testing"),
  tr("Hotels and restaurants"),
  tr("Transport and logistics"),
  tr("Education"),
  tr("Children's data needs parental consent under 13–16 (GDPR art. 8)"),
  tr("Finance and insurance"),
  tr("Payment services: PSD2 (Directive 2015/2366, from 13 January 2018)"),
  tr("Banks' software suppliers: DORA (Regulation 2022/2554, from 17 January 2025)"),
];
