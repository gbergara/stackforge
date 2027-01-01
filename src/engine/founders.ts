// [#26] Rivals led by founders with a strategy of their own. Each founder follows one of Miles & Snow's (1978) four
// strategy types, which sets how their company treats yours:
//  - prospector: grows by new products and people: poaches your staff, bids for your products;
//  - analyzer: watches and buys what works: bids for your products;
//  - defender: guards its market: starts a price war when you close in, takes you to court when you overtake it;
//  - reactor: no consistent strategy (only the random moves every rival makes).
// Price war: a 25% cut when your product reaches 80% of the defender's users, at most every 6 months (Rao, Bergen & Davis
// 2000, "How to Fight a Price War": incumbents answer a threat to their core market on price; the cut fades as every
// rival's price reverts to the market's).
// Buy offer: a bigger prospector or analyzer (≥ 1.5× your users) bids the broker's value × a takeover premium of 20–50%
// (Andrade, Mitchell & Stafford 2001: average premiums of about 40%), at most once a year per product.
// Lawsuit: a defender you've overtaken may sue (2% a month, once). Damages claimed = a reasonable royalty of 5–15% on the
// product's revenue to date (EU Enforcement Directive 2004/48/EC, art. 13(1)(b)), at least €20,000 (1998 euros).
// Founders are optimistic about winning (Priest & Klein 1984, divergent expectations), so they ask 60–80% of the claim to
// settle; the court finds for the claimant half the time (Priest & Klein's 50% rule for cases that reach a verdict).
// Defending costs €15,000 + 4% of the claim (1998 euros, +2.5% a year), paid up front; the loser pays the winner's costs,
// at most a third of the claim (Spain's Ley de Enjuiciamiento Civil, art. 394). No answer in 30 days: judgement in default.
import type { GameState, Tx } from "./types";
import { tr } from "../i18n/core";
import type { Rival } from "./rivals";
import { ask } from "./ask";

/** [#123] The countries where a rival has offices: home first. */
export const rivalOffices = (s: GameState, x: Rival) => ask<string[]>(s, { q: "rivalOffices", id: x.id });

export type Style = "prospector" | "analyzer" | "defender" | "reactor";
export const styleLabels = (): Record<Style, string> => ({
  prospector: tr("Prospector"),
  analyzer: tr("Analyzer"),
  defender: tr("Defender"),
  reactor: tr("Reactor"),
});
export const styleWhat = (): Record<Style, string> => ({
  prospector: tr("grows through new products and people: poaches staff and bids for products"),
  analyzer: tr("follows what works and buys it: bids for products"),
  defender: tr("guards its market: price wars, and lawsuits when overtaken"),
  reactor: tr("no consistent strategy"),
});

export interface Founder {
  name: string;
  cc: string;
  style: Style;
}
export interface Suit {
  id: string;
  rival: string;
  founder: string;
  prod: string;
  /** product id on newer saves; older cases only have the product name */
  pid?: string;
  claim: number;
  demand: number;
  fees: number;
  filed: number;
  due: number;
  /** the day the verdict comes, once you defend */
  ends?: number;
  done?: number;
  outcome?: "settled" | "won" | "lost" | "default";
}
export const adviserLabels = () => [tr("CMO"), tr("VP of Sales"), tr("CEO"), tr("confident"), tr("fairly sure"), tr("a hunch")];

/** Every euro a case has cost, as Finance books it, and what the other side paid of your costs (dzygar/game/src/suits.rs). */
export const suitBreakdown = (s: GameState, x: Suit) =>
  ask<Record<"fees" | "settlement" | "damages" | "costs" | "awarded" | "total", number>>(s, { q: "lawsuit", id: x.id });

/** Find the rival lawsuit behind a ledger charge, so Finance can reopen its report. */
export function suitForTx(s: GameState, t: Tx): Suit | undefined {
  if (t.cat !== "Professional services|IP settlements" && t.cat !== "Professional services|Court costs") return;
  return (s.suits ?? []).find(
    (x) =>
      t.note === `Settlement with ${x.rival}` ||
      t.note === `Defending the case brought by ${x.rival}` ||
      t.note === `Judgement in default for ${x.rival}` ||
      t.note === `Damages and costs to ${x.rival}`,
  );
}
