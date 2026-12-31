// [#226] Next hire for growth: marketer, salesperson or support first, valued in revenue against cost.
import { createProduct, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { nextHire } from "./productAdvice";
import { say } from "../i18n/messages";
import { GtmAdviceCard } from "../ui/gtmAdviceCard";

const live = (b2b: boolean) => {
  const s = newGame(4, undefined, undefined, 2012);
  s.age0 = 30;
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  const p = createProduct(s, {
    name: "Ledger",
    cat: b2b ? "saas" : "community",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: [],
  } as never);
  Object.assign(p, { stage: "live", users: 3000, paying: 300, price: 20, mrr: 6000, rating: 4 });
  p.gtmAvg = { marketing: 0.8, sales: 2.4 };
  p.fx.why = { gain: 200, inn: 120, M: 50000, share: 0.1, hype: 1, base: 50, support: 0, ads: 0, rating: 0, rivals: 0 };
  p.fx.backlog = 0;
  return { s, p };
};

describe("[#226] next hire for growth", () => {
  it("for a consumer product with the market wide open, recommends a marketer, and the card offers the job", () => {
    const { s, p } = live(false);
    p.fx.why!.inn = 2000; // a wide-open market: plenty of people still to hear of it
    const a = nextHire(s, p)!;
    const mkt = a.opts.find((o) => o.role === "marketer")!,
      sales = a.opts.find((o) => o.role === "sales")!;
    expect(mkt.gain).toBeGreaterThan(sales.gain);
    expect(a.pick).toBe("marketer");
    expect(say(a.why)).toContain("Another marketer");
    const html = renderToStaticMarkup(createElement(GtmAdviceCard, { s, p }));
    expect(html).toContain("Next hire for growth");
    expect(html).toContain("Post a job: Marketer");
  });
  it("for a business product whose deals are flowing, another salesperson's deals are worth more", () => {
    const { s, p } = live(true);
    const a = nextHire(s, p)!;
    expect(a.pick).toBe("sales");
    const sales = a.opts.find((o) => o.role === "sales")!;
    expect(sales.gain).toBeGreaterThan(sales.cost);
  });
  it("past its share of the market, marketing adds nothing and the advice says why", () => {
    const { s, p } = live(true);
    p.fx.why!.M = 2000;
    p.fx.why!.inn = 0;
    const a = nextHire(s, p)!;
    expect(a.opts.find((o) => o.role === "marketer")!.gain).toBe(0);
    expect(say(a.why)).toContain("share of the market");
  });
  it("support first when customers wait and tickets outrun the team", () => {
    const { s, p } = live(true);
    p.users = 40000;
    p.fx.backlog = 200;
    p.fx.churn = 1.4;
    expect(nextHire(s, p)!.pick).toBe("support");
  });
  it("does not recommend more support when effective support capacity already covers the tickets", () => {
    const { s, p } = live(true);
    p.users = 40000;
    p.fx.backlog = 200;
    p.fx.churn = 1.4;
    p.gtm.support = 20;
    expect(nextHire(s, p)!.pick).not.toBe("support");
  });
});
