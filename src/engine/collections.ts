import { type FeedMessage, say } from "../i18n/messages";
import { ask } from "./ask";
/** [M65] Collecting unpaid invoices in Spain, and payment clauses for new jobs.
 *  Escalation ladder (dunning): reminder → formal demand by burofax → court claim or collections agency.
 *  - Late-payment interest between businesses: Ley 3/2004 (from 2005): ECB rate + 7pp (+8pp from 2013), plus €40
 *    per invoice from 2013 (Ley 11/2013, Directive 2011/7/EU). Before 2005: the legal interest rate (≈4.25%).
 *  - Court: before 2001 an ordinary claim needs a lawyer; from 8 Jan 2001 the "proceso monitorio" (LEC 1/2000):
 *    no lawyer or court agent needed under €2,000; the debtor has 20 days to pay, object or ignore it.
 *  - Collections agency: works on success, keeping ≈20%.
 *  Rates are rough industry figures; outcomes are drawn once when the step starts and settle on a date. */
import type { GameState, Receivable } from "./types";
import { year } from "./core";

export type Stage = "letter" | "court" | "agency";
export const courtName = (s: GameState) => (year(s) < 2001 ? "Take them to court" : "Court claim (proceso monitorio)");
/** Chasing overdue invoices: who sends reminders and who takes the harder steps (a person and their title), and for each
 * invoice why a step can't be taken yet and what court would cost. */
export const collecting = (s: GameState) =>
  ask<{
    reminder: [id: string, role: string] | null;
    escalation: [id: string, role: string] | null;
    invoices: Record<string, Record<Stage, FeedMessage | null> & { cost: number }>;
  }>(s, { q: "collecting" });
export const canChase = (s: GameState, inv: Receivable, st: Stage): string => {
  const why = collecting(s).invoices[inv.id][st];
  return why ? say(why) : "";
};
/** Payment clauses for a new job: late fees written in, or you keep the code until you're paid. A client who owes you
 * money accepts more readily, and can be asked to settle the old invoice first. */
export function owedBy(s: GameState, client: string) {
  return s.receivables.filter((i) => i.client === client && s.day > i.due && i.stage !== "court" && i.stage !== "agency");
}
