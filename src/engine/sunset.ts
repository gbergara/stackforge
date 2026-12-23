// [M76] The end of a product: sell it to a buyer, or shut it down.
import type { GameState, Product } from "./types";
import { feed, fmt$, repAdd, rng } from "./core";
import { earn } from "./ledger";
import { multiple } from "./funding";

/** What a buyer would pay: small software businesses sell for a multiple of yearly revenue, about half what investors
 * pay for a fast-growing startup in the same year, adjusted for the rating (Damodaran, revenue multiples; micro-SaaS
 * deals typically 2–6× ARR). Free products sell for their audience: about €1 a user. */
export function saleValue(s: GameState, p: Product) {
  const arr = p.mrr * 12, m = Math.max(1, multiple(s) * 0.5) * (0.6 + 0.1 * p.rating);
  return Math.round(Math.max(arr * m, p.users * 1) / 1000) * 1000;
}
/** Put a product up for sale: a buyer's offer arrives in 3–8 weeks. */
export function sellProduct(s: GameState, id: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  if (p.stage === "dev") return "Launch it first: nobody buys a product without users.";
  if (p.sale || p.closing) return "";
  p.sale = s.day + rng(s).int(21, 56);
  return `${p.name} is for sale. A broker is looking for buyers: expect an offer in 3–8 weeks, around ${fmt$(saleValue(s, p))}.`;
}
/** Announce the shutdown: users get 30 days' notice, then it goes offline. */
export function shutDown(s: GameState, id: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  if (p.stage === "dev") { remove(s, p); return `${p.name} was cancelled before launch.`; }
  p.closing = s.day + 30; p.sale = undefined;
  repAdd(s, -Math.min(4, 0.5 + p.users / 4000), `Shutting down ${p.name}`);
  return `${p.name} closes in 30 days. Users have been told; most leave straight away. Hosting stops when it goes offline.`;
}
export function acceptSale(s: GameState, id: string, price: number): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  earn(s, "Other income|Product sale", price, `Sold ${p.name}`);
  remove(s, p);
  feed(s, "good", `You sold ${p.name}`, `${fmt$(price)} paid into the business account. Its team is free for other work.`);
  return `Sold ${p.name} for ${fmt$(price)}.`;
}
function remove(s: GameState, p: Product) {
  s.retired = [...(s.retired ?? []), { name: p.name, from: p.created ?? 0, to: s.day, revenue: Math.round(p.revenue) }];
  s.products = s.products.filter((x) => x !== p);
  for (const t of s.teams) {
    const had = t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id);
    t.alloc = t.alloc.filter((a) => !(a.target.kind === "product" && a.target.id === p.id));
    if (had) { const tot = t.alloc.reduce((a, x) => a + x.share, 0); if (tot > 0) for (const a of t.alloc) a.share /= tot; else if (t.alloc.length) for (const a of t.alloc) a.share = 1 / t.alloc.length; }
  }
}
export function sunsetTick(s: GameState) {
  for (const p of [...s.products]) {
    if (p.closing) {
      p.users *= 0.95; p.paying *= 0.95; p.mrr = Math.round(p.mrr * 0.95);
      if (s.day >= p.closing) { remove(s, p); feed(s, "", `${p.name} is offline`, "Hosting has stopped and its team is free for other work."); }
    } else if (p.sale && s.day >= p.sale) {
      p.sale = undefined;
      const r = rng(s), price = Math.round((saleValue(s, p) * r.range(0.75, 1.2)) / 1000) * 1000;
      const buyer = r.pick(["a bigger rival", "a private equity fund", "a solo founder", "an agency", "a company in the same market"]);
      feed(s, "decision", `Offer for ${p.name}: ${fmt$(price)}`, `${buyer[0].toUpperCase() + buyer.slice(1)} wants to buy ${p.name}, users and code, for ${fmt$(price)} (${p.mrr ? `${(price / (p.mrr * 12)).toFixed(1)}× its yearly revenue` : `${fmt$(price / Math.max(1, p.users))} a user`}).`,
        [{ label: `Sell · ${fmt$(price)}`, action: { t: "acceptSale", id: p.id, price } }, { label: "Keep it", action: { t: "noop" } }]);
    }
  }
}
