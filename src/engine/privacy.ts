// [#20] Data protection: breaches and what they cost, under the law of the day.
//  - breach hazard: an organisation holding 10,000+ personal records has a 27.9% chance of a breach of at least 10,000
//    records within 24 months (IBM Security & Ponemon Institute, Cost of a Data Breach Study 2018), so a monthly
//    hazard of 1 − (1 − 0.279)^(1/24) ≈ 1.35% while one of your products has 10,000 or more users.
//  - size: the average breach exposes 24,615 records (same study); here lognormal with σ = 0.8 and μ = −σ²/2 so its
//    mean is that average, never more than the product's users.
//  - cost [#172]: a breach's cost grows far slower than its size, so a flat cost per record overcharges small breaches.
//    Verizon's 2015 DBIR fitted cost to records on a log-log scale; its published expected costs ($25,450 for 100
//    records, $67,480 for 1,000, $474,600 for 100,000) lie on cost = $25,450 × (records / 100)^0.4235 (2015 dollars),
//    which also gives $3.3M for 10M records, inside the report's $2.1–5.2M. Moved with prices (2.5% a year) and turned
//    into euros at the year's dollar rate.
//  - the law: before 2000, no fine. From 2000, Spain's LOPD (Ley Orgánica 15/1999): keeping personal data without
//    proper security is a serious infringement (art. 44.3.h), fined €60,101.21–300,506.05 (art. 45), from 2011
//    €40,001–300,000 (Ley 2/2011); the agency starts at the bottom of the range. From 25 May 2018, the GDPR: the
//    breach must be notified within 72 hours (art. 33) and the fine is the Spanish agency's average that year (CMS
//    Enforcement Tracker: €48,000 in 2019, €55,000 in 2022), at most 2% of turnover or €10M (art. 83(4)).
import type { GameState, Product } from "./types";
import { dateOf, feed, fmt$, numLoc, rng, year } from "./core";
import { feedMsg } from "../i18n/messages";
import { spend } from "./ledger";
import { fxRate } from "./countryInfo";
import { myRevenue } from "./ranking";
import { hqCountry } from "./ledger";
import { EEA_FROM } from "./data/permits";
import { opsNeedEffort } from "./reliability";

/** [#130] Security work (IBM Security, Cost of a Data Breach Report 2023): extensive security AI and automation cut the
 *  average breach cost by $1.76M of $4.45M (−40%) and its lifecycle (time to identify and contain, 277 days on average:
 *  204 + 73) by 108 days. Security maturity m (security effort on the product, averaged over working days, at each
 *  person's security skill, against the same need as its on-call rota) moves a breach along those lines. The chance of
 *  a breach is unchanged: no study gives one by security effort. */
export const SEC_SAVE = 1.76 / 4.45,
  LIFECYCLE = 277,
  LIFE_CUT = 108;
export const secLevel = (p: Product) => Math.min(1, (p.secAvg ?? 0) / opsNeedEffort(p));
/** days to identify and contain a breach on this product now */
export const breachDays = (p: Product) => Math.round(LIFECYCLE - LIFE_CUT * secLevel(p));
export const BREACH_24M = 0.279;
export const monthlyBreach = 1 - Math.pow(1 - BREACH_24M, 1 / 24);
export const AVG_RECORDS = 24615;
const usdPerEur = (y: number) => fxRate("US", y)?.rate ?? 1.1;
/** [#172] What a breach of so many records costs in euros in a year (Verizon DBIR 2015 log-log model). */
export const breachCost = (records: number, y: number) =>
  (25450 * Math.pow(Math.max(1, records) / 100, 0.4235) * Math.pow(1.025, y - 2015)) / usdPerEur(y);
/** Average cost of one lost record in a breach of that size. */
export const perRecord = (y: number, records = 1000) => breachCost(records, y) / Math.max(1, records);

/** The law that applies to the company on a day: none, Spain's LOPD (two fine scales) or the GDPR (the EEA, and the
 *  UK, which kept it as the UK GDPR). Elsewhere the game has no fine yet. */
export function privacyLaw(s: GameState): "none" | "lopd" | "lopd2011" | "gdpr" {
  const d = dateOf(s),
    k = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(),
    cc = s.company?.cc ?? hqCountry(s);
  if (k >= 20180525 && (cc in EEA_FROM || cc === "GB")) return "gdpr";
  if (cc !== "ES") return "none";
  return k >= 20110306 ? "lopd2011" : k >= 20000114 ? "lopd" : "none";
}
/** The Spanish agency's average GDPR fine in a year (CMS Enforcement Tracker), interpolated and held flat outside. */
const AEPD_AVG: [number, number][] = [
  [2019, 48000],
  [2022, 55000],
];
const avgFine = (y: number) => {
  const [[y0, v0], [y1, v1]] = AEPD_AVG;
  return y <= y0 ? v0 : y >= y1 ? v1 : v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
};
/** The fine for a breach under today's law. */
export function breachFine(s: GameState): number {
  const law = privacyLaw(s);
  if (law === "none") return 0;
  if (law === "lopd") return 60101.21;
  if (law === "lopd2011") return 40001;
  const cap = Math.max(10e6, 0.02 * myRevenue(s).ttm);
  return Math.min(cap, Math.round(avgFine(year(s))));
}

/** Monthly: a breach may hit a product with 10,000+ users. */
export function privacyMonth(s: GameState) {
  if (!s.company) return;
  const big = s.products.filter((p) => p.stage !== "dev" && p.users >= 10000);
  if (!big.length) return;
  const r = rng(s);
  if (!r.chance(monthlyBreach)) return;
  const tot = big.reduce((a, p) => a + p.users, 0);
  let u = r.range(0, tot),
    p: Product = big[0];
  for (const x of big)
    if ((u -= x.users) <= 0) {
      p = x;
      break;
    }
  breach(s, p, Math.round(Math.min(p.users, AVG_RECORDS * Math.exp(r.gauss(-0.32, 0.8)))));
}

export function breach(s: GameState, p: Product, records: number) {
  const y = year(s),
    cost = Math.round(breachCost(records, y) * (1 - SEC_SAVE * secLevel(p))),
    fine = breachFine(s),
    law = privacyLaw(s);
  spend(s, "Legal & admin|Data breach", cost, `Data breach at ${p.name}: ${records} records`);
  if (fine) spend(s, "Legal & admin|Data protection fine", fine, `Data protection fine for the breach at ${p.name}`);
  (s.breaches ??= []).push({ d: s.day, prod: p.name, records, cost, fine, law, days: breachDays(p) });
  feed(
    s,
    "bad",
    feedMsg("Data breach at {{name}}", { name: p.name }),
    law === "gdpr"
      ? feedMsg(
          "{{v0}} users' personal data leaked. The response, the letters to users and the customers who leave cost {{v1}}. Under the GDPR you notified the data protection authority within 72 hours; its fine: {{v2}}.",
          { v0: records.toLocaleString(numLoc()), v1: fmt$(cost), v2: fmt$(fine) },
        )
      : law === "none"
        ? feedMsg(
            "{{v0}} users' personal data leaked. The response, the letters to users and the customers who leave cost {{v1}}. No data protection fine applies to your company yet.",
            { v0: records.toLocaleString(numLoc()), v1: fmt$(cost) },
          )
        : feedMsg(
            "{{v0}} users' personal data leaked. The response, the letters to users and the customers who leave cost {{v1}}. Under the LOPD, data kept without proper security is a serious infringement: the AEPD fines you {{v2}}.",
            { v0: records.toLocaleString(numLoc()), v1: fmt$(cost), v2: fmt$(fine) },
          ),
  );
}
