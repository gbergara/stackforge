// [#91] Euronext Paris and the CAC 40: a French company lists there by default; Euronext's later members from the
// year they joined; an older save without the index gets it filled in.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { ensureMarket, homeExchange, marketDay } from "../engine/market";
import { tick } from "../engine/tick";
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
    for (let i = 0; i < 10; i++) tick(s);
    marketDay(s);
    expect(s.mkt!.lvl.cac).toBeGreaterThan(3000);
    expect(s.mkt!.lvl.cac).toBeLessThan(6000);
  });
});
