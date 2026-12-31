// [#99][#228] A product's hosting and distribution costs, on Dzygar (dzygar/game/src/hosting.rs, accounts.rs, market.rs).
// What it pays depends on what it is: hosted web products, mobile apps with a backend and anything with online features pay
// for servers, traffic, licences, requests and AI; desktop software and games run on the customer's device and pay for a
// download site, boxes and shops; mobile apps without a backend only pay the app store. Prices by year: data/hosting.ts.
import { ask } from "./ask";
import type { GameState, Product } from "./types";

export interface HostBill {
  mode: "hosted" | "distribution" | "none";
  servers: number;
  base: number;
  traffic: number;
  gb: number;
  licence: number;
  ai: number;
  requests: number;
  serverless: number;
  total: number;
}
export interface HostCosts {
  bill: HostBill;
  /** the total with every kind of hosting */
  options: Record<string, number>;
  /** what one more user adds, over the next thousand; and the bill with nobody using it */
  perUser: number;
  fixed: number;
  /** it runs on the customer's own computer or phone */
  offline: boolean;
  channel: {
    /** phones' app stores sell it; the rate they or an online game store keep */
    appStore: boolean;
    platform: number;
    /** copies sold in boxes, what shops keep of them and what a box costs */
    boxed: number;
    retail: number;
    media: number;
    /** all of it, as a part of what it earns, and what that is a month today */
    fee: number;
    kept: number;
  };
}
type Sold = Pick<Product, "cat" | "stack"> & Partial<Pick<Product, "name" | "model" | "users" | "mrr">>;
/** What running and selling a product, or one you're thinking of, costs: this month, or in some year with some yearly sales. */
export const hosting = (s: GameState, p: Sold & { features?: { name: string; status: string }[] }, year?: number, annual?: number) =>
  ask<HostCosts>(s, {
    q: "hosting",
    product: {
      name: p.name ?? "",
      cat: p.cat,
      model: p.model ?? "",
      stack: p.stack,
      users: p.users ?? 0,
      mrr: p.mrr ?? 0,
      done: (p.features ?? []).filter((f) => f.status === "done").map((f) => f.name),
    },
    year,
    annual,
  });
