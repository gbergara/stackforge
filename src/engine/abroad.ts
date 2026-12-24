// [#106] Banking across borders. Your money stays in one account, at your bank; what changes when you live or own a home
// in another country:
// - card payments and transfers in another currency pay a conversion markup over the reference rate (1–3% at banks:
//   European Commission impact assessment for Regulation (EU) 2019/518; 2% used). Neobanks change money at the
//   interbank rate (their model: N26, Revolut). Within the euro area from the 2002 cash changeover there is none
//   (Regulation (EC) 2560/2001: cross-border euro payments cost the same as domestic ones).
// - a mortgage from a bank abroad comes with a current account there for the repayments, with its monthly fee.
import { feedMsg } from "../i18n/messages";
import type { GameState } from "./types";
import { CURRENCIES } from "./data/currency";
import { bankFee, myBank } from "./banks";
import { homeCc } from "./data/offices";
import { myMortgages } from "./mortgages";
import { baseLiving, carCost, homeRent } from "./life";
import { feed, fmt$, year } from "./core";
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
/** monthly, with the bank fees: charge them, and tell you once when you move somewhere your bank charges to pay in */
export function abroadMonth(s: GameState, personal: (s: GameState, v: number, note: string) => void) {
  const c = abroadCosts(s);
  if (c.living + c.repay > 0) personal(s, -(c.living + c.repay), "Currency conversion fees");
  for (const a of c.accounts) if (a.fee > 0) personal(s, -a.fee, `${a.bank.n}: account fee`);
  const here = homeCc(s),
    b = myBank(s);
  if (s.fxNotice !== here) {
    s.fxNotice = here;
    if (c.living > 0)
      feed(
        s,
        "",
        feedMsg("Paying in another currency costs you {{v}} a month", { v: fmt$(c.living) }),
        feedMsg(
          "Your card is from {{bank}}, so payments where you live now are converted with a {{p}}% markup. A local account (Bank account → Change bank) avoids it.",
          { bank: b.n, p: FX_MARKUP * 100 },
        ),
        undefined,
        b.n,
      );
  }
}
