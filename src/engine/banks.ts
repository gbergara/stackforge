import { BIG_CLIENTS } from "./data/gigs";
import { acctMonth } from "./accounts";
import { feedMsg } from "../i18n/messages";
// [M146] Your banks (fixes #15): one for your personal account and one for the business account, each with its own
// fees, overdraft rate and online banking; mergers and renames move your accounts by themselves (BBV + Argentaria →
// BBVA, la Caixa → CaixaBank, Bankia → CaixaBank, Popular → Santander). With a Finance team, Finance runs the
// business banking: it moves the account to the cheapest suitable bank. Fees × the price index; see docs.ts ("banks").
import type { GameState } from "./types";
import { dateOf, feed, fmt$, year } from "./core";
import { tr } from "../i18n/core";
import { spend, hqCountry } from "./ledger";
import { cpi, personal } from "./life";
import { abroadMonth } from "./abroad";
import { BANKS, bankById, type Bank } from "./data/banks";
import { backOfficeLead } from "./leadership";
import { roleOf } from "./data/people";
import { localFirms } from "./localNames";
import { cityById, homeCityOf } from "./data/offices";
const homeCc = (s: GameState) => cityById(homeCityOf(s))?.cc ?? "ES";

const live = (b: Bank, y: number) => y >= b.from && (b.to == null || y < b.to);
/** banks you can open an account with in a country this year */
export const banksNow = (s: GameState, cc: string) => {
  const y = year(s),
    own = BANKS.filter((b) => b.cc === cc && live(b, y));
  return [
    ...own,
    ...BANKS.filter((b) => b.cc === "*" && live(b, y) && !(own.length && (b.id === "local" || b.id === "localsav"))).map((b) =>
      localBank(b, cc),
    ),
  ];
};
/** [#91] where there's no list of real banks, the high-street bank gets a local name ("Banque de Lyon", "Banca di Torino") */
export function localBank(b: Bank, cc: string): Bank {
  if (b.id !== "local") return b;
  // [#382] Spain's companies have their own list: the names made up for other countries are in English there
  const n = (cc === "ES" ? BIG_CLIENTS : localFirms(cc).big).find(([t]) => t === "bank")?.[1];
  return n ? { ...b, n } : b;
}
/** follow mergers and renames to the bank that holds the account in year y */
export const resolveBank = (id: string, y: number): string => {
  let b = bankById(id);
  for (let k = 0; b && k < 6 && b.to != null && y >= b.to && b.next; k++) b = bankById(b.next);
  return b?.id ?? id;
};
/** your first bank: la Caixa in Spain; elsewhere the country's first listed bank of that year, or the high-street bank */
const dflt = (s: GameState, cc: string) =>
  cc === "ES" ? resolveBank("lacaixa", year(s)) : (BANKS.find((b) => b.cc === cc && live(b, year(s)) && b.kind !== "neo")?.id ?? "local");
/** [#111] who lent a mortgage: the bank recorded on it; a loan from before banks were recorded stays with your own bank */
export const lenderOf = (s: GameState, loan: { bank?: string }, cc: string) =>
  loan.bank ? localBank(bankById(resolveBank(loan.bank, year(s)))!, cc) : myBank(s);
/** the bank a new mortgage comes from: yours for a home in your country, the country's main bank for a home abroad
 * (banks lend on homes in their own market) */
export const lenderFor = (s: GameState, cc: string) => (cc === homeCc(s) ? myBank(s).id : (dflt(s, cc) ?? "local"));
export const myBank = (s: GameState) => localBank(bankById(resolveBank(s.pbank ?? dflt(s, homeCc(s)), year(s)))!, homeCc(s));
export const bizBank = (s: GameState) =>
  localBank(bankById(resolveBank(s.bbank ?? s.pbank ?? dflt(s, hqCountry(s)), year(s)))!, hqCountry(s));
/** personal overdraft rate a year, set by your bank */
export const odRate = (s: GameState) => myBank(s)?.od ?? 0.2;
export const bankFee = (s: GameState, b: Bank, biz: boolean) => Math.round((biz ? b.biz : b.fee) * cpi(s) * 100) / 100;
/** The country your money is in: the company's, or yours before you have one. */
export const moneyCc = (s: GameState) => (s.company ? hqCountry(s) : homeCc(s));
/** [#366] Days with an account before the bank knows you. */
export const KNOW_DAYS = 180;
/** [#366] Does this bank know you? It has held your personal or business account for half a year. */
export const knownBy = (s: GameState, bank: string) =>
  (myBank(s).id === bank && s.day - (s.pbankDay ?? 0) >= KNOW_DAYS) ||
  (!!s.company && s.bank && bizBank(s).id === bank && s.day - (s.bbankDay ?? 0) >= KNOW_DAYS);
/** does the company have someone to run its banking? */
export const financeRuns = (s: GameState) =>
  !!backOfficeLead(s, "finance") || s.people.some((p) => !p.founder && roleOf(p.role).d === "finance");

export function pickBank(s: GameState, who: "me" | "biz", id: string): string {
  const b = bankById(id);
  if (!b) return tr("Unknown bank.");
  const cc = who === "me" ? homeCc(s) : hqCountry(s);
  if (!banksNow(s, cc).some((x) => x.id === id)) return tr("{{n}} doesn't open accounts there this year.", { n: b.n });
  if (who === "me") {
    // [#117] mortgages stay with the bank that lent them: an older loan without a recorded lender keeps your old bank
    const old = myBank(s).id;
    for (const L of [s.home.loan, ...(s.props ?? []).map((p) => (p as { loan?: { bank?: string } | null }).loan)])
      if (L && !L.bank) L.bank = old;
    if (b.id !== old) s.pbankDay = s.day;
    s.pbank = b.id;
    return tr("Your personal account moves to {{n}}.", { n: b.n });
  }
  if (!s.company) return tr("Register a business first.");
  if (b.id !== bizBank(s).id) s.bbankDay = s.day;
  s.bbank = b.id;
  s.bfin = false;
  return tr("The business account moves to {{n}}.", { n: b.n });
}
/** Monthly, on the 1st: mergers, fees, and Finance's choice of business bank. */
export function bankTick(s: GameState) {
  if (dateOf(s).getDate() !== 1) return;
  const y = year(s);
  for (const k of ["pbank", "bbank"] as const) {
    const id = s[k];
    if (!id) continue;
    const nx = resolveBank(id, y);
    if (nx !== id) {
      const a = bankById(id)!,
        b = bankById(nx)!;
      s[k] = nx;
      feed(
        s,
        "",
        feedMsg("Your {{w}} account is now with {{n}}", { w: k === "pbank" ? feedMsg("personal") : feedMsg("business"), n: b.n }),
        feedMsg("{{a}} is now part of {{n}}. Same money, new name on the card.", { a: a.n, n: b.n }),
        undefined,
        b.n,
      );
    }
  }
  const p = myBank(s),
    pf = bankFee(s, p, false);
  if (pf > 0) personal(s, -pf, `${p.n}: account fee`);
  abroadMonth(s, personal); // [#106]
  acctMonth(s); // [#118]
  if (!s.company || !s.bank) return;
  // Finance runs the banking: the cheapest business account (fee, then overdraft rate) unless you chose one yourself
  if (financeRuns(s) && s.bfin !== false) {
    const best = banksNow(s, hqCountry(s))
        .slice()
        .sort((a, b) => a.biz - b.biz || a.od - b.od)[0],
      cur = bizBank(s);
    if (best && cur && best.id !== cur.id && bankFee(s, cur, true) - bankFee(s, best, true) >= 3) {
      s.bbank = best.id;
      s.bbankDay = s.day;
      feed(
        s,
        "",
        feedMsg("Finance moved the business account to {{n}}", { n: best.n }),
        feedMsg("{{cur}} charged {{a}} a month; {{n}} charges {{b}}.", {
          cur: cur.n,
          a: fmt$(bankFee(s, cur, true)),
          n: best.n,
          b: fmt$(bankFee(s, best, true)),
        }),
        undefined,
        backOfficeLead(s, "finance")?.name,
      );
    }
  }
  const b = bizBank(s),
    bf = bankFee(s, b, true);
  if (bf > 0) spend(s, "Finance|Bank fees", bf, `${b.n}: account fee`);
}
