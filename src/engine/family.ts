// [#30] Partner and children: your choices, with the chances real people have.
//  - meeting someone: in Spain the share of adults living in a couple goes from 2.4% at 18–24 to 51.8% at 25–49
//    (Eurostat LFS lfst_hhindws, 2019); read as one cohort from age 21 to 37 that is a monthly rate h with
//    (1 − 0.024)(1 − h)^192 = 1 − 0.518, h ≈ 0.37%. About half of single adults aren't looking (Pew Research Center,
//    2020), so while you look the chance is twice that: ≈ 0.73% a month.
//  - moving in together: your partner pays half the home's costs (an even split).
//  - trying for a child: the chance each month is 13.5% × the fecundability ratio for the carrier's age (Wesselink
//    et al. 2017, AJOG: ratio 1 at 21–24, 0.91 at 25–27, 0.88 at 28–30, 0.87 at 31–33, 0.82 at 34–36, 0.60 at 37–39,
//    0.40 at 40–45; 13.5% at 21–24 because 79.3% of the 25–27 group conceived within 12 cycles:
//    1 − (1 − 0.135 × 0.91)^12 ≈ 0.79). The baby is born 280 days later. Your partner is your age.
//  - a child costs what Save the Children measured for Spain: €587 a month in 2018, €672 in 2022, €758 in 2024 (El coste
//    de la crianza), moved with the game's 2.5% a year outside those years; with a partner at home you pay half.
//  - leave in Spain: the birth parent 16 weeks (Estatuto de los Trabajadores art. 48.4); the other parent 2 days before
//    24 March 2007, 15 days from then (Ley Orgánica 3/2007), 4 weeks from 2017, 5 from 5 July 2018, 8 from 1 April
//    2019, 12 from 2020 and 16 from 2021 (Real Decreto-ley 6/2019). You choose whether to take it: you don't work.
import type { GameState } from "./types";
import { dateOf, year } from "./core";

export const LOOK_P = 2 * (1 - Math.pow((1 - 0.518) / (1 - 0.024), 1 / 192));
export const FECUND0 = 0.135;
const FR: [number, number][] = [
  [21, 1],
  [25, 0.91],
  [28, 0.88],
  [31, 0.87],
  [34, 0.82],
  [37, 0.6],
  [40, 0.4],
  [46, 0],
];
/** The chance of conceiving in a month at this age. */
export function fecundity(age: number) {
  let r = 1;
  for (const [a, v] of FR) if (age >= a) r = v;
  return FECUND0 * r;
}
export const COST: [number, number][] = [
  [2018, 587],
  [2022, 672],
  [2024, 758],
];
/** What a child costs a month in a year (Save the Children, Spain). */
export function childCost(y: number) {
  if (y <= COST[0][0]) return COST[0][1] / Math.pow(1.025, COST[0][0] - y);
  for (let i = 1; i < COST.length; i++)
    if (y <= COST[i][0]) {
      const [y0, v0] = COST[i - 1],
        [y1, v1] = COST[i];
      return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0);
    }
  const [yl, vl] = COST[COST.length - 1];
  return vl * Math.pow(1.025, y - yl);
}
/** Leave for a birth in Spain, in days, for the birth parent or the other parent. */
export function leaveDays(s: GameState, carrier: boolean) {
  if (carrier) return 16 * 7;
  const d = dateOf(s),
    k = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const w = k >= 20210101 ? 16 : k >= 20200101 ? 12 : k >= 20190401 ? 8 : k >= 20180705 ? 5 : k >= 20170101 ? 4 : 0;
  return w ? w * 7 : k >= 20070324 ? 15 : 2;
}

export interface Family {
  looking?: number;
  partner?: { name: string; since: number; home?: number };
  trying?: { since: number; carrier: "me" | "partner" };
  due?: { day: number; carrier: "me" | "partner" };
  kids: { name: string; born: number }[];
  leave?: { from: number; to: number };
  /** the leave the law gives for the last birth, in days, and whether it was answered */
  lastLeave?: number;
  leaveDone?: boolean;
}
const together = (s: GameState) => s.family?.partner?.home != null && s.home.id !== "parents";
/** Your share of the household's monthly costs that a partner covers (half the home). */
export const partnerShare = (s: GameState, housing: number) => (together(s) ? housing / 2 : 0);
/** What your children cost you a month. */
export const kidsCost = (s: GameState) => {
  const n = s.family?.kids.length ?? 0;
  return n ? (n * childCost(year(s))) / (together(s) ? 2 : 1) : 0;
};
export const onLeave = (s: GameState) => !!s.family?.leave && s.day >= s.family.leave.from && s.day <= s.family.leave.to;

export type FamilyAct = "look" | "stopLook" | "moveIn" | "tryMe" | "tryPartner" | "stopTry" | "takeLeave" | "skipLeave";
