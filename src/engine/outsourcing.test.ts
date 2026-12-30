// [#266] Outsourcing subsidiaries staffed by real teams, people, client contracts and their own management P&L.
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Offer, type Person } from "./index";
import { makePerson } from "./hiring";
import { registerNow } from "./incorporation";

import { contractsTick, receivablesTick } from "./contracts";
import { employerSS } from "./ledger";
import { desksUsed, officeMonthly } from "./offices";
import { entitySetupCost } from "./employment";
import {
  autoOutsourcingTick,
  groupSubHeads,
  isOutsourcingSub,
  outsourcingCapacity,
  outsourcingClients,
  outsourcingMonths,
  outsourcingStats,
  outsourcingSubs,
  spinLocations,
  spinOutPlan,
  subHeads,
} from "./outsourcing";
import { mergeSub, salePrice, sellSub, subValue, trimSub, type Sub } from "./acquisitions";
import { subsidiaryReview } from "./subsidiaryReview";
import { ranking } from "./ranking";
import { toReplace, turnover } from "./exits";
import { applyOrg, type Org } from "./orgs";

function setup(seed = 266) {
  const s = newGame(seed, "mad", "OutCo", 2012);
  s.savings += 3000;
  registerNow(s, "OutCo", "llc");
  s.cash = 500_000;
  const founder = s.people.find((p) => p.founder)!;
  s.offices = [
    {
      id: "of0",
      city: "mad",
      kind: "office",
      name: "HQ",
      m2: 200,
      desks: 20,
      cond: 70,
      own: false,
      rent: 2000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "of0";
  founder.office = "of0";
  return s;
}
function hire(s: GameState, name: string, role: Person["role"] = "backend", salary = 3000) {
  const p = makePerson(
    s,
    { name, cc: "ES", sk: [80, 70, 60, 50], techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    salary,
  );
  Object.assign(p, { hired: s.day - 200, eng: "employee", office: "of0", mode: "onsite", morale: 70 });
  s.people.push(p);
  return p;
}
function team(s: GameState, id: string, name: string, members: Person[], client = true) {
  s.teams.push({
    id,
    name,
    color: "#888",
    members: members.map((p) => p.id),
    alloc: [],
    ...(client ? { focus: "clients" as const, duties: ["clients" as const] } : { duties: ["finance" as const] }),
  });
}
function offer(pay = 10_000, dep = 0.5): Offer {
  return {
    id: "test-offer",
    key: "k1",
    client: "Acme",
    ctype: "startup",
    big: false,
    kind: "project",
    title: "Client portal",
    desc: "",
    d: 10,
    need: 0,
    tech: null,
    mix: { Backend: 1 },
    pay,
    res: pay,
    patience: 1,
    exp: 99999,
    dl: 10,
    dep,
    net: 0,
    rep: 0,
    arr: 0,
    replies: [],
    neg: {},
  };
}

describe("[#266] outsourcing subsidiary", () => {
  it("spins out a real client team into a subsidiary and moves its active contract", () => {
    const s = setup();
    const [a, b] = [hire(s, "Ana Dev"), hire(s, "Boss Dev")];
    team(s, "t1", "Client Squad", [a, b]);
    s.offers.push(offer());
    expect(act(s, { t: "takeOffer", id: "test-offer", team: "t1", share: 1 })).toContain("Contract signed");
    const cost = entitySetupCost("ES", s),
      cash = s.cash;
    const msg = act(s, { t: "spinOut", team: "t1", name: "DeliveryCo" });
    expect(msg).toContain("DeliveryCo");
    const x = outsourcingSubs(s)[0]!;
    expect(isOutsourcingSub(x)).toBe(true);
    expect(x).toMatchObject({ name: "DeliveryCo", cc: "ES", city: "mad", kind: "outsourcing" });
    expect(s.teams.find((t) => t.id === "t1")!.sub).toBe(x.id);
    expect(s.contracts[0]!.sub).toBe(x.id);
    expect(cash - s.cash).toBe(cost);
    expect(s.ledger.some((t) => t.cat === "Admin|Entity set-up" && t.note?.includes("DeliveryCo"))).toBe(true);
  });

  it("rejects founder/C-level, product work, back-office teams, empty teams and bad setup", () => {
    const s = setup();
    const founder = s.people.find((p) => p.founder)!;
    expect(spinOutPlan(s, "t0")).toMatchObject({ ok: false });
    const [a] = [hire(s, "Ana Dev")];
    // Back-office teams have no product allocation; they must never appear as outsourcing candidates.
    team(s, "fin", "Finance", [a], false);
    const finPlan = spinOutPlan(s, "fin");
    expect(finPlan).toMatchObject({ ok: false });
    if (!finPlan.ok) expect(finPlan.error).toMatch(/Only client-delivery teams/);
    team(s, "leaders", "Founder Client Team", [founder, a], true);
    const leaderPlan = spinOutPlan(s, "leaders");
    expect(leaderPlan).toMatchObject({ ok: false });
    if (!leaderPlan.ok) expect(leaderPlan.error).toContain(founder.name);
    team(s, "empty", "Empty", []);
    expect(spinOutPlan(s, "empty")).toMatchObject({ ok: false });
    team(s, "prod", "Product", [a]);
    s.teams.find((t) => t.id === "prod")!.alloc = [{ target: { kind: "product", id: "p1" }, share: 1 }];
    expect(spinOutPlan(s, "prod")).toMatchObject({ ok: false });
    team(s, "t1", "Client Squad", [a]);
    const plan = spinOutPlan(s, "t1");
    expect(plan).toMatchObject({ ok: true, cc: "ES", city: "mad" });
    s.cash = 0;
    expect(act(s, { t: "spinOut", team: "t1", name: "NoCash" })).toContain("costs");
    s.cash = 500_000;
    expect(act(s, { t: "spinOut", team: "t1", name: "OutCo" })).toContain("already a company");
    expect(act(s, { t: "spinOut", team: "t1", name: "OkCo" })).toContain("OkCo");
    expect(spinOutPlan(s, "t1")).toMatchObject({ ok: false });
    expect(founder.founder).toBe(true);
  });

  it("routes client deposits and invoices to the subsidiary's standalone P&L", () => {
    const s = setup();
    const [a, b] = [hire(s, "Ana Dev", "backend", 3000), hire(s, "Boss Dev", "frontend", 4000)];
    team(s, "t1", "Client Squad", [a, b]);
    const cost = entitySetupCost("ES", s),
      cash = s.cash;
    act(s, { t: "spinOut", team: "t1", name: "DeliveryCo" });
    const x = outsourcingSubs(s)[0]!;
    s.cash = cash - cost + 50_000; // keep the setup fee checked above; test P&L independently
    s.offers.push(offer(10_000, 0.5));
    expect(act(s, { t: "takeOffer", id: "test-offer", team: "t1", share: 1 })).toContain("Contract signed");
    const c = s.contracts.find((c) => c.sub === x.id)!;
    expect(c.paidDep).toBe(5000);
    let st = outsourcingStats(s, x);
    expect(st.revenue).toBe(5000);
    expect(x.earnedRev).toBe(5000);
    expect(st.heads).toBe(2);
    expect(st.monthlyPayroll).toBeCloseTo(3000 * (1 + employerSS(s, a)) + 4000 * (1 + employerSS(s, b)), 2);
    // the founder shares the HQ office, so the subsidiary is allocated the desks its people occupy
    const founder = s.people.find((p) => p.founder)!;
    founder.office = "of0";
    const used = desksUsed(s, s.offices[0]!);
    st = outsourcingStats(s, x);
    expect(st.monthlyOffice).toBeCloseTo((officeMonthly(s, s.offices[0]!) * 2) / used, 5);

    // Finish the work: the unpaid invoice belongs to the subsidiary too.
    for (const t of c.tasks) t.done = t.total;
    contractsTick(s);
    const inv = s.receivables.find((r) => r.sub === x.id)!;
    expect(inv.amt).toBe(5000);
    inv.pays = s.day;
    inv.bad = false;
    receivablesTick(s);
    expect(s.receivables.some((r) => r.id === inv.id)).toBe(false);
    expect(x.earnedRev).toBe(10_000);
    st = outsourcingStats(s, x);
    expect(st.revenue).toBe(10_000);
    const detail = outsourcingClients(s, x);
    expect(detail.rows[0]).toMatchObject({ name: "Acme", revenue: 10_000, payments: 2, contracts: 0 });
    expect(detail.rows[0].satisfaction).not.toBeNull();
    const months = outsourcingMonths(s, x, 12);
    expect(months).toHaveLength(12);
    expect(months.at(-1)!.revenue).toBe(10_000);
    expect(months.at(-1)!.profit).toBeCloseTo(10_000 - months.at(-1)!.cost, 5);
    // [#350] founded today: measured over the one month it has existed, not over twelve
    expect(st.months).toBe(1);
    expect(st.monthlyProfit).toBeCloseTo(10_000 - st.avgCost, 5);
    expect(st.margin).toBeCloseTo((10_000 - st.avgCost) / 10_000, 5);
    expect(st.contracts).toBe(0);
    expect(subsidiaryReview({ ...s, subs: [x] } as GameState)).toBeNull();
  });

  it("moves teams in, closes the subsidiary, and protects against passive-sub actions", () => {
    const s = setup();
    const [a, b, c] = [hire(s, "Ana Dev"), hire(s, "Boss Dev"), hire(s, "Cid Dev")];
    team(s, "t1", "Squad One", [a, b]);
    team(s, "t2", "Squad Two", [c]);
    act(s, { t: "spinOut", team: "t1", name: "DeliveryCo" });
    const x = outsourcingSubs(s)[0]!;
    expect(subHeads(s, x)).toBe(2);

    // An outsourcing arm cannot be merged or trimmed like an acquired business, nor sold before it has earned anything.
    const cfo = hire(s, "Cfo Person", "accountant");
    Object.assign(cfo, { track: "mgr", level: 7, lead: 90 });
    s.subs!.push({
      ...x,
      id: "acq",
      name: "Acquired",
      kind: undefined,
      heads: 10,
      rev: 1_000_000,
      margin: 0.2,
      g: 0.05,
      since: s.day - 500,
      paid: 1,
    } as Sub);
    expect(mergeSub(s, x.id)).toContain("nothing to merge");
    expect(trimSub(s, x.id, 1)).toContain("real people");
    expect(sellSub(s, x.id)).toContain("Nobody would pay"); // [#356] no paid work yet
    expect(s.subs!.some((v) => v.id === x.id)).toBe(true);
    expect(subsidiaryReview(s)?.items.map((i) => i.sub.id)).toEqual(["acq"]);
    expect(subValue(s, x)).toBe(0);

    const headsBefore = s.people.length + groupSubHeads(s);
    expect(ranking(s).find((r) => r.id === "me")!.heads).toBe(headsBefore);
    expect(groupSubHeads(s)).toBe(10); // only the acquired subsidiary adds extra group heads

    expect(act(s, { t: "moveTeamToSub", team: "t2", sub: x.id })).toContain("Squad Two");
    expect(s.teams.find((t) => t.id === "t2")!.sub).toBe(x.id);
    expect(subHeads(s, x)).toBe(3);
    expect(act(s, { t: "returnTeam", team: "t2" })).toContain("returned to the parent");
    expect(s.teams.find((t) => t.id === "t2")!.sub).toBeUndefined();
    expect(act(s, { t: "returnTeam", team: "t1" })).toContain("at least one team");
    expect(act(s, { t: "moveMember", person: s.people.find((p) => p.founder)!.id, team: "t1" })).not.toBe("");
    expect(act(s, { t: "dissolveSub", id: x.id })).toContain("DeliveryCo");
    expect(outsourcingSubs(s)).toHaveLength(0);
    expect(s.teams.find((t) => t.id === "t1")!.sub).toBeUndefined();
    expect(s.teams.find((t) => t.id === "t2")!.sub).toBeUndefined();
  });

  it("detaches a spun-out team from the parent client org and leaves its contracts alone", () => {
    const s = setup();
    const [a, b, c] = [hire(s, "Ana Dev"), hire(s, "Boss Dev"), hire(s, "Cid Dev")];
    team(s, "t1", "Client Squad", [a, b]);
    team(s, "t2", "Other Clients", [c]);
    s.offers.push(offer());
    act(s, { t: "takeOffer", id: "test-offer", team: "t1", share: 1 });
    const org: Org = { id: "orgc", name: "Client work", duty: "clients", teams: ["t1", "t2"], scope: "all" };
    s.orgs = [org];
    const contract = s.contracts[0]!;
    expect(act(s, { t: "spinOut", team: "t1", name: "" })).toContain("Client Squad");
    const x = outsourcingSubs(s)[0]!;
    expect(x.name).toBe(`${s.company!.name} Client Squad`.slice(0, 40));
    expect(s.orgs![0].teams).not.toContain("t1");
    expect(s.teams.find((t) => t.id === "t1")!.sub).toBe(x.id);
    expect(contract.sub).toBe(x.id);
    applyOrg(s, s.orgs![0]);
    expect(s.teams.find((t) => t.id === "t1")!.alloc.some((a2) => a2.target.kind === "contract" && a2.target.id === contract.id)).toBe(
      true,
    );
    expect(s.contracts.find((v) => v.id === contract.id)!.sub).toBe(x.id);
  });

  it("chooses the subsidiary location only where the team works or is remote, and uses its country's set-up cost", () => {
    const s = setup();
    const [a, b, c] = [hire(s, "Ana Dev"), hire(s, "Boss Dev"), hire(s, "Cid Dev")];
    team(s, "t1", "Client Squad", [a, b, c]);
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
    b.office = "of1";
    c.mode = "remote";
    c.cc = "EE";
    c.office = "of0";
    const locs = spinLocations(s, "t1");
    expect(locs.map((l) => `${l.cc}:${l.city}`)).toEqual(expect.arrayContaining(["ES:mad", "PT:lis", "EE:tll"]));
    const lis = locs.find((l) => l.key === "PT:lis")!;
    expect(lis).toMatchObject({ officeMembers: 1 });
    expect(locs.find((l) => l.key === "EE:tll")).toMatchObject({ remoteMembers: 1 });
    const plan = spinOutPlan(s, "t1", "PT:lis");
    expect(plan).toMatchObject({ ok: true, cc: "PT", city: "lis", cost: entitySetupCost("PT", s) });
    expect(spinOutPlan(s, "t1", "DE:ber")).toMatchObject({ ok: false });
    const msg = act(s, { t: "spinOut", team: "t1", name: "Lisbon Delivery", place: "PT:lis" });
    expect(msg).toContain("Lisbon Delivery");
    expect(outsourcingSubs(s)[0]).toMatchObject({ cc: "PT", city: "lis" });
  });

  it("runs client work automatically for a spun-out arm and pauses on request", () => {
    const s = setup();
    const [a] = [hire(s, "Ana Dev")];
    team(s, "t1", "Client Squad", [a]);
    act(s, { t: "spinOut", team: "t1", name: "AutoCo" });
    s.day = 1; // Monday: the arm's automatic intake runs on weekdays
    const x = outsourcingSubs(s)[0]!;
    expect(x.auto).toBe(true);
    const o = offer(20_000, 0.5);
    o.id = "auto-offer";
    o.dl = 300;
    s.offers.push(o);
    autoOutsourcingTick(s);
    expect(s.contracts.some((c) => c.sub === x.id && c.client === o.client)).toBe(true);
    expect(s.contracts.find((c) => c.client === o.client)?.auto).toBe(true);
    expect(act(s, { t: "outSubAuto", id: x.id, v: false })).toContain("paused");
    const o2 = offer(20_000, 0.5);
    o2.id = "auto-offer-2";
    o2.client = "Beta LLC";
    o2.dl = 300;
    s.offers.push(o2);
    autoOutsourcingTick(s);
    expect(s.contracts.some((c) => c.client === "Beta LLC")).toBe(false);
  });

  it("reports team utilization, bench cost and contracts ending soon", () => {
    const s = setup();
    const [a, b] = [hire(s, "Ana Dev", "backend", 3000), hire(s, "Boss Dev", "frontend", 4000)];
    team(s, "t1", "Client Squad", [a, b]);
    act(s, { t: "spinOut", team: "t1", name: "BenchCo" });
    const x = outsourcingSubs(s)[0]!;
    let cap = outsourcingCapacity(s, x);
    expect(cap).toMatchObject({ billable: 2, bench: 2, client: 0, project: 0, endingSoon: 0, utilization: null });
    expect(cap.benchCost).toBeCloseTo(outsourcingStats(s, x).monthlyPayroll, 4);
    s.offers.push(offer(20_000, 0.5));
    expect(act(s, { t: "takeOffer", id: "test-offer", team: "t1", share: 1 })).toContain("Contract signed");
    cap = outsourcingCapacity(s, x);
    expect(cap).toMatchObject({ project: 2, bench: 0, benchCost: 0, endingSoon: 1 });
    expect(cap.people.map((v) => v.on)).toEqual(["Acme", "Acme"]);
  });

  it("deletes a subsidiary team while another remains, and refuses the last one", () => {
    const s = setup();
    const [a, b] = [hire(s, "Ana Dev"), hire(s, "Bea Dev")];
    team(s, "t1", "Client Squad", [a]);
    team(s, "t2", "Second Squad", [b]);
    act(s, { t: "spinOut", team: "t1", name: "TwoTeamsCo" });
    const x = outsourcingSubs(s)[0]!;
    expect(act(s, { t: "moveTeamToSub", team: "t2", sub: x.id })).toContain("TwoTeamsCo");
    expect(act(s, { t: "deleteTeam", id: "t1" })).toBe("");
    expect(s.teams.some((t) => t.id === "t1")).toBe(false);
    expect(s.teams.some((t) => t.members.includes(a.id))).toBe(false);
    expect(act(s, { t: "deleteTeam", id: "t2" })).toContain("needs at least one team");
    expect(s.teams.some((t) => t.id === "t2" && t.members.includes(b.id))).toBe(true);
  });

  it("[#356] is sold with its people, teams and work; the parent keeps the invoices already sent", () => {
    const s = setup();
    const founder = s.people.find((p) => p.founder)!,
      crew = [hire(s, "Ana Dev"), hire(s, "Boss Dev"), hire(s, "Cid Dev")],
      kept = hire(s, "Dee Dev");
    team(s, "t1", "Squad One", crew);
    team(s, "t2", "Home team", [kept]);
    act(s, { t: "spinOut", team: "t1", name: "DeliveryCo" });
    const x = outsourcingSubs(s)[0]!;
    s.teams.find((t) => t.id === "t1")!.members.push(founder.id);
    s.day += 400;
    x.revLog = Array.from({ length: 12 }, (_, i) => ({ d: s.day - 30 * i, amt: 25_000 })) as never;
    x.costLog = Array.from({ length: 12 }, (_, i) => ({ d: s.day - 30 * i, amt: 15_000, heads: 3 })) as never;
    s.receivables.push({
      id: "i1",
      client: "Acme",
      title: "Site",
      note: "",
      amt: 5000,
      issued: s.day,
      due: s.day + 10,
      pays: s.day + 10,
      bad: false,
      sub: x.id,
    } as never);
    const price = salePrice(s, x),
      cash = s.cash;
    expect(price).toBeGreaterThan(0);
    expect(act(s, { t: "sellSub", id: x.id })).toContain("DeliveryCo sold");
    expect(s.cash - cash).toBe(price);
    expect(s.people.map((p) => p.id).sort()).toEqual([founder.id, kept.id].sort()); // you never go with it
    expect(s.teams.map((t) => t.id)).not.toContain("t1");
    expect(outsourcingSubs(s)).toHaveLength(0);
    expect(s.receivables.find((r) => r.id === "i1")!.sub).toBeUndefined();
    expect(s.exits!.filter((e) => e.kind === "sold")).toHaveLength(3);
    expect(turnover(s).every((y) => y.left === 0)).toBe(true); // they didn't quit
    expect(toReplace(s)).toHaveLength(0);
    for (let i = 0; i < 40; i++) tick(s); // the game goes on without dangling references
    const back = deserialize(serialize(s));
    expect(back.people.length).toBe(s.people.length);
  });
});
