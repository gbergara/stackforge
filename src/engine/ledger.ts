// Bookkeeping, on Dzygar (dzygar/game/src/accounts.rs, closing.rs, books_page.rs): every euro that moves is a transaction,
// and the books close on the 1st. Here is what the screens ask, and simple sums of what the game keeps.
import { tr } from "../i18n/core";
import { ask } from "./ask";
import { cityById, HOME_CITY } from "./data/offices";
import type { GameState } from "./types";

/** Why a month made or lost money, before tax: without its one-off costs, and the biggest of those. */
export interface MonthWhy {
  label: string;
  profit: number;
  oneOff: number;
  without: number;
  top: [string, number][];
}
export interface BooksPage {
  /** a month's costs today; people with the employer's part, and in it what others charge for employing them and what
   * your companies abroad cost */
  payroll: number;
  providers: number;
  entities: number;
  rent: number;
  sublets: number;
  hosting: number;
  /** by product: its hosting, and the pay of the teams on it */
  hosts: Record<string, number>;
  crews: Record<string, number>;
  perks: number;
  /** your own social security */
  own: number;
  burn: number;
  assets: { recv: number; owned: number; gear: number; total: number };
  /** corporate tax if the year ended today; `kept`: nothing is due until profits are paid out */
  tax: { yr: number; profit: number; rate: number; tax: number; country: string; kept: boolean; loss: number };
  /** closed months in profit up to the last one, three at most; and the last three, newest first */
  streak: number;
  months: MonthWhy[];
}
export const books = (s: GameState) => ask<BooksPage>(s, { q: "books" });
export const burn = (s: GameState) => books(s).burn;

/** One-off receipts in the open books, grouped by the same product names as Finance. */
export function oneOffSales(s: GameState, name: string) {
  const licences = s.books.rev["Licence sales|" + name] ?? 0,
    sponsors = s.books.rev["Sponsorships|" + name] ?? 0;
  return { licences, sponsors, total: licences + sponsors };
}
export const sumO = (o: Record<string, number>) => Object.values(o).reduce((a, v) => a + v, 0);
/** [M120] A month's profit before corporate tax, which is paid once a year on the whole year's (IAS 1). */
export const preTax = (m: GameState["monthly"][number]) => m.rev - m.cost + (m.books?.exp?.["Taxes|Corporate tax"] ?? 0);
/** [M71] The country the company is registered in: where its headquarters office is (home city before that). */
export function hqCountry(s: GameState) {
  const o = s.offices?.find((x) => x.id === s.hq);
  return cityById(o?.city ?? s.home?.city ?? HOME_CITY).cc;
}
export const mrr = (s: GameState) => s.products.reduce((a, p) => a + p.mrr, 0);

/** [bot finding] The founder's own social security is booked under one key in every country ("Taxes|Social security
 * (RETA)", kept for old saves); shown as RETA only in Spain, where that is its name. */
export const SS_KEY = "Social security (RETA)";
export const ssLabel = (s: GameState) => (hqCountry(s) === "ES" ? tr("Social security (RETA)") : tr("Self-employed social security"));
export const bookLabel = (s: GameState, c: string) => (c === SS_KEY ? ssLabel(s) : tr(c));
/** the ledger lines with no other label in the code */
export const ledgerLabels = () => [tr("Depreciation (non-cash)")];

/** [#406] what's coming in or out of the company's account when the month is booked */
export const pendingCash = (s: GameState) => sumO(s.cashAcc ?? {});
/** The company's money with what's pending: what plans, forecasts and valuations count on. */
export const funds = (s: GameState) => s.cash + pendingCash(s);
