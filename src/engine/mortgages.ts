// [#111] Every mortgage you hold, with its lender and the early-repayment fee where the home is: one list for the
// home cards and the Bank account screen.
import type { GameState } from "./types";
import { lenderOf } from "./banks";
import { cityById, HOME_CITY } from "./data/offices";
import { HOMES } from "./data/life";
import { prepayFee } from "./life";
import { label, lets } from "./property";
import type { Bank } from "./data/banks";

export interface MyMortgage {
  /** "home", or the property's id */
  id: string;
  /** what it's on: your home's type, or a let home's label (English; translate where shown) */
  home: string;
  let: boolean;
  loan: { bal: number; rate: number; pay: number; left: number; months: number; bank?: string };
  cc: string;
  bank: Bank;
  fee: number;
}
export function myMortgages(s: GameState): MyMortgage[] {
  const out: MyMortgage[] = [];
  const L = s.home.loan;
  if (L) {
    const cc = cityById(s.home.city ?? HOME_CITY).cc;
    out.push({
      id: "home",
      home: (HOMES.find((h) => h.id === s.home.id)?.l ?? "").split(",")[0],
      let: false,
      loan: L,
      cc,
      bank: lenderOf(s, L, cc),
      fee: prepayFee(s, L, cc),
    });
  }
  for (const p of lets(s))
    if (p.loan) {
      const cc = cityById(p.city ?? HOME_CITY).cc;
      out.push({ id: p.id, home: label(p), let: true, loan: p.loan, cc, bank: lenderOf(s, p.loan, cc), fee: prepayFee(s, p.loan, cc) });
    }
  return out;
}
/** the action that repays part (amt) or all of a mortgage */
export const repayAction = (m: Pick<MyMortgage, "id">, amt?: number, mode?: "pay" | "term") =>
  m.id === "home" ? ({ t: "payMortgage", amt, mode } as const) : ({ t: "payPropLoan", id: m.id, amt, mode } as const);
