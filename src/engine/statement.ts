// [#98] Your personal account as a bank statement. One-off movements are booked as they happen (s.ptx). Small daily
// flows (living costs, bills, rent, the car, a product's income and hosting before you have a company) build up in
// monthly buckets and are booked once a month, on its last day, the way a bank books card spending and direct debits.
// Every change to your balance is accounted for: what a day or an action changes that no line explains is booked as
// "Other movements", so the running balance always adds up (double-entry reconciliation).
import type { GameState } from "./types";
import { tr } from "../i18n/core";

export type Ptx = GameState["ptx"][number];
/** the statement keeps the last few years of movements */
export const PTX_CAP = 600;
export function pushPtx(s: GameState, e: Ptx) {
  s.ptx.push(e);
  if (s.ptx.length > PTX_CAP) s.ptx.splice(0, s.ptx.length - PTX_CAP);
}
/** add to this month's bucket ("living", "host|donostin.eus", …) */
export function stmtAdd(s: GameState, key: string, amt: number) {
  if (!amt) return;
  const b = (s.stmtAcc ??= {});
  b[key] = (b[key] ?? 0) + amt;
}
const snaps: { bal: number; seen: Set<Ptx>; acc: number }[] = [];
const accSum = (s: GameState) => Object.values(s.stmtAcc ?? {}).reduce((a, v) => a + v, 0);
/** book last month's buckets: on the 1st, dated the last day of the month before */
export function bookMonth(s: GameState) {
  const b = s.stmtAcc;
  if (!b) return;
  for (const [k, v] of Object.entries(b)) {
    const amt = Math.round(v * 100) / 100;
    if (Math.abs(amt) >= 0.5) pushPtx(s, { day: s.day - 1, amt, note: k, dd: 1 });
  }
  s.stmtAcc = {};
  s.stmtCarry = (s.stmtCarry ?? 0) + Object.values(b).reduce((a, v) => a + v - Math.round(v * 100) / 100, 0);
}
/** start watching the balance (a day or an action) */
export function stmtBegin(s: GameState) {
  s.stmtFrom ??= s.day;
  snaps.push({ bal: s.savings, seen: new Set(s.ptx), acc: accSum(s) });
}
/** whatever changed the balance and isn't explained by a new line or a bucket: "Other movements" */
export function stmtEnd(s: GameState, label = "other") {
  const snap = snaps.pop();
  if (!snap) return;
  const fresh = s.ptx.filter((e) => !snap.seen.has(e) && !e.dd).reduce((a, e) => a + e.amt, 0);
  const gap = s.savings - snap.bal - fresh - (accSum(s) - snap.acc);
  if (Math.abs(gap) < 0.005) return;
  if (label === "other") stmtAdd(s, "other", gap);
  else if (Math.abs(gap) >= 0.5) pushPtx(s, { day: s.day, amt: Math.round(gap * 100) / 100, note: label });
  else stmtAdd(s, "other", gap);
}
/** this month's buckets, not booked yet (what a bank shows as pending) */
export const pending = (s: GameState) => Object.entries(s.stmtAcc ?? {}).filter(([, v]) => Math.abs(v) >= 0.5);
/** names of the movements actions book, for the language files */
export const stmtLabels = () => [
  tr("Moving home"),
  tr("Currency conversion fees"),
  tr("Car purchase"),
  tr("Car sale"),
  tr("Mortgage payment"),
  tr("Property purchase"),
  tr("Property sale"),
  tr("Property loan payment"),
  tr("Transfer to your company"),
  tr("Transfer from your company"),
  tr("Other movements"),
  tr("Foreign buyer tax"),
];
