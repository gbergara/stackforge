// [#90] How a founder can go and live in another country. Citizens of the EU/EEA (and Switzerland, from 2002) may live
// anywhere in it and set up a business there (freedom of establishment, Treaty art. 49; Directive 2004/38/EC: register
// as a resident after three months). Everyone else needs a residence permit: one for self-employment or an investor
// (run a company and freelance there), a start-up visa (found a company, usually with an endorsement), or a digital
// nomad visa (live there, working only for employers and clients abroad: no local company).
// Each route as the law set it up, with the year it opened or closed. Fees are the state's fees, in euros at the rate
// of their year; funds are the proof of means asked (a year of the minimum income for nomad visas, the investment or
// capital for investor routes). Refusal odds are approximate, from published approval rates where there are any.
// Sources: UK Immigration Rules (business person; Tier 1 Entrepreneur 2008–2019; Start-up and Innovator 2019–2023;
// Innovator Founder 2023); US INA §101(a)(15)(E) (E-2); Ireland INIS STEP (2012; €50,000 from 2016); IND (NL self-
// employment points test; start-up visa 2015; Dutch-American Friendship Treaty); AufenthG §21 (DE); CESEDA (FR talent
// passport 2016, French Tech Visa 2017); Ley 14/2013 and Ley 28/2022 (ES); Lei 23/2007 and Lei 18/2022 (PT D2, D8);
// Estonian Aliens Act (start-up visa 2017, digital nomad visa 2020); IRCC (Start-up Visa 2013); OUG 194/2002 and Law
// 22/2022 (RO); Croatian Aliens Act 2021; Greek Law 4825/2021; Italia Startup Visa (2014) and DL 4/2019 (IT nomad visa
// 2024); Residency Malta (Nomad Residence Permit 2021); Dubai Remote Work (2020); Georgia "Remotely from Georgia"
// (2020); Brazil RN CNIg 45/2021; Mexican Ley de Migración (2011); Costa Rica Ley 10008; Colombia Res. 5477/2022;
// Japan ISA (business manager; digital nomad 2024); Korea F-1-D (2024) and D-8-4 (2013); Thailand LTR (2022) and DTV
// (2024); Singapore EntrePass (2004); Australia subclass 188 (2012–2024).
import type { Ymd } from "./permits";

/** what a permit lets you do: run a local company and freelance (self, startup, invest), or only work for abroad */
export type Stay = "self" | "startup" | "invest" | "nomad";
export interface ResRoute {
  id: string;
  name: string;
  kind: Stay;
  from?: Ymd;
  to?: Ymd;
  /** days to a decision */ days: [number, number];
  /** state fees, € */ fee: number;
  /** proof of means, € */ funds: number;
  refuse: number;
  /** only for citizens of these countries */ only?: string[];
}
const R = (
  id: string,
  name: string,
  kind: Stay,
  days: [number, number],
  fee: number,
  funds: number,
  refuse: number,
  from?: Ymd,
  to?: Ymd,
  only?: string[],
): ResRoute => ({ id, name, kind, days, fee, funds, refuse, from, to, only });

export const RES_ROUTES: Record<string, ResRoute[]> = {
  GB: [
    R("bp", "Business person visa", "invest", [30, 90], 300, 240000, 0.3, undefined, 20080630),
    R("t1e", "Tier 1 (Entrepreneur) visa", "invest", [21, 56], 900, 240000, 0.4, 20080630, 20190329),
    R("su", "Start-up visa", "startup", [21, 56], 400, 1100, 0.25, 20190329, 20230413),
    R("inn", "Innovator visa", "startup", [21, 56], 1200, 58000, 0.3, 20190329, 20230413),
    R("innf", "Innovator Founder visa", "startup", [21, 56], 2500, 1500, 0.3, 20230413),
  ],
  US: [R("e2", "E-2 treaty investor visa", "invest", [60, 180], 300, 100000, 0.25)],
  IE: [
    R("bp", "Business permission", "invest", [60, 120], 300, 300000, 0.3, undefined, 20120416),
    R("step", "Start-up Entrepreneur Programme (STEP)", "startup", [60, 120], 350, 75000, 0.3, 20120416, 20160101),
    R("step", "Start-up Entrepreneur Programme (STEP)", "startup", [60, 120], 350, 50000, 0.3, 20160101),
  ],
  NL: [
    R("self", "Residence permit for self-employment (points test)", "self", [90, 150], 350, 15000, 0.4),
    R("su", "Start-up visa (with a facilitator)", "startup", [30, 90], 350, 12000, 0.15, 20150101),
    R("daft", "Dutch-American Friendship Treaty", "self", [30, 90], 350, 4500, 0.05, undefined, undefined, ["US"]),
  ],
  DE: [
    R("self", "Residence permit for self-employment (Ausländergesetz)", "invest", [90, 180], 100, 500000, 0.5, undefined, 20050101),
    R("self", "Residence permit for self-employment (§21 AufenthG)", "invest", [60, 150], 100, 250000, 0.35, 20050101, 20090101),
    R("self", "Residence permit for self-employment (§21 AufenthG)", "self", [60, 150], 100, 30000, 0.35, 20090101),
    R("free", "Freelance residence permit (§21(5) AufenthG)", "self", [60, 120], 100, 10000, 0.3, 20050101),
  ],
  FR: [
    R("self", "Residence card for a business activity", "self", [60, 150], 250, 20000, 0.4, undefined, 20161101),
    R("talent", "Talent passport: company founder", "startup", [30, 60], 270, 30000, 0.15, 20161101),
    R("ftv", "French Tech Visa", "startup", [30, 60], 270, 20000, 0.1, 20170601),
  ],
  ES: [
    R("self", "Self-employment residence and work authorisation", "self", [90, 180], 200, 20000, 0.4),
    R("ent", "Entrepreneur visa (Ley 14/2013)", "startup", [20, 45], 80, 6400, 0.15, 20130929),
    R("dn", "Digital nomad visa (Ley 28/2022)", "nomad", [20, 45], 80, 30240, 0.1, 20230101),
  ],
  PT: [
    R("self", "Residence visa for self-employment", "self", [60, 120], 90, 7000, 0.35, undefined, 20070804),
    R("d2", "Entrepreneur visa (D2)", "self", [60, 120], 90, 7000, 0.3, 20070804),
    R("su", "StartUP Visa", "startup", [30, 90], 90, 5500, 0.15, 20180101),
    R("d8", "Digital nomad visa (D8)", "nomad", [30, 90], 90, 36480, 0.1, 20221030),
  ],
  EE: [
    R("ent", "Residence permit for enterprise", "invest", [60, 120], 160, 65000, 0.3),
    R("su", "Start-up visa", "startup", [15, 45], 100, 3000, 0.15, 20170118),
    R("dn", "Digital nomad visa", "nomad", [15, 30], 100, 42048, 0.1, 20200801),
  ],
  CA: [
    R("ent", "Entrepreneur and self-employed immigration", "invest", [365, 730], 1000, 300000, 0.4, undefined, 20110701),
    R("suv", "Start-up Visa", "startup", [180, 540], 1500, 9000, 0.2, 20130401),
  ],
  RO: [
    R("biz", "Long-stay visa for business", "invest", [45, 90], 120, 70000, 0.3),
    R("dn", "Digital nomad visa", "nomad", [10, 30], 120, 44400, 0.1, 20220112),
  ],
  HR: [R("dn", "Temporary stay for digital nomads", "nomad", [30, 60], 70, 26784, 0.05, 20210101)],
  GR: [R("dn", "Digital nomad visa", "nomad", [10, 30], 75, 42000, 0.1, 20210904)],
  IT: [
    R("auto", "Self-employment visa (lavoro autonomo)", "self", [90, 180], 116, 8500, 0.5),
    R("su", "Italia Startup Visa", "startup", [30, 60], 116, 50000, 0.15, 20140624),
    R("dn", "Digital nomad visa", "nomad", [30, 90], 116, 28000, 0.1, 20240405),
  ],
  MT: [R("nrp", "Nomad Residence Permit", "nomad", [30, 60], 300, 32400, 0.05, 20210601)],
  AE: [
    R("fz", "Free-zone company investor visa", "self", [15, 45], 3500, 15000, 0.05, 20040101),
    R("rw", "Remote work visa", "nomad", [5, 15], 550, 38400, 0.05, 20201015),
  ],
  GE: [R("rfg", "Remotely from Georgia", "nomad", [10, 20], 0, 22200, 0.05, 20200724)],
  BR: [
    R("inv", "Investor visa", "invest", [60, 120], 200, 100000, 0.2),
    R("dn", "Digital nomad visa", "nomad", [15, 45], 100, 16800, 0.1, 20220124),
  ],
  MX: [R("tr", "Temporary resident visa (economic solvency)", "nomad", [15, 45], 350, 44000, 0.1, 20111109)],
  CR: [R("dn", "Digital nomad stay (Ley 10008)", "nomad", [15, 30], 100, 33000, 0.05, 20220101)],
  CO: [R("dn", "Digital nomad visa", "nomad", [10, 30], 230, 9000, 0.1, 20221022)],
  JP: [
    R("bm", "Business manager visa", "invest", [30, 90], 30, 33000, 0.3, undefined, 20251016),
    R("bm", "Business manager visa", "invest", [30, 90], 30, 190000, 0.35, 20251016),
    R("dn", "Digital nomad visa", "nomad", [10, 30], 30, 62000, 0.1, 20240331),
  ],
  KR: [
    R("d84", "Start-up visa (D-8-4)", "startup", [30, 60], 60, 10000, 0.3, 20130501),
    R("f1d", "Workation visa (F-1-D)", "nomad", [10, 30], 60, 58000, 0.1, 20240101),
  ],
  TH: [
    R("ltr", "Long-Term Resident visa (work from Thailand)", "nomad", [20, 40], 1300, 73000, 0.1, 20220901),
    R("dtv", "Destination Thailand Visa", "nomad", [5, 15], 270, 13000, 0.1, 20240715),
  ],
  SG: [R("ep", "EntrePass", "startup", [20, 60], 200, 35000, 0.4, 20040101)],
  AU: [R("188", "Business Innovation and Investment visa (188)", "invest", [180, 540], 3500, 800000, 0.3, 20120701, 20240701)],
};
/** anywhere else: a residence permit to work for yourself, with a year of a developer's pay there as proof of means */
export const GENERIC_SELF = (funds: number): ResRoute =>
  R("self", "Residence permit for self-employment", "self", [45, 120], 200, funds, 0.3);
