// [#96] Rules for foreigners buying a home, by country and date. Who a rule applies to:
//   foreign: anyone who isn't a citizen · nonres: a foreigner who doesn't live there (for a home you buy to move into,
//   you count as living there if you may: free movement or a residence permit) · nonEea: a foreigner who isn't an
//   EU/EEA citizen buying in an EU/EEA country.
// What: any home, or only a house with its land (flats in a building are allowed where only land is restricted).
// Effect: ban; permit (applied for like a residence permit: fees, waiting time, refusal odds; valid for a year); or
// tax (a surcharge on the price). Where several apply, a ban wins, then a permit; taxes add up.
// Sources: Denmark Acquisition of Real Property Act (Erhvervelsesloven) §1; Malta Immovable Property (Acquisition by
// Non-Residents) Act, Cap. 246; Switzerland Federal Act on the Acquisition of Real Estate by Persons Abroad (Lex Koller,
// 1985); Poland Act of 24 March 1920 on the Acquisition of Real Estate by Foreigners (EU second-home transition to
// 2009); Hungary Gov. Decree 251/2014 (county permits; EU citizens free from accession 2004); Romania Constitution art.
// 44 and Law 312/2005; Bulgaria Constitution art. 22 (amended 2005; EU transition to 2012); Croatia Act on Ownership
// art. 356 (reciprocity; EU citizens free from the 2009 SAA); Austria Grundverkehrsgesetze of the Länder; Canada
// Prohibition on the Purchase of Residential Property by Non-Canadians Act (2023–2027), BC Property Transfer Tax Act
// (additional tax 15% 2016, 20% 2018), Ontario Non-Resident Speculation Tax (15% 2017, 20% and 25% 2022); New Zealand
// Overseas Investment Amendment Act 2018; Australia Foreign Acquisitions and Takeovers Act 1975 (FIRB fees from Dec
// 2015; ban on established dwellings 1 April 2025 – 31 March 2027); Singapore Stamp Duties Act (ABSD for foreigners
// 10% 2011 → 60% 2023) and Residential Property Act 1973 (landed homes); Hong Kong Buyer's Stamp Duty 2012–2024; UK
// SDLT non-resident surcharge (Finance Act 2021); Thailand Land Code 1954; Philippines Constitution art. XII;
// Indonesia Basic Agrarian Law 1960; Vietnam Housing Law 2014; India FEMA 1999; China Circular 171 (2006); Dubai Law
// No. 7 of 2006 and the 2002 freehold decree.
import type { Ymd } from "./permits";

export type BuyWho = "foreign" | "nonres" | "nonEea";
export interface BuyPermit {
  name: string;
  fee: number;
  days: [number, number];
  refuse: number;
}
export interface BuyRule {
  name: string;
  who: BuyWho;
  what: "any" | "house";
  effect: "ban" | "permit" | "tax";
  from?: Ymd;
  to?: Ymd;
  rate?: number;
  permit?: BuyPermit;
  /** only in this city */ city?: string;
  /** citizens of these countries are exempt */ exempt?: string[];
}
const P = (name: string, fee: number, days: [number, number], refuse: number): BuyPermit => ({ name, fee, days, refuse });
const PL_P = P("Interior Ministry permit to buy property (Act of 24 March 1920)", 400, [60, 120], 0.2);
const HU_P = P("County government office permit", 150, [30, 90], 0.1);
const HR_P = P("Ministry of Justice approval (reciprocity)", 50, [60, 180], 0.2);
const tax = (name: string, who: BuyWho, rate: number, from: Ymd, to?: Ymd, city?: string): BuyRule => ({
  name,
  who,
  what: "any",
  effect: "tax",
  rate,
  from,
  to,
  city,
});

export const BUY_RULES: Record<string, BuyRule[]> = {
  DK: [
    {
      name: "Permission to buy (Acquisition of Real Property Act)",
      who: "nonres",
      what: "any",
      effect: "permit",
      permit: P("Ministry of Justice permission to buy", 0, [30, 90], 0.5),
    },
  ],
  MT: [
    {
      name: "AIP permit (Cap. 246)",
      who: "nonres",
      what: "any",
      effect: "permit",
      permit: P("Acquisition of Immovable Property (AIP) permit", 233, [30, 60], 0.05),
    },
  ],
  CH: [{ name: "Lex Koller: no homes for people living abroad", who: "nonres", what: "any", effect: "ban" }],
  PL: [
    { name: "Permit for foreigners (land and houses)", who: "foreign", what: "house", effect: "permit", permit: PL_P, to: 20040501 },
    { name: "Permit for non-EU citizens (land and houses)", who: "nonEea", what: "house", effect: "permit", permit: PL_P, from: 20040501 },
    {
      name: "Permit for second homes (EU transition)",
      who: "nonres",
      what: "house",
      effect: "permit",
      permit: PL_P,
      from: 20040501,
      to: 20090501,
    },
  ],
  HU: [
    { name: "Permit for foreigners", who: "foreign", what: "any", effect: "permit", permit: HU_P, to: 20040501 },
    { name: "Permit for non-EU citizens", who: "nonEea", what: "any", effect: "permit", permit: HU_P, from: 20040501 },
  ],
  RO: [
    { name: "No land for foreigners (Constitution art. 44)", who: "foreign", what: "house", effect: "ban", to: 20070101 },
    { name: "Land only with a reciprocity treaty", who: "nonEea", what: "house", effect: "ban", from: 20070101 },
    {
      name: "EU citizens' land after seven years, unless resident (Law 312/2005)",
      who: "nonres",
      what: "house",
      effect: "ban",
      from: 20070101,
      to: 20140101,
    },
  ],
  BG: [
    { name: "No land for foreigners (Constitution art. 22)", who: "foreign", what: "house", effect: "ban", to: 20070101 },
    { name: "Land only with a treaty", who: "nonEea", what: "house", effect: "ban", from: 20070101 },
    {
      name: "EU citizens' land after five years, unless resident",
      who: "nonres",
      what: "house",
      effect: "ban",
      from: 20070101,
      to: 20120101,
    },
  ],
  HR: [
    { name: "Approval for foreigners (reciprocity)", who: "foreign", what: "any", effect: "permit", permit: HR_P, to: 20090201 },
    { name: "Approval for non-EU citizens (reciprocity)", who: "nonEea", what: "any", effect: "permit", permit: HR_P, from: 20090201 },
  ],
  AT: [
    {
      name: "Land transaction approval for non-EU citizens",
      who: "nonEea",
      what: "any",
      effect: "permit",
      permit: P("Land transaction approval (Grundverkehrsgesetz)", 300, [60, 120], 0.3),
    },
  ],
  CA: [
    {
      name: "Prohibition on the Purchase of Residential Property by Non-Canadians Act",
      who: "nonres",
      what: "any",
      effect: "ban",
      from: 20230101,
      to: 20270101,
    },
    tax("BC additional property transfer tax for foreign buyers", "foreign", 0.15, 20160802, 20180221, "yvr"),
    tax("BC additional property transfer tax for foreign buyers", "foreign", 0.2, 20180221, undefined, "yvr"),
    tax("Ontario Non-Resident Speculation Tax", "foreign", 0.15, 20170421, 20220330, "yto"),
    tax("Ontario Non-Resident Speculation Tax", "foreign", 0.2, 20220330, 20221025, "yto"),
    tax("Ontario Non-Resident Speculation Tax", "foreign", 0.25, 20221025, undefined, "yto"),
  ],
  NZ: [
    {
      name: "Overseas Investment Amendment Act 2018: no homes for overseas buyers",
      who: "nonres",
      what: "any",
      effect: "ban",
      from: 20181022,
      exempt: ["AU", "SG"],
    },
  ],
  AU: [
    {
      name: "FIRB approval for foreign buyers",
      who: "nonres",
      what: "any",
      effect: "permit",
      permit: P("FIRB approval (Foreign Acquisitions and Takeovers Act)", 0, [30, 40], 0.05),
      to: 20151201,
    },
    {
      name: "FIRB approval for foreign buyers",
      who: "nonres",
      what: "any",
      effect: "permit",
      permit: P("FIRB approval (Foreign Acquisitions and Takeovers Act)", 8500, [30, 40], 0.05),
      from: 20151201,
    },
    { name: "Ban on foreign purchases of established homes", who: "nonres", what: "any", effect: "ban", from: 20250401, to: 20270401 },
  ],
  SG: [
    { name: "No landed homes for foreigners (Residential Property Act)", who: "foreign", what: "house", effect: "ban" },
    tax("Additional Buyer's Stamp Duty for foreigners", "foreign", 0.1, 20111208, 20130112),
    tax("Additional Buyer's Stamp Duty for foreigners", "foreign", 0.15, 20130112, 20180706),
    tax("Additional Buyer's Stamp Duty for foreigners", "foreign", 0.2, 20180706, 20211216),
    tax("Additional Buyer's Stamp Duty for foreigners", "foreign", 0.3, 20211216, 20230427),
    tax("Additional Buyer's Stamp Duty for foreigners", "foreign", 0.6, 20230427),
  ],
  HK: [tax("Buyer's Stamp Duty", "foreign", 0.15, 20121027, 20240228)],
  GB: [tax("Stamp Duty Land Tax non-resident surcharge", "nonres", 0.02, 20210401)],
  TH: [{ name: "No land for foreigners (Land Code); condos within the foreign quota", who: "foreign", what: "house", effect: "ban" }],
  PH: [{ name: "No land for foreigners (Constitution art. XII); condos allowed", who: "foreign", what: "house", effect: "ban" }],
  ID: [{ name: "No land ownership for foreigners (Basic Agrarian Law)", who: "foreign", what: "house", effect: "ban" }],
  VN: [
    { name: "No homes for foreigners", who: "foreign", what: "any", effect: "ban", to: 20150701 },
    { name: "Flats only for foreigners (Housing Law 2014)", who: "foreign", what: "house", effect: "ban", from: 20150701 },
  ],
  IN: [{ name: "No homes for foreigners living abroad (FEMA)", who: "nonres", what: "any", effect: "ban" }],
  CN: [{ name: "Foreigners must live and work there (Circular 171)", who: "nonres", what: "any", effect: "ban", from: 20060711 }],
  AE: [{ name: "No freehold for foreigners before the 2002 freehold zones", who: "foreign", what: "any", effect: "ban", to: 20020501 }],
};
