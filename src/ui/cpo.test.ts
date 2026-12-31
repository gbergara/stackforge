import { proposals, executor } from "../testPlay";
// [#35] The CPO and COO seats, and exec skill shaping what they propose.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { createProduct } from "../engine/products";
import { seatHolder, seatOf, SEATS, SEAT_INFO } from "../engine/exec";
import { Leadership } from "./screens/Leadership";
import type { GameState, Person, RoleId } from "../engine/types";

function setup() {
  const s = newGame(7, undefined, undefined, 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 5_000_000;
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "live";
  p.users = 3000;
  return { s, p };
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(s, { name: `P${s.people.length} ${role}`, cc: "ES", sk: [50, 50, 50, 50], techs: [], trait: "Calm" }, role, 4000);
  Object.assign(p, extra);
  s.people.push(p);
  return p;
}

describe("[#35] CPO and COO", () => {
  it("a level-5 product manager holds the CPO seat and proposes tests for the PMs there are", () => {
    const { s } = setup();
    expect(SEATS.map((x) => x[0])).toEqual(expect.arrayContaining(["product", "coo"]));
    expect(Object.keys(SEAT_INFO).sort()).toEqual(SEATS.map((x) => x[0]).sort());
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 100, sk: [50, 50, 100, 100] });
    expect(seatOf(cpo)).toBe("Chief Product Officer");
    expect(seatHolder(s, "product").who?.id).toBe(cpo.id);
    hire(s, "pm");
    const t = proposals(s).find((o) => o.kind === "tested");
    expect(t?.target).toBe((t?.base ?? 0) + 6);
  });

  it("with no CPO, the CEO covers it: hire a product manager", () => {
    const { s } = setup();
    hire(s, "ceo", { sk: [50, 50, 100, 100] });
    const o = proposals(s).find((x) => x.kind === "pms");
    expect(o).toBeDefined();
    expect((o!.act as { role: string }).role).toBe("pm");
  });

  it("a weak exec misses about a third of the issues they should raise; a strong one about one in twenty", () => {
    const rate = (skill: number) => {
      let seen = 0;
      const N = 120;
      for (let q = 0; q < N; q++) {
        const { s } = setup();
        s.day += q * 91;
        hire(s, "pm", { track: "mgr", level: 7, lead: skill, sk: [50, 50, skill, skill] });
        hire(s, "pm");
        if (proposals(s).some((o) => o.kind === "tested")) seen++;
      }
      return seen / N;
    };
    expect(rate(0)).toBeGreaterThan(0.5);
    expect(rate(0)).toBeLessThan(0.8);
    expect(rate(100)).toBeGreaterThan(0.88);
  });

  it("a COO carries out the steps of empty seats; the Leadership screen lists both seats", () => {
    const { s } = setup();
    const st = { id: "x", l: "", why: "", key: "price:p", act: { t: "price" } as never };
    expect(executor(s, st)).toBeNull();
    const coo = hire(s, "coo", { sk: [30, 30, 80, 80] });
    expect(seatOf(coo)).toBe("COO");
    expect(executor(s, st)?.id).toBe(coo.id);
    const html = renderToStaticMarkup(createElement(Leadership, { s }));
    expect(html).toContain("Chief Product Officer");
    expect(html).toContain("COO");
  });
});
