import { tr } from "../i18n/core";

export type SeatKind = "founder" | "investor" | "independent";
export interface Seat {
  n: string;
  k: SeatKind;
  /** the fund an investor director represents */
  firm?: string;
}
export interface Board {
  seats: Seat[];
  /** 0–100 */
  conf: number;
  /** the target set at the last meeting */
  target?: { from: number; mrr0: number; mrr: number };
  hist: { d: number; mrr: number; target: number; conf: number }[];
  /** the day of the first priced round */
  since: number;
  warned?: number;
  /** the year whose budget the board has approved */
  budgetOk?: number;
}
export const kindLabels = (): Record<SeatKind, string> => ({
  founder: tr("Founder"),
  investor: tr("Investor"),
  independent: tr("Independent"),
});
/** Investors and independents hold most seats. */
export const outsideControl = (b: Board) => b.seats.filter((x) => x.k !== "founder").length > b.seats.length / 2;
