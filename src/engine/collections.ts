import { tr } from "../i18n/core";
/** [M65] Collecting unpaid invoices in Spain, and payment clauses for new jobs.
 *  Escalation ladder (dunning): reminder → formal demand by burofax → court claim or collections agency.
 *  - Late-payment interest between businesses: Ley 3/2004 (from 2005): ECB rate + 7pp (+8pp from 2013), plus €40
 *    per invoice from 2013 (Ley 11/2013, Directive 2011/7/EU). Before 2005: the legal interest rate (≈4.25%).
 *  - Court: before 2001 an ordinary claim needs a lawyer; from 8 Jan 2001 the "proceso monitorio" (LEC 1/2000):
 *    no lawyer or court agent needed under €2,000; the debtor has 20 days to pay, object or ignore it.
 *  - Collections agency: works on success, keeping ≈20%.
 *  Rates are rough industry figures; outcomes are drawn once when the step starts and settle on a date. */
import type { GameState, Receivable } from "./types";
import { fmt$, year } from "./core";
import { legalCov } from "./employment";

export type Stage = "letter" | "court" | "agency";
export interface CollectionActor {
  by?: string;
  byName?: string;
  byRole?: string;
  auto?: boolean;
}
const LETTER_COST = 25;
const days = (s: GameState, inv: Receivable) => Math.max(0, s.day - inv.due);
export const courtName = (s: GameState) => (year(s) < 2001 ? "Take them to court" : "Court claim (proceso monitorio)");
export function courtCost(s: GameState, inv: Receivable) {
  const discount = 1 - 0.4 * legalCov(s);
  if (year(s) < 2001) return Math.round((300 + inv.amt * 0.15) * discount); // lawyer and court agent
  return inv.amt < 2000 ? 0 : Math.round(150 * discount); // monitorio: no lawyer below €2,000; a court agent above
}
export function canChase(s: GameState, inv: Receivable, st: Stage): string {
  if (s.day <= inv.due) return tr("It isn't due yet.");
  if (inv.stage === "court" || inv.stage === "agency")
    return inv.stage === "court" ? tr("The court claim is under way.") : tr("The agency is on it.");
  if (st === "letter") {
    if (inv.stage === "letter") return tr("You already sent a formal demand.");
    if (days(s, inv) < 7) return tr("Give them a week past the due date first.");
  }
  if (st !== "letter" && days(s, inv) < 30) return tr("Usually after 30 days overdue, and after a formal demand.");
  const cost = st === "letter" ? LETTER_COST : st === "court" ? courtCost(s, inv) : 0;
  const funds = s.company ? s.cash : Math.max(0, s.cash) + Math.max(0, s.savings); // before registering, act() lends your account to work actions
  if (cost > funds) return tr("It costs {{v0}}.", { v0: fmt$(cost) });
  return "";
}

/** Payment clauses for a new job: late fees written in, or you keep the code until you're paid. A client who owes you
 * money accepts more readily, and can be asked to settle the old invoice first. */
export function owedBy(s: GameState, client: string) {
  return s.receivables.filter((i) => i.client === client && s.day > i.due && i.stage !== "court" && i.stage !== "agency");
}
