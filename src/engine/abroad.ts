import type { GameState } from "./types";
import { CURRENCIES } from "./data/currency";
import { bankFee, myBank } from "./banks";
import { homeCc } from "./data/offices";
import { myMortgages } from "./mortgages";
import { baseLiving, carCost, homeRent } from "./life";
import { year } from "./core";
import type { Bank } from "./data/banks";
import { acctBank, acctOf, routed } from "./accounts";

export const FX_MARKUP = 0.02;
/** the currency people pay in, that year: the euro from its cash changeover */
export const curOf = (cc: string, y: number) => {
  const c = CURRENCIES[cc];
  if (!c) return cc;
  return c.euroFrom != null && y >= c.euroFrom ? "EUR" : c.code;
};
/** does paying in cc from an account at bank b cost a conversion? */
export const converts = (b: Bank, cc: string, y: number) => b.kind !== "neo" && curOf(b.cc, y) !== curOf(cc, y);
/** accounts you hold at other banks than your own: one per foreign lender, for the repayments (unless you opened one
 * there yourself, #118) */
export function otherAccounts(s: GameState): Bank[] {
  const mine = myBank(s).id,
    opened = new Set((s.paccts ?? []).map((a) => acctBank(s, a).id)),
    seen = new Map<string, Bank>();
  for (const m of myMortgages(s)) if (m.bank.id !== mine && !opened.has(m.bank.id) && !seen.has(m.bank.id)) seen.set(m.bank.id, m.bank);
  return [...seen.values()];
}
/** this month's cross-border costs: conversion on living costs and on repayments to a lender in another currency,
 * and the fees of the accounts abroad */
export function abroadCosts(s: GameState) {
  const y = year(s),
    here = homeCc(s),
    // [#118] the account that pays: its bank and its country's currency
    payer = (use: string) => acctOf(s, routed(s, use)?.id ?? "main")!,
    conv = (a: { bank: Bank; cc: string }, cc: string) => a.bank.kind !== "neo" && curOf(a.cc, y) !== curOf(cc, y);
  const living = conv(payer("living"), here) ? Math.round((baseLiving(s) + carCost(s) + (s.home.own ? 0 : homeRent(s))) * FX_MARKUP) : 0;
  // a repayment is in the lender's currency
  const repay = Math.round(
    myMortgages(s).reduce(
      (a, m) => a + (conv(payer(m.id === "home" ? "living" : m.id), m.bank.cc === "*" ? m.cc : m.bank.cc) ? m.loan.pay * FX_MARKUP : 0),
      0,
    ),
  );
  const accounts = otherAccounts(s).map((x) => ({ bank: x, fee: bankFee(s, x, false) }));
  return { living, repay, accounts, total: living + repay + accounts.reduce((a, x) => a + x.fee, 0) };
}
