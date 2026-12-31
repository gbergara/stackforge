// Loans: your credit, who lends to you and at what price. Dzygar works it out (dzygar/game/src/banks.rs); a lender's
// terms come from data/finance.ts.
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import { BANK_LOANS, LENDERS, type Lender } from "./data/finance";
import type { GameState } from "./types";

interface Offer {
  id: string;
  n: string;
  bank: string | null;
  kind: keyof typeof BANK_LOANS | "";
  prod: string;
  /** it has had your account for half a year */
  known: boolean;
  needs: { label: FeedMessage; ok: boolean }[];
  /** the most it would lend, for its longest loan */
  cap: number;
  ok: boolean;
  /** what it really costs a year, fees included */
  eff: number;
}
interface Lending {
  /** [M20] Altman's Z'', what it means, and income a month before interest */
  credit: { z: number; zone: string; income: number };
  lenders: Offer[];
  /** who each loan is owed to now (banks merge), and whether you answer for it yourself */
  loans: { id: string; lender: string; yours: boolean }[];
}
export const lending = (s: GameState) => ask<Lending>(s, { q: "lending" });
export type LenderOffer = Lender & { offer: Offer };
/** [#366] Who lends to you this year, with their terms. */
export const lendersNow = (s: GameState): LenderOffer[] =>
  lending(s).lenders.map((offer) => {
    const { id, n, bank } = offer,
      terms = offer.kind ? BANK_LOANS[offer.kind].find((t) => t.prod === offer.prod)! : LENDERS.find((l) => l.id === id)!;
    return { from: 0, ...terms, prod: terms.prod ?? "other", id, n, bank: bank ?? undefined, offer };
  });
interface Quote {
  apr: number;
  eff: number;
  /** a month: while it's interest alone, and after */
  first: number;
  later: number;
  /** interest and fees in all */
  cost: number;
  /** the chance they say yes */
  p: number;
  /** the most they'd lend over this term */
  cap: number;
}
export const loanQuote = (s: GameState, id: string, amount: number, months: number) =>
  ask<Quote>(s, { q: "loanQuote", id, amount, months });

export const debt = (s: GameState) => s.loans.reduce((a, l) => a + l.bal, 0);
export const debtService = (s: GameState) => s.loans.reduce((a, l) => a + l.pmt, 0);
