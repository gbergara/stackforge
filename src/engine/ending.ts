// [#29] Endings, the legacy score, the company's story and the yearly Top 100.
//  - endings: step down after the IPO (once listed), retire at the top (a year as the world's #1), sell the company
//    (a buyer's offer for all of it), or retire whenever you like. Ending records the moment; you may play on.
//  - selling the company: a banker runs the process and a buyer's offer arrives in 3–6 months; it pays the company's
//    value (or its market value, once listed) × a takeover premium of 20–50% (Andrade, Mitchell & Stafford 2001:
//    average premiums of about 40%), and you get your share of it. With a board, the sale needs its vote (#27).
//  - legacy score: what you end up with in today's money turned into the euros of the year you started, so careers
//    from different decades compare: (your personal net worth + your stake in the company) ÷ 1.025^(years played)
//    (the game's price index: prices rise 2.5% a year, close to the ECB's 2% target plus the late-1990s Spanish rate).
//  - Top 100: every January a trade-press feature lists the year's largest software companies by revenue (the world
//    ranking: Zipf's law, ranking.ts) and where you placed.
import type { GameState } from "./types";
import { fmt$, year } from "./core";
import { kept, tr } from "../i18n/core";
import { extraBalance } from "./accounts";
import { funding } from "./funding";
import { fmtRank } from "./ranking";
import { homeEquity, carValue } from "./life";
import { propEquity } from "./property";

export type EndingKind = "ipo" | "top" | "sale" | "retire";
const ENDINGS: Record<EndingKind, string> = {
  ipo: kept("Step down after the IPO"),
  top: kept("Retire at the top"),
  sale: kept("Sell the company"),
  retire: kept("Retire"),
};
export const endingLabels = (): Record<EndingKind, string> => ({
  ipo: tr(ENDINGS.ipo),
  top: tr(ENDINGS.top),
  sale: tr(ENDINGS.sale),
  retire: tr(ENDINGS.retire),
});
export interface Ending {
  k: EndingKind;
  day: number;
  /** legacy score, start-year euros */
  score: number;
  worth: number;
  stake: number;
  /** a sale's price, when it was one */
  price?: number;
}

const startYear = (s: GameState) => new Date(s.start).getFullYear();
/** Your share of the company (the cap table's first line is you). */
export const myPct = (s: GameState) => (s.company ? (s.cap?.[0]?.pct ?? 100) / 100 : 0);
/** What the company is worth: its market value once listed, else the venture valuation. */
export const companyValue = (s: GameState) => (s.stock ? s.stock.price * s.stock.shares : funding(s).worth);
/** Your personal net worth: accounts, home and property equity, car. */
export const personalWorth = (s: GameState) => s.savings + extraBalance(s) + homeEquity(s) + carValue(s) + propEquity(s);
export const stakeValue = (s: GameState) => myPct(s) * companyValue(s);
/** Euros today → euros of the year you started. */
export const deflate = (s: GameState, v: number) => v / Math.pow(1.025, year(s) - startYear(s));
export function legacy(s: GameState) {
  const worth = personalWorth(s),
    stake = s.ended?.k === "sale" ? 0 : stakeValue(s);
  return { worth, stake, score: Math.round(deflate(s, worth + stake)), from: startYear(s) };
}

/** Which endings are open now. */
export function endingsOpen(s: GameState): EndingKind[] {
  if (s.ended) return [];
  const out: EndingKind[] = [];
  if (s.stock) out.push("ipo");
  if ((s.world?.at1Best ?? 0) >= 360) out.push("top");
  if (s.saleCo) out.push("sale");
  out.push("retire");
  return out;
}

export interface StoryItem {
  d: number;
  t: string;
}
/** The company's story, oldest first, from what the game keeps. */
export function story(s: GameState): StoryItem[] {
  const out: StoryItem[] = [];
  const c = s.company;
  if (c) out.push({ d: c.regDay ?? 0, t: tr("{{name}} is registered", { name: c.name }) });
  for (const p of s.products) if (p.launchDay != null) out.push({ d: p.launchDay, t: tr("{{name}} launches", { name: p.name }) });
  for (const p of s.retired ?? [])
    out.push({ d: p.to, t: tr("{{name}} retired after earning {{v0}}", { name: p.name, v0: fmt$(p.revenue) }) });
  for (const r of s.rounds ?? []) out.push({ d: r.day, t: tr("{{l}}: {{v0}} from {{by}}", { l: r.l, v0: fmt$(r.inv), by: r.by }) });
  for (const x of s.subs ?? [])
    out.push({
      d: x.since,
      t: x.kind === "outsourcing" ? tr("Founded {{name}}", { name: x.name }) : tr("Bought {{name}}", { name: x.name }),
    });
  if (s.stock) out.push({ d: s.stock.ipoDay, t: tr("Listed on the stock exchange") });
  for (const x of s.suits ?? [])
    if (x.done != null) out.push({ d: x.done, t: tr("The case brought by {{rival}} closes", { rival: x.rival }) });
  const best = s.world?.best;
  if (best) {
    const h = s.world!.rankHist.find((e) => e[1] === best);
    if (h) out.push({ d: h[0], t: tr("Best world rank: {{rank}}", { rank: fmtRank(best) }) });
  }
  if (s.ended) out.push({ d: s.ended.day, t: tr("The end: {{v0}}", { v0: endingLabels()[s.ended.k] }) });
  return out.sort((a, b) => a.d - b.d);
}
