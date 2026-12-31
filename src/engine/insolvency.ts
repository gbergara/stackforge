// [M120] Running out of money. Business cash below zero at a month's close means that month's wages went out late
// (or in part): morale falls hard, and keeps falling while it lasts (unpaid wages are the strongest single driver of
// quitting: Griffeth, Hom & Gaertner 2000). Two month-ends in a row below zero is insolvency: Spanish law gives the
// directors two months to file (Ley Concursal, RDL 1/2020 art. 5) — raise money, borrow, cut or sell to get out of it.
// If cash is still below zero at the deadline, a court-appointed administrator winds the company up: staff are let
// go (the wage guarantee fund, FOGASA, pays what's owed them), products, offices and debts go to the creditors. A
// limited company's debts die with it, except the loans you guaranteed yourself; a sole trader answers with their own
// savings (Código Civil art. 1911; a personal guarantee, the fianza of art. 1822, survives the company).
import type { GameState } from "./types";

export interface Insolv {
  late: number;
  deadline?: number;
  since?: number;
}
export const insolv = (s: GameState): Insolv | null => (s.insolv && (s.insolv.late || s.insolv.deadline) ? s.insolv : null);

/** Morale from late wages (non-founders): −15 the first month, −25 from the second. */
export const lateWagesMorale = (s: GameState) => {
  const n = s.insolv?.late ?? 0;
  return n <= 0 ? 0 : n === 1 ? -15 : -25;
};
