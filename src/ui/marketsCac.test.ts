import { listCompany, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { stocks } from "../engine/market";
import { setLang } from "../i18n";

import { Markets } from "./screens/Markets";

describe("[#91] Euronext", () => {
  it("home exchange follows Euronext's history", () => {
    const home = (city: string, y: number) => stocks(newGame(1, city, undefined, y)).home;
    expect(home("par", 1996)).toBe("cac");
    expect(home("ams", 1998)).toBe("nasdaq");
    expect(home("ams", 2001)).toBe("cac");
    expect(home("mil", 2010)).toBe("nasdaq");
    expect(home("mil", 2022)).toBe("cac");
    expect(home("mad", 2022)).toBe("ibex");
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
    listCompany(s, 2e8);
    const html = renderToStaticMarkup(createElement(Markets, { s }));
    expect(html).toContain("2,00\u00a0€");
    expect(html).not.toMatch(/€\s*\d/);
  });
});
