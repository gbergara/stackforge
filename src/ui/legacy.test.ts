// [#29] Endings: the legacy score, selling the company, the story timeline and the yearly Top 100.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { endingTick, endingsOpen, legacy, story } from "../engine/ending";
import { seedWorld } from "../engine/ranking";
import { dateOf } from "../engine/core";
import { Legacy } from "./legacy";

function setup() {
  const s = newGame(11, undefined, undefined, 1998);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "buyUsed", id: "beige" });
  act(s, {
    t: "newProduct",
    name: "Ledgerly",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  } as never);
  const p = s.products[0];
  p.stage = "live";
  p.launchDay = s.day;
  p.mrr = 50000;
  return { s, p };
}

describe("[#29] endings", () => {
  it("the legacy score deflates to start-year euros; retiring ends the story and play can go on", () => {
    const { s } = setup();
    expect(endingsOpen(s)).toEqual(["retire"]);
    const a = legacy(s);
    s.day += 365 * 10;
    s.savings = a.worth + 0; // same nominal money ten years later is worth less
    expect(legacy(s).score).toBeLessThan(a.score + 1);
    act(s, { t: "endGame", k: "retire" });
    expect(s.ended?.k).toBe("retire");
    expect(endingsOpen(s)).toEqual([]);
    expect(story(s).at(-1)!.t).toContain("The end");
  });

  it("a banker finds a buyer; accepting pays your share and ends the story; the Legacy tab shows it", () => {
    const { s } = setup();
    act(s, { t: "exploreSale" });
    expect(s.saleCoAt).toBeGreaterThan(s.day);
    s.day = s.saleCoAt!;
    endingTick(s);
    expect(s.saleCo!.price).toBeGreaterThan(0);
    let html = renderToStaticMarkup(createElement(Legacy, { s }));
    expect(html).toContain("Accept");
    expect(html).toContain("Ledgerly launches");
    const before = s.savings,
      price = s.saleCo!.price;
    act(s, { t: "endGame", k: "sale" });
    expect(s.ended?.k).toBe("sale");
    expect(s.savings - before).toBeCloseTo(price, -2);
    html = renderToStaticMarkup(createElement(Legacy, { s }));
    expect(html).toContain("The end");
  });

  it("every January the Top 100 feature runs once", () => {
    const { s } = setup();
    seedWorld(s);
    while (!(dateOf(s).getMonth() === 0 && dateOf(s).getDate() === 15)) s.day++;
    const n = s.feed.length;
    endingTick(s);
    expect(s.feed.length).toBe(n + 1);
    expect(JSON.stringify(s.feed[0])).toContain("Top 100");
    endingTick(s);
    expect(s.feed.length).toBe(n + 1);
  });
});
