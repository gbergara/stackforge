// [#80] The war from 24 February 2022, for companies with staff in Ukraine or Russia.
// UKRAINE: martial law, mobilisation and Diia City.
//  - who it touches: staff working in Ukraine, by the sex recorded for each person (#126); of the men, 0.49 ÷ 0.76 are
//    liable for service, drawn once from their id (men 76% of Ukrainian IT: DOU salary survey, December 2023).
//  - martial law (Presidential Decree 64/2022, from 24 Feb 2022): men 18–60 may not leave the country (State Border
//    Guard Service rules), so a man working in Ukraine can't be relocated abroad.
//  - mobilisation: about 5,000 IT specialists were serving by 14 November 2023, 1.72 years into the war (IT Ukraine
//    Association via DOU), of about 150,000 liable for service out of 307,000 (the association, May 2023): 49% of staff
//    are liable, each with a hazard of 5000 ÷ 150000 ÷ 1.72 ≈ 1.9% a year. A man
//    called up keeps his job but is away and unpaid (Labour Code art. 119; Law 2352-IX of 1 July 2022 ended the
//    employer's duty to pay), and can't be dismissed while he serves (art. 40). Diia City residents may reserve up to
//    half of their liable staff (Cabinet Resolution 76 of 27 January 2023), so the hazard halves for them from 2023.
//  - Diia City (from 8 February 2022, Law 1667-IX): a Ukrainian IT company may join; its employer social contribution
//    (ESV, 22%) is paid on the minimum wage instead of the full salary. Under martial law the 9-person and €1,200
//    average-pay tests are suspended, so any company with an entity in Ukraine qualifies.
// RUSSIA:
//  - partial mobilisation (Decree 647, 21 September 2022): 300,000 called from a pool of about 25 million (Defence
//    Minister Shoigu, 21 September 2022), 1.2% of liable men, in one wave that was declared complete on 28 October.
//    Staff of accredited IT companies were deferred (Ministry of Digital Development, 23 September 2022).
//  - emigration: about 100,000 IT specialists, some 10% of the industry, were abroad by December 2022, and 80% of
//    them still worked for Russian companies (Minister Shadayev to the State Duma, 20 December 2022): 2% of staff quit,
//    in two waves (March and the autumn mobilisation).
//  - IT accreditation (reopened 10 October 2022): profit tax 0% in 2022–2024 and 5% in 2025–2030 (Tax Code art. 284
//    §1.15), employer insurance contributions 7.6% (art. 427 §2.2).
import type { GameState, Person } from "./types";
import { dateOf } from "./core";
import { tr } from "../i18n/core";
import { fxRate } from "./countryInfo";

const ymd = (s: GameState) => {
  const d = dateOf(s);
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
};
export const WAR_FROM = 20220224;
export const DIIA_FROM = 20220208;
export const MEN_IN_IT = 0.76;
export const LIABLE = 150 / 307;
export const MOBILISE_YEAR = 5000 / 150000 / 1.72;
export const atWar = (s: GameState) => ymd(s) >= WAR_FROM;

/** Ukraine's monthly minimum wage, UAH (laws on the State Budget). */
const MIN_WAGE: [number, number][] = [
  [20220101, 6500],
  [20221001, 6700],
  [20240101, 7100],
  [20240401, 8000],
  [20260101, 8647],
];
export function minWageEur(s: GameState) {
  const k = ymd(s);
  let v = MIN_WAGE[0][1];
  for (const [d, w] of MIN_WAGE) if (k >= d) v = w;
  return v / (fxRate("UA", dateOf(s).getFullYear())?.rate ?? 45);
}
/** Diia City employer contribution as a share of this salary: 22% of the minimum wage. */
export const diiaSS = (s: GameState, salary: number, normal: number) => Math.min(normal, (0.22 * minWageEur(s)) / Math.max(1, salary));

/** A fixed draw in [0, 1) per person (FNV-1a of the id, then fmix32). */
function draw(p: Person) {
  let h = 2166136261;
  for (const ch of p.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  // MurmurHash3's fmix32 finaliser spreads ids that differ in one character
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}
/** A man (the exit ban): the recorded sex (#126); the DOU share only for someone without one. */
export const isMan = (p: Person) => (p.sex ? p.sex === "m" : draw(p) < MEN_IN_IT);
/** Liable for military service: men, of whom LIABLE ÷ MEN_IN_IT are liable (age, health and other exemptions). */
export const liable = (p: Person) => isMan(p) && draw(p) < LIABLE / MEN_IN_IT;

/** A move abroad from Ukraine under martial law: the reason it's blocked, or "". */
export function exitBan(s: GameState, p: Person, from: string, to: string): string {
  if (!atWar(s) || from !== "UA" || to === "UA" || !isMan(p)) return "";
  return tr("Under martial law, men aged 18–60 can't leave Ukraine: {{v0}} can't move abroad.", { v0: p.name.split(" ")[0] });
}
/** Profit tax for an accredited IT company in Russia, or null when the normal rate applies. */
export const ruItCit = (s: GameState, yr: number) => (s.itAcc == null ? null : yr >= 2025 ? 0.05 : yr >= 2022 ? 0 : null);
export const RU_IT_SS = 0.076;
