// [#114] A Kraków lease set under Spain's 5-year rule is cut back to Poland's year on load; a tenant can be paid to
// leave early, and then you can move in.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { act, newGame } from "../engine/index";
import { tick } from "../engine/tick";
import { buyoutCost, fixLeases, type Property } from "../engine/property";
import { Homes } from "./screens/Life";

const let5 = (since: number): Property =>
  ({
    id: "p1",
    type: "flat",
    area: "Krowodrza",
    value: 30000,
    paid: 10000,
    since: 0,
    loan: null,
    tenant: { rent: 260, until: since + 5 * 365, arrears: 0, since },
    vacantSince: 0,
    city: "krk",
    m2: 71,
    use: "let",
  }) as never;

describe("[#114] leases abroad", () => {
  it("a 5-year Kraków lease from before #110 becomes Poland's year, renewed yearly", () => {
    const s = newGame(9, "noi", undefined, 1998);
    for (let i = 0; i < 40; i++) tick(s);
    s.props = [let5(s.day - 30)] as never;
    fixLeases(s);
    const t = (s.props as Property[])[0].tenant!;
    expect(t.until - t.since).toBe(365);
  });
  it("paying the tenant to leave: they go within 30 days, then you can move in", () => {
    const s = newGame(9, "noi", undefined, 1998);
    s.props = [let5(0)] as never;
    s.savings = 5000;
    const p = (s.props as Property[])[0];
    const cost = buyoutCost(s, p);
    expect(cost).toBe(260 * 5);
    expect(renderToStaticMarkup(createElement(Homes, { s }))).toContain("To move in, the tenant has to leave first");
    act(s, { t: "endLeaseEarly", id: "p1" });
    expect(s.savings).toBe(5000 - cost);
    for (let i = 0; i < 31; i++) tick(s);
    expect((s.props as Property[])[0].tenant).toBeNull();
  });
});
