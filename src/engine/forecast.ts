// The money ahead: this month's close, the next twelve months, unit economics and what your accountants advise. Dzygar
// works it out (dzygar/game/src/forecast.rs, runway.rs, league.rs).
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { GameState } from "./types";

export interface MonthEnd {
  label: string;
  rev: number;
  exp: number;
  net: number;
  /** days left */
  left: number;
  /** invoices likely to be paid before it closes */
  invoices: number;
}
interface Money {
  /** 0 none · 1 accountant · 2 CFO */
  tier: 0 | 1 | 2;
  month: MonthEnd;
  cash: number;
  /** client work, sponsors, licences and subsidiaries: monthly average of the last three closed months */
  earned: number;
  /** what the bank balance changes by in a month */
  net: number;
  /** months until the money runs out; null when it doesn't shrink */
  months: number | null;
  /** the last 12 closed months, and without one-off asset sales */
  sales: { ttm: number; growth: number; operating: number };
}
export const money = (s: GameState) => ask<Money>(s, { q: "money" });
export const financeTier = (s: GameState) => money(s).tier;
/** Months until the money runs out at today's pace (Infinity when it doesn't). */
export const runway = (s: GameState) => money(s).months ?? Number.POSITIVE_INFINITY;
/** Below this, money deserves a goal of its own. */
export const EASY_MONTHS = 12;

interface MonthAhead {
  label: string;
  /** recurring income, known invoices and contracts, minus all costs */
  committed: number;
  /** with the usual client work, and between which two amounts 8 times in 10 */
  expected: number;
  lo: number;
  hi: number;
  rev: number;
  cost: number;
  tax: number;
}
export interface Forecast {
  month: MonthEnd;
  ahead: { rows: MonthAhead[]; outDate: string | null; trend: number };
  advice: { level: "good" | "warn" | "bad"; text: FeedMessage }[];
  /** [M40] what a customer is worth and costs to win, per product; only with a CFO. A null payback is never */
  units: {
    id: string;
    arpu: number;
    churn: number;
    margin: number;
    ltv: number;
    cac: number;
    ratio: number;
    payback: number | null;
    gtmCost: number;
  }[];
  /** the day each open invoice is likely to be paid */
  expected: number[];
}
export const forecast = (s: GameState, months = 12) => ask<Forecast>(s, { q: "forecast", months });
