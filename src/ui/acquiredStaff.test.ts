// [#81] A bought company's people and office: merged people keep their tenure and wait for your review; the office
// comes with its lease; a subsidiary's staff can be cut, and its revenue and costs follow.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { engOf, hasEntity, workCountry } from "../engine/ledger";
import { newGame } from "../engine/index";

import { onProbation, severanceOf } from "../engine/people";
import { trimPlan } from "../engine/acquisitions";
import { Subsidiaries } from "./screens/Acquire";

function owner() {
  const s = newGame(11, "mad", undefined, 2005);
  s.company = { name: "Acme", form: "llc", founded: 0 } as never;
  s.bank = true;
  s.cash = 5_000_000;
  // the buyer's own office in Madrid, with room for everyone
  s.offices = [
    {
      id: "of0",
      city: "mad",
      kind: "office",
      name: "HQ",
      m2: 400,
      desks: 40,
      cond: 70,
      own: false,
      rent: 6000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "of0";
  s.subs = [
    {
      id: "sub1",
      name: "Tinyware",
      cc: "PT",
      city: "lis",
      what: "a small SaaS firm",
      rev: 900_000,
      margin: 0.1,
      heads: 12,
      products: 1,
      since: s.day - 400,
      paid: 1_000_000,
      g: 0.1,
      earned: 0,
    },
  ];
  return s;
}

describe("[#81] acquisitions: people and offices", () => {
  it("merging brings the office (with its lease) and people who keep their tenure; the screen lists them for review", () => {
    const s = owner(),
      offices = s.offices.length;
    act(s, { t: "mergeSub", id: "sub1" });
    const o = s.offices.find((x) => x.name === "Tinyware")!;
    expect(s.offices.length).toBe(offices + 1);
    expect(o.city).toBe("lis");
    expect(o.leaseTo! - s.day).toBeGreaterThan(300);
    const them = s.people.filter((p) => p.acquired === s.day);
    expect(them).toHaveLength(12);
    expect(them.every((p) => p.office === o.id && !onProbation(s, p))).toBe(true);
    expect(severanceOf(s, them[1])).toBeGreaterThan(0);
    let html = renderToStaticMarkup(createElement(Subsidiaries, { s }));
    expect(html).toContain("People who came with an acquisition");
    expect(html).toContain(them[1].name);
    act(s, { t: "keepAcquired", id: them[1].id });
    const cash = s.cash;
    act(s, { t: "letGo", id: them[2].id });
    expect(cash - s.cash).toBeGreaterThan(0);
    html = renderToStaticMarkup(createElement(Subsidiaries, { s }));
    expect(html).not.toContain(them[1].name);
    expect(html).not.toContain(them[2].name);
  });
  it("[#149] merging keeps a registered entity in the bought company's country, so its people stay employed there", () => {
    const s = owner();
    s.entities = [{ cc: "ES", kind: "hq", opened: 0, ready: 0 }];
    expect(hasEntity(s, "PT")).toBe(true); // the subsidiary itself is the Portuguese entity
    act(s, { t: "mergeSub", id: "sub1" });
    expect((s.subs ?? []).some((x) => x.id === "sub1")).toBe(false);
    expect(hasEntity(s, "PT", false)).toBe(true);
    const them = s.people.filter((p) => p.acquired === s.day && engOf(s, p) === "employee");
    expect(them.length).toBeGreaterThan(0);
    for (const p of them) expect(hasEntity(s, workCountry(s, p), false)).toBe(true);
  });
  it("leaving the office before its lease ends costs three months' rent", () => {
    const s = owner();
    act(s, { t: "mergeSub", id: "sub1" });
    const o = s.offices.find((x) => x.name === "Tinyware")!,
      cash = s.cash;
    act(s, { t: "leaveOffice", id: o.id });
    expect(s.offices.includes(o)).toBe(false);
    expect(cash - s.cash).toBeCloseTo(o.rent * 3, 0);
  });
  it("cutting a subsidiary's staff pays severance and lowers revenue less than costs", () => {
    const s = owner(),
      x = s.subs![0],
      plan = trimPlan(s, x, 3);
    expect(plan.cost).toBeGreaterThan(0);
    expect(plan.rev).toBeLessThan(x.rev);
    expect(plan.margin).toBeGreaterThan(x.margin);
    const cash = s.cash;
    act(s, { t: "trimSub", id: "sub1", n: 3 });
    expect(x.heads).toBe(9);
    expect(cash - s.cash).toBeCloseTo(plan.cost, 0);
    expect(renderToStaticMarkup(createElement(Subsidiaries, { s }))).toContain("Cut staff");
  });
});
