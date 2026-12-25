// [#128] The product screen has one tab per job; each renders its own panel.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { createProduct } from "../engine/products";
import { Products } from "./screens/Products";

describe("[#128] product tabs", () => {
  it("lists the tabs and shows each panel in its own tab", () => {
    const s = newGame(4, undefined, undefined, 2012);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    const p = createProduct(s, {
      name: "Ledger",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    });
    p.stage = "live";
    p.launchDay = s.day - 100;
    p.users = 3000;
    const view = (t: string) => {
      sessionStorage.setItem("sf.deep.prodtab", t);
      return renderToStaticMarkup(createElement(Products, { s, go: () => {} } as never));
    };
    const html = view("now");
    expect(html).toContain("Product summary");
    expect(html).not.toContain("Assigned teams");
    for (const l of ["Build", "Quality", "Market", "Teams", "History", "Work"]) expect(html).toContain(`>${l}`);
    expect(html).toMatch(/>Backlog \(\d+\)/);
    expect(html).not.toContain('data-product-view="reliability"');
    expect(view("reliability")).toContain("Error budget");
    expect(view("reliability")).toContain(">Quality<");
    expect(view("reliability")).not.toContain("Go-to-market today");
    expect(view("sales")).toContain("Go-to-market today");
    expect(view("sales")).toContain(">Market<");
    expect(view("sales")).not.toContain("Pricing and costs");
    expect(view("market")).toContain("Pricing and costs");
    expect(view("quality")).toContain("Technology");
    expect(view("rating")).toContain("Why ");
  });

  it("[#255] shows the All products monthly figure alongside month-to-date receipts", () => {
    const s = newGame(255, undefined, undefined, 2012);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    const stack = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
    for (const [name, mrr] of [
      ["Atlas", 1500],
      ["Borealis", 2500],
    ] as const) {
      const p = createProduct(s, { name, cat: "saas", model: "sub", stack, features: ["Invoicing"] });
      p.stage = "live";
      p.launchDay = s.day - 100;
      p.mrr = mrr;
      p.users = 1000;
    }
    const html = renderToStaticMarkup(createElement(Products, { s, go: () => {} } as never));
    expect(html).toContain("All products");
    expect(html).toContain("4,000/mo");
    expect(html).toContain("/mo");
    expect(html).toMatch(/this month/);
  });
});
