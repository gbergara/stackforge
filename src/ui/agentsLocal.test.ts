// [#91] Estate agents are local to the country you search in: local names, fees in line with local pay.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { AGENCIES, localAgency } from "../engine/agents";
import { AgentDesk } from "./agents";

describe("[#91] local estate agents", () => {
  it("in Bucharest the agencies are Romanian, and the premium agent's retainer follows local pay", () => {
    const s = newGame(4, "buh", undefined, 2010);
    s.savings = 10000;
    const card = localAgency(AGENCIES.find((a) => a.id === "cardinal")!, "RO", 2010);
    expect(card.retainer).toBeLessThan(600);
    const before = s.savings;
    const msg = act(s, {
      t: "homeBrief",
      ag: "cardinal",
      deal: "rent",
      cc: "RO",
      city: "buh",
      w: { price: 2, morale: 1, cond: 1, size: 1 },
    });
    expect(msg).toMatch(/searching/);
    expect(before - s.savings).toBe(card.retainer);
    const html = renderToStaticMarkup(createElement(AgentDesk, { s, kind: "home" }));
    expect(html).toMatch(/Imobiliare /);
    expect(html).toContain("CasaAcum");
    expect(html).not.toContain("Barrio Fincas");
    expect(html).not.toContain("PisoYa");
  });
  it("Spain keeps its agencies", () => {
    const s = newGame(4, "mad", undefined, 2010);
    const html = renderToStaticMarkup(createElement(AgentDesk, { s, kind: "home" }));
    expect(html).toContain("Barrio Fincas");
    expect(html).toContain("PisoYa");
  });
});
