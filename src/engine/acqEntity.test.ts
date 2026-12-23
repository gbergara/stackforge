// [#82] A company you bought abroad is a registered company there: you can employ people in that country through it.
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { registerNow } from "./incorporation";
import { entities, hasEntity } from "./ledger";
import { entitiesMonthly } from "./employment";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Employment } from "../ui/screens/Employment";

describe("[#82] acquired subsidiaries are legal entities", () => {
  it("buying a German company lets you employ people in Germany, with no extra upkeep, and isn't saved as your own entity", () => {
    const s = newGame(7, "bcn", undefined, 2010);
    s.savings += 50000;
    registerNow(s, "Testco", "llc");
    expect(hasEntity(s, "DE")).toBe(false);
    const upkeep = entitiesMonthly(s);
    s.subs = [
      {
        id: "sub1",
        name: "Berlinware",
        cc: "DE",
        what: "CRM",
        rev: 1e6,
        margin: 0.1,
        heads: 12,
        products: 2,
        since: s.day,
        paid: 3e6,
        g: 0.05,
      },
    ];
    expect(hasEntity(s, "DE")).toBe(true);
    expect(entities(s).find((e) => e.cc === "DE")?.acq).toBe("Berlinware");
    expect(entitiesMonthly(s)).toBe(upkeep);
    expect((s.entities ?? []).some((e) => e.cc === "DE")).toBe(false);
    expect(renderToStaticMarkup(createElement(Employment, { s } as never))).toContain("Bought: Berlinware");
  });
});
