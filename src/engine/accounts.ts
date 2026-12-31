import type { GameState } from "./types";
import { bankById, type Bank } from "./data/banks";
import { banksNow, localBank, myBank, resolveBank } from "./banks";
import { cityById, homeCc } from "./data/offices";
import { citizenship } from "./residence";
import { FX_MARKUP, curOf } from "./abroad";
import { dateOf, year } from "./core";
import type { Ptx } from "./statement";

export type PAcct = NonNullable<GameState["paccts"]>[number];
export const MAX_ACCTS = 3;
/** the cross-border transfer charge before Regulation 2560/2001 (and for non-euro transfers after it) */
export const WIRE_FEE = 24;

export const acctBank = (s: GameState, a: PAcct): Bank => localBank(bankById(resolveBank(a.bank, year(s)))!, a.cc);
/** "main" or an extra account's id: its bank and country */
export function acctOf(s: GameState, id: string): { bank: Bank; cc: string; bal: number } | null {
  if (id === "main") {
    const b = myBank(s);
    return { bank: b, cc: b.cc === "*" ? homeCc(s) : b.cc, bal: s.savings };
  }
  const a = (s.paccts ?? []).find((x) => x.id === id);
  return a ? { bank: acctBank(s, a), cc: a.cc, bal: a.bal } : null;
}
/** countries where you can open an account: where you live, where you own a home, and your own */
export function acctCountries(s: GameState): string[] {
  const own = (s.props ?? []).map((p) => (p as { city?: string }).city).filter((c): c is string => !!c);
  return [...new Set([homeCc(s), ...own.map((c) => cityById(c).cc), citizenship(s)])];
}
/** banks you could open an extra account with, by country */
export const openable = (s: GameState) => acctCountries(s).map((cc) => ({ cc, banks: banksNow(s, cc) }));

/** what moving amt from one account to another costs: conversion, and the cross-border charge */
export function transferCost(s: GameState, from: { bank: Bank; cc: string }, to: { bank: Bank; cc: string }, amt: number) {
  const y = year(s),
    neo = from.bank.kind === "neo",
    fx = curOf(from.cc, y) !== curOf(to.cc, y) && !neo ? Math.round(amt * FX_MARKUP * 100) / 100 : 0,
    euro = curOf(from.cc, y) === "EUR" && curOf(to.cc, y) === "EUR" && (year(s) > 2003 || (year(s) === 2003 && dateOf(s).getMonth() >= 6)),
    wire = from.cc === to.cc || neo || euro ? 0 : WIRE_FEE;
  return { fx, wire, total: fx + wire };
}

const book = (a: PAcct, e: Ptx) => {
  a.tx.push(e);
  if (a.tx.length > 200) a.tx.splice(0, a.tx.length - 200);
};
/** money into or out of an extra account, with its statement line */
export function acctTx(s: GameState, a: PAcct, amt: number, note: string, k?: Ptx["k"]) {
  a.bal += amt;
  book(a, { day: s.day, amt, note, ...(k ? { k } : {}) });
}
/** the extra account chosen for a use, if any */
export const routed = (s: GameState, what: string): PAcct | undefined => {
  const id = what === "pay" || what === "living" ? s.route?.[what] : s.route?.props?.[what];
  return id ? (s.paccts ?? []).find((a) => a.id === id) : undefined;
};

/** a daily flow into an extra account's monthly bucket (booked as one line on the 1st, like the main account's) */
export function acctFlow(a: PAcct, key: string, amt: number) {
  if (!amt) return;
  a.bal += amt;
  a.acc = { ...(a.acc ?? {}), [key]: (a.acc?.[key] ?? 0) + amt };
}
/** what you hold in your extra accounts */
export const extraBalance = (s: GameState) => (s.paccts ?? []).reduce((t, a) => t + a.bal, 0);
