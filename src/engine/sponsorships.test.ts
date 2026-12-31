import { createProduct, newGame, productDay } from "../testPlay";
import { expect, it } from "vitest";
import { serialize, deserialize } from "./index";
import { oneOffSales } from "./ledger";

it("keeps one-time sponsorship payments by product across saves and ledger rollover", () => {
  const s = newGame(7);
  const p = createProduct(s, {
    name: "Test",
    cat: "website",
    model: "once",
    features: [],
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
  });
  p.stage = "live";
  for (let i = 0; i < 60 && p.deals < 2; i++) {
    s.day++;
    p.gtm.sales = 100;
    productDay(s);
  }
  expect(p.deals).toBe(2);
  const payments = p.sponsorships!;
  expect(payments).toEqual(s.ledger.filter((t) => t.cat === "Sponsorships|Test").map((t) => ({ day: t.day, amount: t.amt })));
  expect(oneOffSales(s, p.name).sponsors).toBe(payments[0].amount + payments[1].amount);
  expect(p.mrr).toBe(0);
  for (let i = 0; i < 501; i++) s.ledger.push({ day: s.day, cat: "Other", amt: 1, note: "", kind: "" });
  expect(deserialize(serialize(s)).products[0].sponsorships).toEqual(payments);
});
