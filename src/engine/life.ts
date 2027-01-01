// [M56] Your private finances on Dzygar (dzygar/game/src/life_page.rs): what comes in and goes out a month, what you own and
// owe, your homes, the car and your family. Here: what the screens ask, and payday.
import { tr } from "../i18n/core";
import type { FeedText } from "../i18n/messages";
import { ask } from "./ask";
import type { BankNow } from "./banks";
import { dateLoc, dateOf, fmt$, year } from "./core";
import { CARS } from "./data/life";
import type { GameState } from "./types";

/** Buying a home: its mortgage, all the money you need on the day, and why the bank says no. */
export interface Deal {
  price: number;
  loan: number;
  rate: number;
  pay: number;
  /** the part you put down, and taxes and notary */
  upfront: number;
  /** the same with the movers and what a foreign buyer pays */
  need: number;
  why: FeedText | null;
}
/** A mortgage of yours: on your home, or on one you let. */
export interface MyMortgage {
  /** "home", or the property's id */
  id: string;
  home: FeedText;
  let: boolean;
  loan: { bal: number; rate: number; pay: number; left: number; months: number; bank?: string };
  cc: string;
  bank: BankNow;
  /** the part of an early repayment that goes in fees */
  fee: number;
}
export interface LifePage {
  /** your day job's pay after tax, and all that comes in a month */
  pay: number;
  income: number;
  daily: number;
  bills: number;
  /** the home, less what lodgers pay */
  housing: number;
  lodgers: number;
  car: number;
  out: number;
  /** less coming in than going out, and nothing saved */
  worried: boolean;
  /** what your home and your car do to your morale */
  morale: number;
  /** market rent of the home you live in, what selling it leaves you, and what the movers charge */
  rent: number;
  sale: number;
  movers: number;
  /** buying the home you rent, 20% down over 30 years */
  buy: Deal | null;
  /** what you own: the home, the homes you let, the car, other accounts, and all of it with your savings */
  home: number;
  lets: number;
  drives: number;
  others: number;
  worth: number;
  /** rooms and bathrooms where you live */
  rooms: [number, number];
  /** a month of each home you let */
  props: Record<
    string,
    {
      name: string;
      rent: number;
      costs: number;
      label: FeedText;
      pay: number;
      tax: number;
      net: number;
      /** what a new tenant would pay, what this one takes to leave now, and what selling it leaves you */
      market: number;
      buyout: number;
      sale: number;
    }
  >;
  mortgages: MyMortgage[];
  family: { meet: number; conceive: number; child: number; share: number; leave: boolean };
}
export const life = (s: GameState) => ask<LifePage>(s, { q: "life" });

/** the action that repays part (amt) or all of a mortgage */
export const repayAction = (m: Pick<MyMortgage, "id">, amt?: number, mode?: "pay" | "term") =>
  m.id === "home" ? ({ t: "payMortgage", amt, mode } as const) : ({ t: "payPropLoan", id: m.id, amt, mode } as const);

export interface Taxes {
  ss: number;
  tax: number;
  levy: number;
  net: number;
  rate: number;
  /** false: Spain's rules, scaled to local pay */
  own: boolean;
}
/** What a year's pay loses to taxes: where you live this year, or somewhere else. */
export const taxesOn = (s: GameState, gross: number, cc?: string, y?: number) => ask<Taxes>(s, { q: "taxes", gross, cc, year: y });
/** What a month's gross pay leaves you. */
export const netPay = (s: GameState, gross: number) => Math.round(taxesOn(s, gross * 12).net / 12);
export const pitNote = (s: GameState, cc?: string) =>
  taxesOn(s, 0, cc).own ? "" : tr("Approximate: Spain's tax structure, scaled to local pay.");
/** How Spanish job offers are stated: gross a year, with roughly what lands in your account each month. */
export const salaryStr = (s: GameState, monthly: number) =>
  `${fmt$(monthly * 12)} gross a year (≈ ${fmt$(netPay(s, monthly))} net a month)`;

/** Days until the 1st of next month (payday), and its date. */
export function nextPayday(s: GameState) {
  const d = dateOf(s),
    next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const days = Math.round((next.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  return { days, label: next.toLocaleDateString(dateLoc(), { day: "numeric", month: "short", year: "numeric" }) };
}
export const TERMS = [10, 15, 20, 25, 30];
export const carsNow = (s: GameState) => CARS.filter((c) => year(s) >= c.from && year(s) <= c.to);
