// [#27] A board of directors after a priced round: seats, quarterly targets, votes on the CEO, big sales and the IPO.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { registerNow } from "../engine/incorporation";
import { boardMonth, outsideControl } from "../engine/board";
import { ceoOf } from "../engine/exec";
import { dateOf } from "../engine/core";
import type { GameState } from "../engine/types";
import { BoardCard } from "./screens/Finance";

function setup() {
  const s = newGame(7, undefined, undefined, 1998);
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
  p.users = 500;
  p.mrr = 10000;
  return { s, p };
}
const raise = (s: GameState, k: string, by: string) => {
  s.termSheet = { k, l: k, by, inv: 1e6, pre: 4e6, expires: s.day + 14, countered: false };
  return act(s, { t: "termSheet", a: "accept" });
};
const toQuarter = (s: GameState) => {
  s.day++;
  while (dateOf(s).getMonth() % 3 !== 0) s.day++;
};

describe("[#27] board of directors", () => {
  it("a priced round forms a board, Series B adds an independent, and Finance → Investors shows it", () => {
    const { s } = setup();
    raise(s, "angel", "Some Angels");
    expect(s.board).toBeUndefined();
    raise(s, "seed", "Seed Fund");
    expect(s.board!.seats.map((x) => x.k)).toEqual(["founder", "investor"]);
    raise(s, "A", "Fund A");
    raise(s, "B", "Fund B");
    expect(s.board!.seats.filter((x) => x.k === "independent").length).toBe(1);
    expect(outsideControl(s.board!)).toBe(true);
    const html = renderToStaticMarkup(createElement(BoardCard, { s }));
    expect(html).toContain("Board of directors");
    expect(html).toContain("Fund B");
  });

  it("each quarter sets a target; missing it lowers confidence; very low confidence brings in a CEO", () => {
    const { s, p } = setup();
    raise(s, "seed", "Seed Fund");
    raise(s, "A", "Fund A");
    toQuarter(s);
    boardMonth(s);
    const b = s.board!;
    expect(b.target!.mrr).toBeGreaterThan(p.mrr);
    const c0 = b.conf;
    p.mrr = 2000;
    toQuarter(s);
    boardMonth(s);
    expect(b.conf).toBeLessThan(c0);
    expect(b.hist.length).toBe(1);
    b.conf = 5;
    b.warned = s.day;
    b.target!.mrr = 1e9;
    toQuarter(s);
    boardMonth(s);
    expect(ceoOf(s)).toBeTruthy();
    expect(s.people.some((x) => x.founder)).toBe(true);
  });

  it("selling the only product and listing need the board's vote", () => {
    const { s, p } = setup();
    raise(s, "seed", "Seed Fund");
    raise(s, "A", "Fund A");
    s.board!.conf = 0;
    const msg = act(s, { t: "acceptSale", id: p.id, price: 1000 });
    expect(msg).toContain("against selling");
    expect(s.products).toContain(p);
    s.termSheet = { k: "ipo", l: "IPO", by: "The stock exchange", inv: 1e8, pre: 8e8, expires: s.day + 14, countered: false };
    expect(act(s, { t: "termSheet", a: "accept" })).toContain("against listing");
    expect(s.termSheet).toBeUndefined();
  });

  it("an old save that raised a priced round gets its board at the next meeting", () => {
    const { s } = setup();
    s.rounds = [{ k: "seed", l: "Seed", day: s.day, inv: 6e5, pre: 2.5e6, by: "Old Fund" }];
    toQuarter(s);
    boardMonth(s);
    expect(s.board!.seats.some((x) => x.firm === "Old Fund")).toBe(true);
  });
});
