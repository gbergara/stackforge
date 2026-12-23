// [#90] Founder relocation: free movement inside the EU, residence permits elsewhere, applied for and decided over
// time; the move is blocked until you may live there, and a digital nomad visa doesn't let you register a company.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { act } from "../engine/actions";
import { lookHomes } from "../engine/homes";
import { permitTick } from "../engine/permitTick";
import { freeToSettle, residenceInfo } from "../engine/residence";
import { homeCc } from "../engine/data/offices";
import { MoveThere } from "./screens/Countries";

const rentIn = (s: ReturnType<typeof newGame>, city: string) => {
  lookHomes(s, city);
  return (s.homeMarket ?? []).find((l) => l.city === city && !l.sale)!;
};
const html = (s: ReturnType<typeof newGame>, cc: string) =>
  renderToStaticMarkup(createElement(MoveThere, { s, cc, m: (v: number) => `€${v}` }));

describe("[#90] moving abroad", () => {
  it("a Spaniard needs a permit for Romania in 1996, applies, waits, and can then move", () => {
    const s = newGame(5, "mad", undefined, 1996);
    expect(freeToSettle(s, "RO")).toBe(false);
    const l = rentIn(s, "buh");
    expect(l).toBeTruthy();
    s.savings = 2000;
    expect(act(s, { t: "moveHome", id: l.type, buy: false, lid: l.id })).toMatch(/residence permit/);
    expect(homeCc(s)).toBe("ES");
    const info = residenceInfo(s, "RO");
    expect(info.free).toBe(false);
    const biz = info.routes.find((r) => r.id === "biz")!;
    expect(biz.funds).toBe(70000);
    expect(biz.why).toMatch(/means/);
    expect(html(s, "RO")).toContain("Long-stay visa for business");
    s.savings = 80000;
    const before = s.savings;
    expect(act(s, { t: "applyResidence", cc: "RO", route: "biz" })).toMatch(/decision in about/);
    expect(s.savings).toBe(before - biz.fee);
    const pm = s.permits!.find((x) => x.kind === "stay")!;
    expect(html(s, "RO")).toContain("application: a decision");
    pm.refuse = 0;
    s.day = pm.ready;
    permitTick(s);
    expect(s.residence?.RO?.kind).toBe("invest");
    expect(html(s, "RO")).toContain("yours");
    const l2 = rentIn(s, "buh");
    expect(act(s, { t: "moveHome", id: l2.type, buy: false, lid: l2.id })).not.toMatch(/residence permit/);
    expect(homeCc(s)).toBe("RO");
  });
  it("after Romania joins the EU, a Spaniard just moves", () => {
    const s = newGame(6, "mad", undefined, 2010);
    expect(freeToSettle(s, "RO")).toBe(true);
    expect(residenceInfo(s, "RO").eea).toBe(true);
    expect(html(s, "RO")).toContain("Directive 2004/38/EC");
    s.savings = 5000;
    const l = rentIn(s, "buh");
    act(s, { t: "moveHome", id: l.type, buy: false, lid: l.id });
    expect(homeCc(s)).toBe("RO");
  });
  it("routes follow history: after Brexit, the UK's founder visas by year", () => {
    const s = newGame(7, "mad", undefined, 2022);
    expect(freeToSettle(s, "GB")).toBe(false);
    const ids = residenceInfo(s, "GB").routes.map((r) => r.id);
    expect(ids).toContain("su");
    expect(ids).not.toContain("innf");
    const s2 = newGame(7, "mad", undefined, 2015);
    expect(freeToSettle(s2, "GB")).toBe(true);
  });
  it("a digital nomad visa doesn't let you register a company there", () => {
    const s = newGame(8, "mad", undefined, 2024);
    s.residence = { RO: { name: "Digital nomad visa", kind: "nomad", since: 0 } };
    s.savings = 50000;
    // Spain–Romania is free movement in 2024, so the visa doesn't limit a Spaniard; take a US founder instead
    s.people.find((p) => p.founder)!.cc = "US";
    expect(freeToSettle(s, "RO")).toBe(false);
    s.home.city = "buh";
    expect(act(s, { t: "register", name: "Nomadco", form: "llc" })).toMatch(/digital nomad visa/);
  });
});
