import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { homeExchange, listCompany } from "../engine/market";
import { setLang } from "../i18n";

import { Markets } from "./screens/Markets";

describe("[#91] Euronext", () => {
  it("home exchange follows Euronext's history", () => {
    expect(homeExchange("FR", 1996)).toBe("cac");
    expect(homeExchange("NL", 1998)).toBe("nasdaq");
    expect(homeExchange("NL", 2001)).toBe("cac");
    expect(homeExchange("IT", 2010)).toBe("nasdaq");
    expect(homeExchange("IT", 2022)).toBe("cac");
    expect(homeExchange("ES", 2022)).toBe("ibex");
  });
});

describe("[#387] Markets in Spanish", () => {
  afterEach(() => setLang("en"));
  it("shows share prices with the euro after the number", () => {
    setLang("es");
    const s = newGame(387, "mad", undefined, 2005);
    registerNow(s, "Acme", "corp");
    s.cash = 10_000_000;
    s.savings = 100_000;
    s.cap = [
      { n: "You", pct: 85, color: "#fff" },
      { n: "Public shareholders", pct: 15, color: "#5ad49a" },
    ];
    listCompany(s, 2e8, "ES");
    const html = renderToStaticMarkup(createElement(Markets, { s }));
    expect(html).toContain("2,00\u00a0€");
    expect(html).not.toMatch(/€\s*\d/);
  });
});
