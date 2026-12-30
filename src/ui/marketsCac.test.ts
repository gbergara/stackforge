// [#91] Euronext Paris and the CAC 40: a French company lists there by default; Euronext's later members from the
// year they joined; an older save without the index gets it filled in.
import { upgrade } from "../engine/state";
import { tick } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { ensureMarket, homeExchange, listCompany, marketDay } from "../engine/market";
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
  it("an old save without the CAC 40 gets it, and the Markets screen shows it", () => {
    const s = newGame(4, "par", undefined, 2005);
    const m = ensureMarket(s);
    delete (m.lvl as Record<string, number>).cac;
    delete (m.hist as Record<string, unknown>).cac;
    expect(renderToStaticMarkup(createElement(Markets, { s }))).toContain("CAC 40");
    upgrade(s); // as when it is loaded
    for (let i = 0; i < 10; i++) tick(s);
    marketDay(s);
    expect(s.mkt!.lvl.cac).toBeGreaterThan(3000);
    expect(s.mkt!.lvl.cac).toBeLessThan(6000);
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
