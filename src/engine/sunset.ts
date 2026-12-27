import { feedMsg } from "../i18n/messages";
import { saleNeedsBoard, saleVote } from "./board";
import { tr } from "../i18n/core";
// [M76] The end of a product: sell it to a buyer, or shut it down.
import type { GameState, Product } from "./types";
import { feed, fmt$, repAdd, rng } from "./core";
import { earn } from "./ledger";
import { multiple } from "./funding";

/** What a buyer would pay: small software businesses sell for a multiple of yearly revenue (subscriptions × 12, or the
 * last 12 months' sales and ads when higher), about half what investors
 * pay for a fast-growing startup in the same year, adjusted for the rating (Damodaran, revenue multiples; micro-SaaS
 * deals typically 2–6× ARR). Free products sell for their audience: about €1 a user. */
/** [bot finding] What a product earned in the last 12 closed months, from the books (licence sales, subscriptions, ads). */
export function yearRevenue(s: GameState, p: Product) {
  let v = 0;
  for (const m of s.monthly.slice(-12)) for (const [k, x] of Object.entries(m.books?.rev ?? {})) if (k.split("|")[1] === p.name) v += x;
  return v;
}
export function saleValue(s: GameState, p: Product) {
  // a one-off or ad-funded product has no MRR: its yearly revenue is what the books show
  const arr = Math.max(p.mrr * 12, yearRevenue(s, p)),
    m = Math.max(1, multiple(s) * 0.5) * (0.6 + 0.1 * p.rating);
  return Math.round(Math.max(arr * m, p.users * 1) / 1000) * 1000;
}
/** Put a product up for sale: a buyer's offer arrives in 3–8 weeks. */
export function sellProduct(s: GameState, id: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  if (p.stage === "dev") return tr("Launch it first: nobody buys a product without users.");
  if (p.sale || p.closing) return "";
  p.sale = s.day + rng(s).int(21, 56);
  return tr("{{name}} is for sale. A broker is looking for buyers: expect an offer in 3–8 weeks, around {{v1}}.", {
    name: p.name,
    v1: fmt$(saleValue(s, p)),
  });
}
/** Announce the shutdown: users get 30 days' notice, then it goes offline. */
export function shutDown(s: GameState, id: string): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  if (p.stage === "dev") {
    remove(s, p);
    return tr("{{name}} was cancelled before launch.", { name: p.name });
  }
  p.closing = s.day + 30;
  p.sale = undefined;
  repAdd(s, -Math.min(4, 0.5 + p.users / 4000), `Shutting down ${p.name}`);
  return tr("{{name}} closes in 30 days. Users have been told; most leave straight away. Hosting stops when it goes offline.", {
    name: p.name,
  });
}
export function acceptSale(s: GameState, id: string, price: number): string {
  const p = s.products.find((x) => x.id === id);
  if (!p) return "";
  // [#27] a big sale needs the board
  if (saleNeedsBoard(s, id, price)) {
    const v = saleVote(s, price, saleValue(s, p));
    if (!v.pass) {
      s.board!.conf = Math.max(0, s.board!.conf - 3);
      return tr("The board voted {{v0}}–{{v1}} against selling {{name}} for {{v2}}.", {
        v0: v.no,
        v1: v.yes,
        name: p.name,
        v2: fmt$(price),
      });
    }
  }
  earn(s, "Other income|Product sale", price, `Sold ${p.name}`);
  remove(s, p);
  feed(
    s,
    "good",
    feedMsg("You sold {{name}}", { name: p.name }),
    feedMsg("{{v0}} paid into the business account. Its team is free for other work.", { v0: fmt$(price) }),
  );
  return tr("Sold {{name}} for {{v1}}.", { name: p.name, v1: fmt$(price) });
}
function remove(s: GameState, p: Product) {
  s.retired = [...(s.retired ?? []), { name: p.name, from: p.created ?? 0, to: s.day, revenue: Math.round(p.revenue) }];
  s.products = s.products.filter((x) => x !== p);
  // [#348] a sold or closed product leaves every organization's chosen scope too
  for (const o of s.orgs ?? []) if (Array.isArray(o.scope)) o.scope = o.scope.filter((id) => id !== p.id);
  for (const t of s.teams) {
    const had = t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id);
    t.alloc = t.alloc.filter((a) => !(a.target.kind === "product" && a.target.id === p.id));
    if (had) {
      const tot = t.alloc.reduce((a, x) => a + x.share, 0);
      if (tot > 0) for (const a of t.alloc) a.share /= tot;
      else if (t.alloc.length) for (const a of t.alloc) a.share = 1 / t.alloc.length;
    }
  }
}
export function sunsetTick(s: GameState) {
  for (const p of [...s.products]) {
    if (p.closing) {
      p.users *= 0.95;
      p.paying *= 0.95;
      p.mrr = Math.round(p.mrr * 0.95);
      if (s.day >= p.closing) {
        remove(s, p);
        feed(s, "", feedMsg("{{name}} is offline", { name: p.name }), feedMsg("Hosting has stopped and its team is free for other work."));
      }
    } else if (p.sale && s.day >= p.sale) {
      p.sale = undefined;
      const r = rng(s),
        price = Math.round((saleValue(s, p) * r.range(0.75, 1.2)) / 1000) * 1000;
      // [#154] nobody pays nothing: a product worth less than €1,000 gets no offer
      if (price < 1000) {
        feed(
          s,
          "",
          feedMsg("No buyer for {{name}}", { name: p.name }),
          feedMsg("The broker found nobody: with {{v0}} users and no revenue it isn't worth buying. Grow it, or shut it down.", {
            v0: Math.round(p.users),
          }),
        );
        continue;
      }
      const buyer = r.pick(["A bigger rival", "A private equity fund", "A solo founder", "An agency", "A company in the same market"]);
      feed(
        s,
        "decision",
        feedMsg("Offer for {{name}}: {{v1}}", { name: p.name, v1: fmt$(price) }),
        feedMsg("{{v0}} wants to buy {{name}}, users and code, for {{v2}} ({{v3}}).", {
          v0: feedMsg(buyer),
          name: p.name,
          v2: fmt$(price),
          v3: p.mrr
            ? feedMsg("{{v0}}× its yearly revenue", { v0: (price / (p.mrr * 12)).toFixed(1) })
            : feedMsg("{{v0}} a user", { v0: fmt$(price / Math.max(1, p.users)) }),
        }),
        [
          { label: feedMsg("Sell · {{v0}}", { v0: fmt$(price) }), action: { t: "acceptSale", id: p.id, price } },
          { label: feedMsg("Keep it"), action: { t: "noop" } },
        ],
      );
    }
  }
}
/** Buyers named in sale offers (kept English in the save, translated where shown). */
export const buyerLabels = () => [
  tr("A bigger rival"),
  tr("A private equity fund"),
  tr("A solo founder"),
  tr("An agency"),
  tr("A company in the same market"),
];
