// [#224] The Sales tab's go-to-market lines are whole translated sentences.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { createProduct } from "../engine/products";
import { Products } from "./screens/Products";
import { setLang } from "../i18n/core";

describe("[#224] go-to-market card in Spanish", () => {
  it("has no English pieces in the Sales and Support lines", () => {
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
    p.deals = 3;
    sessionStorage.setItem("sf.deep.prodtab", "sales");
    setLang("es");
    try {
      const html = renderToStaticMarkup(createElement(Products, { s, go: () => {} } as never));
      expect(html).toContain("3 acuerdos hasta ahora");
      expect(html).toContain("(cuentas de empresa)");
      expect(html).not.toContain("business accounts");
      expect(html).not.toContain(" deals ");
      expect(html).not.toContain("full-time people");
    } finally {
      setLang("en");
    }
  });
});
