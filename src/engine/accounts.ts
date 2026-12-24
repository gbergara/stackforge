// [#118] More than one personal account. Your main account (s.pbank, s.savings) stays where it is; you can open up to
// three more, at a bank in the country you live in, a country where you own a home, or your own country (banks open
// accounts for residents, owners with a local address, and their own citizens). Each has its own balance, fee and
// statement. You choose which account receives your pay, which pays living costs and the home you live in, and which
// pays each let home's bills; a direct debit the chosen account can't cover is taken from the main account.
// Transfers between accounts:
// - in another currency the sending bank converts with a markup (FX_MARKUP, as for card payments); neobanks convert at
//   the interbank rate;
// - to another country a bank charged about €24 per transfer before the euro rules (European Commission, survey of
//   cross-border credit transfers, 2001: average charge on a €100 transfer ≈ €24); from 1 July 2003 a euro transfer
//   inside the EU costs the same as a domestic one (Regulation (EC) 2560/2001, art. 3(2)), which banks offer free;
//   neobanks don't charge for transfers.
import { tr } from "../i18n/core";
import type { GameState } from "./types";
import { bankById, type Bank } from "./data/banks";
import { bankFee, banksNow, localBank, myBank, resolveBank } from "./banks";
import { cityById, homeCc } from "./data/offices";
import { citizenship } from "./residence";
import { CNAME } from "./data/people";
import { FX_MARKUP, curOf } from "./abroad";
import { dateOf, fmt$, year } from "./core";
import { pushPtx, type Ptx } from "./statement";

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

export function openAcct(s: GameState, bankId: string, cc?: string): string {
  const list = (s.paccts ??= []);
  if (list.length >= MAX_ACCTS) return tr("You already have {{n}} other accounts. Close one first.", { n: MAX_ACCTS });
  const where = openable(s).find((x) => (!cc || x.cc === cc) && x.banks.some((b) => b.id === bankId));
  if (!where) return tr("That bank doesn't open accounts for you this year.");
  const b = where.banks.find((x) => x.id === bankId)!;
  if (bankId === myBank(s).id && where.cc === homeCc(s)) return tr("That's your main account.");
  if (list.some((a) => a.bank === bankId && a.cc === where.cc)) return tr("You already have an account at {{n}}.", { n: b.n });
  list.push({ id: `pa${s.day}_${list.length}_${bankId}`, bank: bankId, cc: where.cc, bal: 0, tx: [] });
  return tr("You opened an account at {{n}} ({{country}}): {{fee}} a month.", {
    n: b.n,
    country: tr(CNAME[where.cc] ?? where.cc),
    fee: fmt$(bankFee(s, b, false)),
  });
}

/** move money between two of your accounts ("main" or an extra account's id); the sender pays the costs */
export function transfer(s: GameState, from: string, to: string, amt: number): string {
  const a = acctOf(s, from),
    b = acctOf(s, to);
  amt = Math.round(amt * 100) / 100;
  if (!a || !b || from === to) return tr("Pick two different accounts.");
  if (!(amt > 0)) return tr("Enter an amount.");
  const c = transferCost(s, a, b, amt);
  if (a.bal < amt + c.total) return tr("That account has {{v}}.", { v: fmt$(a.bal) });
  // statement lines keep the bank's name; the words are added where they're shown (lineText)
  const out = (id: string, v: number, note: string, k?: Ptx["k"]) => {
    if (id === "main") {
      s.savings += v;
      pushPtx(s, { day: s.day, amt: v, note, ...(k ? { k } : {}) });
    } else acctTx(s, (s.paccts ?? []).find((x) => x.id === id)!, v, note, k);
  };
  out(from, -amt, b.bank.n, "xto");
  if (c.fx) out(from, -c.fx, "Currency conversion fees");
  if (c.wire) out(from, -c.wire, a.bank.n, "xfee");
  out(to, amt, a.bank.n, "xfrom");
  return tr("Sent {{v}} to {{n}}{{cost}}.", {
    v: fmt$(amt),
    n: b.bank.n,
    cost: c.total ? tr(" (costs {{v}})", { v: fmt$(c.total) }) : "",
  });
}

/** close an extra account: its balance goes to the main account, and what it paid goes back to the main account */
export function closeAcct(s: GameState, id: string): string {
  const a = (s.paccts ?? []).find((x) => x.id === id);
  if (!a) return "";
  if (a.bal > 0) {
    const c = transferCost(s, acctOf(s, id)!, acctOf(s, "main")!, a.bal),
      v = Math.max(0, a.bal - c.total);
    s.savings += v;
    pushPtx(s, { day: s.day, amt: v, note: acctBank(s, a).n, k: "xfrom" });
  }
  s.paccts = s.paccts!.filter((x) => x !== a);
  const r = s.route;
  if (r) {
    if (r.pay === id) delete r.pay;
    if (r.living === id) delete r.living;
    for (const [k, v] of Object.entries(r.props ?? {})) if (v === id) delete r.props![k];
  }
  return tr("You closed your account at {{n}}.", { n: acctBank(s, a).n });
}

/** what an account is used for: "pay" (your pay comes in), "living" (living costs and the home you live in), or a let
 * home's id (its rent comes in and its bills go out) */
export function setRoute(s: GameState, what: string, id: string): string {
  if (id !== "main" && !(s.paccts ?? []).some((a) => a.id === id)) return "";
  const r = (s.route ??= {});
  if (what === "pay" || what === "living") {
    if (id === "main") delete r[what];
    else r[what] = id;
  } else {
    r.props ??= {};
    if (id === "main") delete r.props[what];
    else r.props[what] = id;
  }
  return "";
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
/** monthly, on the 1st: each extra account's daily flows booked as lines, and its fee */
export function acctMonth(s: GameState) {
  for (const a of s.paccts ?? []) {
    for (const [k, v] of Object.entries(a.acc ?? {})) {
      const amt = Math.round(v * 100) / 100;
      if (Math.abs(amt) >= 0.5) book(a, { day: s.day - 1, amt, note: k, dd: 1 });
    }
    a.acc = {};
    const b = acctBank(s, a),
      fee = bankFee(s, b, false);
    if (fee > 0) {
      if (a.bal >= fee) acctTx(s, a, -fee, `${b.n}: account fee`);
      else {
        s.savings -= fee;
        pushPtx(s, { day: s.day, amt: -fee, note: `${b.n}: account fee` });
      }
    }
  }
}
/** what you hold in your extra accounts */
export const extraBalance = (s: GameState) => (s.paccts ?? []).reduce((t, a) => t + a.bal, 0);
