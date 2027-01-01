// [M146] Your banks (fixes #15) on Dzygar (dzygar/game/src/account_page.rs, banks.rs): one for your personal account and one
// for the business account, up to three more accounts of yours, and what living between countries costs. What each bank is
// known for comes from data/banks.ts.
import { ask } from "./ask";
import { BANKS, type Bank } from "./data/banks";
import type { GameState } from "./types";

/** A bank, with what it charges a month today: you, and a company. */
export interface BankNow {
  id: string;
  n: string;
  cc: string;
  kind: Bank["kind"];
  fee: number;
  biz: number;
  /** overdraft rate a year */
  od: number;
  /** [#366] it has held an account of yours for half a year */
  known: boolean;
}
export interface Banking {
  /** your bank and the country of your account there, and the company's */
  mine: BankNow;
  cc: string;
  company: BankNow;
  /** how far below zero you can go */
  limit: number;
  personal: BankNow[];
  business: BankNow[];
  /** banks you could open an extra account with, by country */
  openable: { cc: string; banks: BankNow[] }[];
  /** someone at the company can look after its bank */
  finance: boolean;
  /** the banks of your other accounts, by account */
  others: Record<string, BankNow>;
  /** a month of paying in another currency: to live, and mortgages; and the accounts at foreign lenders */
  living: number;
  repay: number;
  lenders: BankNow[];
}
export const banking = (s: GameState) => ask<Banking>(s, { q: "banking" });
/** What it is known for, the year its online banking started, and the days it takes to open a business account. */
export const about = (id: string) => BANKS.find((b) => b.id === id)!;

export const MAX_ACCTS = 3;
/** what moving money from one account to another costs: conversion, and the cross-border charge */
export const transferCost = (s: GameState, from: string, to: string, amount: number) =>
  ask<[number, number] | null>(s, { q: "transferCost", from, to, amount });
