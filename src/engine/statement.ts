// [#98] Your personal account as a bank statement. One-off movements are booked as they happen (s.ptx). Small daily
// flows (living costs, bills, rent, the car, a product's income and hosting before you have a company) build up in
// monthly buckets and are booked once a month, on its last day, the way a bank books card spending and direct debits:
// until then they are pending, and the balance leaves them out (#405).
// Every change to your balance is accounted for: what a day or an action changes that no line explains is booked as
// "Other movements", so the running balance always adds up (double-entry reconciliation).
import type { GameState } from "./types";
import { tr } from "../i18n/core";

export type Ptx = GameState["ptx"][number];
/** this month's buckets, not booked yet (what a bank shows as pending) */
export const pending = (s: GameState) => Object.entries(s.stmtAcc ?? {}).filter(([, v]) => Math.abs(v) >= 0.5);
/** names of the movements actions book, for the language files */
export const stmtLabels = () => [
  tr("Moving home"),
  tr("Currency conversion fees"),
  tr("Car purchase"),
  tr("Car sale"),
  tr("Mortgage payment"),
  tr("Property purchase"),
  tr("Property sale"),
  tr("Property loan payment"),
  tr("Transfer to your company"),
  tr("Transfer from your company"),
  tr("Other movements"),
  tr("Foreign buyer tax"),
  tr("Debt collector's fees"),
  tr("Debt repayment plan"),
  tr("Debt due again after the court's plan"),
  tr("Debt frozen by the court"),
  tr("Your closed business's debts"),
  tr("Total until the company closed"),
];
