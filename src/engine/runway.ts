// [#352] One runway for the whole game: how many months the money lasts at today's pace.
import type { GameState } from "./types";
import { burn, mrr, funds } from "./ledger";
import { debtService } from "./finance";

/** Income that keeps coming but isn't a subscription; one-off money (asset sales, returned deposits) stays out. */
const EARNED = ["Client work|", "Sponsorships|", "Licence sales|", "Subsidiaries|"];
/** Running costs that burn() doesn't cover: what stores and platforms keep, bank fees and the accountant. */
const RUNNING = ["Products|", "Finance|Bank fees", "Legal & admin|Accountant"];
const sumOf = (o: Record<string, number> | undefined, keys: string[]) =>
  Object.entries(o ?? {}).reduce((a, [k, v]) => a + (keys.some((x) => k.startsWith(x)) ? v : 0), 0);

export interface CashPace {
  cash: number;
  /** subscriptions and ads a month, today */
  recurring: number;
  /** client work, sponsors, licences and subsidiaries: monthly average of the last three closed months */
  earned: number;
  /** salaries, offices, servers, perks and fees a month */
  costs: number;
  /** loan payments a month */
  debt: number;
  /** what the bank balance changes by in a month */
  net: number;
  /** months until the money runs out; Infinity when it doesn't shrink */
  months: number;
}
/** Runway = cash ÷ net burn, where net burn is everything paid minus everything earned in a month. Recurring items are
 * today's, so a hire or a price change shows at once; the irregular ones use the average of the last three closed months.
 * `extra` is a monthly cost you are thinking of adding. */
export function cashPace(s: GameState, extra = 0): CashPace {
  const m = s.monthly.slice(-3),
    avg = (f: (x: GameState["monthly"][number]) => number) => (m.length ? m.reduce((a, x) => a + f(x), 0) / m.length : 0),
    cash = s.company ? funds(s) : s.savings, // [#93] before a company, your money is your own account
    recurring = mrr(s),
    earned = avg((x) => sumOf(x.books?.rev, EARNED)),
    costs = burn(s) + avg((x) => sumOf(x.books?.exp, RUNNING)) + extra,
    debt = debtService(s),
    net = recurring + earned - costs - debt;
  return { cash, recurring, earned, costs, debt, net, months: net >= 0 ? Infinity : Math.max(0, cash) / -net };
}
/** Months until the money runs out at today's pace (Infinity when it doesn't). */
export const runway = (s: GameState, extra = 0) => cashPace(s, extra).months;

/** Below this, new spending waits: half a year is about what it takes to raise a round or turn a cost base around. */
export const SAFE_MONTHS = 6;
/** Below this, money deserves a goal of its own. */
export const EASY_MONTHS = 12;
/** Can the company add this monthly cost and still have six months of money? */
export const canAfford = (s: GameState, extra: number) => runway(s, extra) >= SAFE_MONTHS;
