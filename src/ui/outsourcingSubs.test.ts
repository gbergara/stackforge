// [#266] Engine → action → state → UI for real outsourcing subsidiaries.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { act, newGame } from "../engine";
import { makePerson } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
import { earn } from "../engine/ledger";
import { outsourcingSubs } from "../engine/outsourcing";
import { OutsourcingSubs } from "./OutsourcingSubs";
import { Subsidiaries } from "./screens/Acquire";
import { TeamCard } from "./screens/Team";
import { Subsidiary } from "./screens/Subsidiary";

function setup() {
  const s = newGame(266, "mad", "OutCo", 2012);
  s.savings += 2000;
  registerNow(s, "OutCo", "llc");
  s.cash = 500_000;
  s.offers = [];
  s.offices = [
    {
      id: "of0",
      city: "mad",
      kind: "office",
      name: "HQ",
      m2: 100,
      desks: 10,
      cond: 70,
      own: false,
      rent: 1000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "of0";
  s.people.find((p) => p.founder)!.office = "of0";
  const p = makePerson(s, { name: "Ada Dev", cc: "ES", sk: [80, 60, 50, 40], techs: ["PHP", "MySQL"], trait: "Calm" }, "backend", 3000);
  Object.assign(p, { hired: s.day - 200, eng: "employee", office: "of0", mode: "onsite" });
  s.people.push(p);
  s.teams.push({
    id: "t1",
    name: "Client Squad",
    color: "#888",
    members: [p.id],
    alloc: [],
    focus: "clients",
    duties: ["clients"],
  });
  return s;
}

describe("[#266] outsourcing UI", () => {
  it("shows the spin-out form, then the real team's subsidiary P&L and team badges", () => {
    const s = setup();
    let html = renderToStaticMarkup(createElement(OutsourcingSubs, { s }));
    expect(html).toContain("Spin out a client team");
    expect(html).toContain("Spin out ·");

    const msg = act(s, { t: "spinOut", team: "t1", name: "DeliveryCo" });
    expect(msg).toContain("DeliveryCo");
    const x = outsourcingSubs(s)[0]!;
    earn(s, "Client work|Invoices", 24_000, "client invoice", x.id, "Acme");
    html = renderToStaticMarkup(createElement(OutsourcingSubs, { s }));
    expect(html).toContain("DeliveryCo");
    expect(html).toContain("Revenue (12m)");
    expect(html).toContain("€24,000");
    expect(html).toContain("Client Squad");

    html = renderToStaticMarkup(createElement(TeamCard, { s, t: s.teams.find((t) => t.id === "t1")! }));
    expect(html).toContain("Outsourcing subsidiary: DeliveryCo");

    html = renderToStaticMarkup(createElement(Subsidiaries, { s }));
    expect(html).toContain("DeliveryCo");
    expect(html).toContain("Close subsidiary");

    html = renderToStaticMarkup(createElement(Subsidiary, { s, subId: x.id, go: () => {} }));
    expect(html).toContain("Standalone P&amp;L");
    expect(html).toContain("DeliveryCo");
    expect(html).toContain("Client Squad");
    expect(html).toContain("Growth");
    expect(html).toContain("Capacity");
    expect(html).toContain("Customers (1)");
    expect(html).toContain("Run client work automatically");
    expect(html).not.toContain("Just me");
  });

  it("only offers client-delivery teams and explains why a client team is blocked", () => {
    const s = setup();
    const founder = s.people.find((p) => p.founder)!;
    const p2 = makePerson(s, { name: "Boss Dev", cc: "ES", sk: [70, 60, 50, 40], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
    Object.assign(p2, { hired: s.day - 200, eng: "employee", office: "of0", mode: "onsite" });
    s.people.push(p2);
    s.teams.push(
      { id: "fin", name: "Finance", color: "#888", members: [p2.id], alloc: [], duties: ["finance"] } as never,
      {
        id: "blocked",
        name: "Founder Client Team",
        color: "#888",
        members: [founder.id, p2.id],
        alloc: [],
        focus: "clients",
        duties: ["clients"],
      } as never,
    );
    const html = renderToStaticMarkup(createElement(OutsourcingSubs, { s }));
    expect(html).toContain("Client-delivery teams in the parent");
    expect(html).toContain("Ready to spin out");
    expect(html).toContain("Blocked");
    expect(html).toContain(founder.name);
    expect(html).toContain("stay in the parent company");
    expect(html).not.toContain("Finance Delivery");
  });

  it("shows the eligible starting locations for the spun-out company", () => {
    const s = setup();
    const p2 = makePerson(s, { name: "Boss Dev", cc: "ES", sk: [70, 60, 50, 40], techs: ["PHP"], trait: "Calm" }, "frontend", 3000);
    Object.assign(p2, { hired: s.day - 200, eng: "employee", office: "of0", mode: "onsite" });
    s.people.push(p2);
    s.teams.find((t) => t.id === "t1")!.members.push(p2.id);
    s.offices.push({
      id: "of1",
      city: "lis",
      kind: "office",
      name: "Lisbon HQ",
      m2: 100,
      desks: 10,
      cond: 70,
      own: false,
      rent: 1000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    });
    p2.office = "of1";
    const html = renderToStaticMarkup(createElement(OutsourcingSubs, { s }));
    expect(html).toContain("Where the subsidiary is based");
    expect(html).toContain("Lisbon");
    expect(html).toContain("Available places are where this team already works");
  });
});
