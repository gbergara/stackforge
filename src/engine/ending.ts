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
import { dateOf, feed, fmt$, rng, year } from "./core";
import { feedMsg } from "../i18n/messages";
import { kept, tr } from "../i18n/core";
import { extraBalance } from "./accounts";
import { valuation } from "./funding";
import { ranking, fmtRank } from "./ranking";
import { vote } from "./board";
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
export const companyValue = (s: GameState) => (s.stock ? s.stock.price * s.stock.shares : valuation(s));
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

/** Hire a banker to find a buyer for the whole company. */
export function exploreSale(s: GameState): string {
  if (!s.company) return tr("Register a company first.");
  if (s.ended) return "";
  if (s.saleCo || s.saleCoAt) return tr("A banker is already looking for buyers.");
  if (companyValue(s) <= 0) return tr("Nobody buys a company without revenue.");
  s.saleCoAt = s.day + rng(s).int(90, 180);
  return tr("A banker is looking for buyers for the whole company. Expect an offer in 3–6 months.");
}

/** Daily: the buyer's offer arrives; every January, the Top 100. */
export function endingTick(s: GameState) {
  if (s.saleCoAt && s.day >= s.saleCoAt) {
    s.saleCoAt = undefined;
    const r = rng(s),
      prem = r.range(0.2, 0.5),
      price = Math.round((companyValue(s) * (1 + prem)) / 1e4) * 1e4;
    s.saleCo = { price, by: r.pick(["A larger rival", "A private equity fund", "A global software group"]), until: s.day + 30 };
    feed(
      s,
      "decision",
      feedMsg("An offer for the whole company: {{v0}}", { v0: fmt$(price) }),
      feedMsg(
        "A buyer offers {{v0}} ({{v1}}% over its value). Your {{v2}}% would bring you {{v3}}. Accepting ends your story with the company; the offer stands for 30 days: Ranking → Your legacy.",
        { v0: fmt$(price), v1: Math.round(prem * 100), v2: Math.round(myPct(s) * 100), v3: fmt$(price * myPct(s)) },
      ),
    );
  }
  if (s.saleCo && s.day >= s.saleCo.until) s.saleCo = undefined;
  const d = dateOf(s);
  if (d.getMonth() === 0 && d.getDate() === 15 && s.company && s.world && (s.top100 ?? 0) < year(s)) top100(s);
}

function top100(s: GameState) {
  s.top100 = year(s);
  const rows = ranking(s).filter((x) => !x.synth),
    me = rows.find((x) => x.me);
  const top = rows
    .slice(0, 5)
    .map((x) => x.name)
    .join(", ");
  const inIt = me && me.rank <= 100;
  feed(
    s,
    inIt ? "good" : "",
    feedMsg("The Top 100 software companies of {{y}}", { y: year(s) - 1 }),
    inIt
      ? feedMsg("Led by {{top}}. You are {{rank}}.", { top, rank: fmtRank(me!.rank) })
      : feedMsg("Led by {{top}}. You are not on the list yet ({{rank}}).", { top, rank: me ? fmtRank(me.rank) : "—" }),
  );
}

/** End the story. A sale needs the board when there is one; it pays your share and the company leaves your hands. */
export function endGame(s: GameState, k: EndingKind): string {
  if (!endingsOpen(s).includes(k)) return "";
  let price: number | undefined;
  if (k === "sale") {
    const o = s.saleCo!;
    if (s.board) {
      const v = vote(s, s.board.conf / 100 + 0.3);
      if (!v.pass) return tr("The board voted {{v0}}–{{v1}} against selling the company.", { v0: v.no, v1: v.yes });
    }
    price = o.price;
    s.savings += Math.round(price * myPct(s));
    s.saleCo = undefined;
  }
  const L = legacy(s);
  const stake = k === "sale" ? 0 : L.stake;
  const score = Math.round(deflate(s, L.worth + stake));
  s.ended = { k, day: s.day, score, worth: Math.round(L.worth), stake: Math.round(stake), price };
  feed(
    s,
    "good",
    feedMsg("The end: {{v0}}", { v0: feedMsg(ENDINGS[k]) }),
    feedMsg("Your legacy score is {{v0}} in {{y}} euros. You can keep playing: Ranking → Your legacy shows your story.", {
      v0: fmt$(score),
      y: L.from,
    }),
  );
  return tr("Your story ends here: {{v0}}.", { v0: endingLabels()[k] });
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
