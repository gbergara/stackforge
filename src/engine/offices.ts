// The offices on Dzygar (dzygar/game/src/office_page.rs): desks, costs, letting, works, what they are worth, and the ones
// on the market.
import { say, type FeedMessage, type FeedText } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState, Office } from "./types";
import type { Estimate } from "./valuation";

type Mode = "onsite" | "hybrid" | "remote";
export interface OfficeNow {
  id: string;
  /** rent, or the mortgage with property tax and upkeep, and that last part */
  monthly: number;
  upkeep: number;
  /** desks your people can use, those they do, and those left after open posts and people on their way */
  desks: number;
  used: number;
  left: number;
  /** ways of working it has room for one more of */
  fits: Mode[];
  /** what working there does to morale */
  morale: number;
  /** what the whole office would let for, why it can't be let, and the weeks a tenant takes at the rent you ask */
  market: number;
  cant: FeedMessage | null;
  wait: number | null;
  works: { kind: "light" | "full"; l: FeedMessage; days: number; to: number; cost: number }[];
  /** what it would sell for, when it's yours */
  worth: Estimate | null;
}
/** [#315] What People and Finance say when desks run out. */
export interface OfficeAdvice {
  who: FeedMessage | null;
  free: number;
  posts: FeedText;
  needed: number;
  /** offices to buy for the team, the best first */
  options: { id: string; upfront: number; monthly: number; why: FeedMessage | null }[];
}
export interface OfficePage {
  offices: OfficeNow[];
  /** by listing: what its city usually asks, and what working there would do to morale */
  listings: Record<string, { usual: number; morale: number }>;
  /** desks in all of them, those free today, and those the open posts take */
  desks: number;
  free: number;
  promised: number;
  /** where someone new sits, by way of working */
  hire: Record<Mode, string | null>;
  prefer: string[];
  avoid: string[];
  advice: OfficeAdvice | null;
}
export const officePage = (s: GameState) => ask<OfficePage>(s, { q: "offices" });
export const officeNow = (s: GameState, o: { id: string }) => officePage(s).offices.find((x) => x.id === o.id)!;
/** Offices with room for one more person working this way, most room first. */
export const officesWithRoom = (s: GameState, mode: Mode) =>
  officePage(s)
    .offices.filter((o) => o.fits.includes(mode))
    .sort((a, b) => b.left - a.left);

/** What buying an office means: the loan, its payment and what you pay first. */
export interface OfficeMortgage {
  loan: number;
  rate: number;
  pay: number;
  upfront: number;
  down: number;
  /** why the bank won't lend it */
  why: FeedMessage | null;
}
/** Every office for sale, by listing, paying part of it (0 to 1) and the rest over some years. */
export const officeMortgages = (s: GameState, down: number, years: number) =>
  ask<Record<string, OfficeMortgage>>(s, { q: "toBuy", down, years });
/** Expected weeks to find a tenant at this asking rent. */
export const letWaitWeeks = (s: GameState, o: Office, rent: number) => ask<number>(s, { q: "letWait", id: o.id, ask: rent });

type Prices = [rent: number, price: number, desk: number];
const cityPrices = (s: GameState) => ask<Record<string, Prices>>(s, { q: "cityPrices" });
/** Offices in a city this month: a square metre rented and bought, and a coworking desk. */
export const rentM2 = (s: GameState, city: string) => cityPrices(s)[city][0];
export const priceM2 = (s: GameState, city: string) => cityPrices(s)[city][1];
export const deskRent = (s: GameState, city: string) => cityPrices(s)[city][2];

/** [#75] An office's name: the player's own if they gave one, else the listing's ("150 m² office floor, Stare Miasto"). */
export const officeName = (o: { name: string; label?: string }) => o.label || o.name;
export const hq = (s: GameState) => s.offices.find((o) => o.id === s.hq) ?? s.offices[0];
export const occupants = (s: GameState, o: Office) => s.people.filter((p) => (p.office ?? hq(s)?.id) === o.id);

export const officeCap = (s: GameState, o: Office) => officeNow(s, o).desks;
export const desksUsed = (s: GameState, o: Office) => officeNow(s, o).used;
export const marketLetRent = (s: GameState, o: Office) => officeNow(s, o).market;
export const whyCantLet = (s: GameState, o: Office) => {
  const why = officeNow(s, o).cant;
  return why ? say(why) : "";
};
export const officeMonthly = (s: GameState, o: Office) => officeNow(s, o).monthly;
export const officesMonthly = (s: GameState) => officePage(s).offices.reduce((a, o) => a + o.monthly, 0);
export const subletIncome = (s: GameState) => s.offices.reduce((a, o) => a + (o.sublet ? o.sublet.rent : 0), 0);
