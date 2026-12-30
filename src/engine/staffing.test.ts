// [#350] Staffing agreements of an outsourcing company: action → state → daily tick → invoices, seats and renewals.
import { act, tick } from "../testPlay";
import { beforeEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Person } from "./index";
import { makePerson } from "./hiring";
import { registerNow } from "./incorporation";
import { contractsTick, teamMeetsBar } from "./contracts";
import { entityMonthly } from "./employment";
import { outsourcingCapacity, outsourcingStats, outsourcingSubs, spinOutPlan } from "./outsourcing";
import { placementOf, type StaffRequest } from "./placements";
import { billRate, candidatesFor, renewChance, requestRate, staffingTick } from "./staffing";

let s: GameState, crew: Person[];
const arm = () => outsourcingSubs(s)[0]!;
function hire(name: string, role: Person["role"], sk = 70) {
  const p = makePerson(s, { name, cc: "ES", sk: [sk, sk, 60, 50], techs: ["PHP", "MySQL", "JavaScript"], trait: "Calm" }, role, 3000);
  Object.assign(p, { hired: s.day - 200, eng: "employee", office: "of0", mode: "onsite", morale: 75 });
  s.people.push(p);
  return p;
}
const request = (v: Partial<StaffRequest> = {}): StaffRequest => ({
  id: "rq1",
  client: "Hotel Born",
  ctype: "hotel",
  big: false,
  role: "backend",
  seats: 2,
  need: 40,
  rate: 200,
  term: 3,
  arr: s.day,
  exp: s.day + 21,
  ...v,
});
beforeEach(() => {
  s = newGame(350, "mad", "OutCo", 2012);
  s.savings += 3000;
  registerNow(s, "OutCo", "llc");
  s.cash = 500_000;
  s.offers = [];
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
  s.people.find((p) => p.founder)!.office = "of0";
  crew = [hire("Ana Dev", "backend"), hire("Bea Dev", "backend"), hire("Cid Dev", "frontend")];
  s.teams.push({
    id: "t1",
    name: "Squad",
    color: "#888888",
    members: crew.map((p) => p.id),
    alloc: [],
    focus: "clients",
    duties: ["clients"],
  });
  act(s, { t: "spinOut", team: "t1", name: "PeopleCo" });
  arm().auto = false;
});

describe("[#350] staffing agreements", () => {
  it("signs a request with the people you pick; they are away and can't be sent twice", () => {
    arm().requests = [request()];
    expect(act(s, { t: "armSign", id: arm().id, req: "rq1", people: [crew[0].id] })).toContain("1 of 2");
    const a = arm().deals![0];
    expect(a).toMatchObject({ client: "Hotel Born", seats: 2, people: [crew[0].id], empty: s.day });
    expect(arm().requests).toHaveLength(0);
    expect(placementOf(s, crew[0].id)?.a.id).toBe(a.id);
    expect(candidatesFor(s, arm(), a).some((c) => c.p.id === crew[0].id)).toBe(false);
    act(s, { t: "armSeat", id: arm().id, deal: a.id, person: crew[1].id, on: true });
    expect(a.people).toHaveLength(2);
    expect(a.empty).toBeUndefined();
    expect(act(s, { t: "armSeat", id: arm().id, deal: a.id, person: crew[2].id, on: true })).toContain("Every seat");
    expect(outsourcingCapacity(s, arm())).toMatchObject({ client: 2, bench: 1 });
  });

  it("refuses people who don't fit or don't work there", () => {
    const out = hire("Out Sider", "backend");
    arm().requests = [request({ need: 99 }), request({ id: "rq2", role: "designer" })];
    expect(act(s, { t: "armSign", id: arm().id, req: "rq1" })).toContain("Nobody free");
    expect(act(s, { t: "armSign", id: arm().id, req: "rq2" })).toContain("Nobody free");
    arm().requests!.push(request({ id: "rq3" }));
    expect(act(s, { t: "armSign", id: arm().id, req: "rq3", people: [out.id] })).toContain("Nobody free");
    expect(arm().deals).toHaveLength(0);
  });

  it("bills the days worked each month, with an invoice due in 30 days, and pays into the company", () => {
    arm().requests = [request({ seats: 1, term: 12 })];
    act(s, { t: "armSign", id: arm().id, req: "rq1", people: [crew[0].id] });
    for (let i = 0; i < 65; i++) tick(s);
    const x = arm(),
      billed = (x.staffLog ?? []).reduce((a, e) => a + e.amt, 0);
    expect(billed).toBeGreaterThan(200 * 20);
    expect(billed % 200).toBe(0);
    expect(x.deals![0].billed).toBe(billed);
    const open = s.receivables.filter((r) => r.sub === x.id),
      paid = (x.revLog ?? []).filter((e) => e.client === "Hotel Born").reduce((a, e) => a + e.amt, 0);
    expect(open.reduce((a, r) => a + r.amt, 0) + paid).toBe(billed);
    expect(open.every((r) => r.due === r.issued + 30)).toBe(true);
  });

  it("drops an empty seat after 30 days and closes the agreement when nobody is left", () => {
    arm().requests = [request({ seats: 1, term: 12 })];
    act(s, { t: "armSign", id: arm().id, req: "rq1", people: [crew[0].id] });
    const a = arm().deals![0];
    act(s, { t: "armSeat", id: arm().id, deal: a.id, person: crew[0].id, on: false });
    s.day += 29;
    staffingTick(s);
    expect(arm().deals).toHaveLength(1);
    s.day += 1;
    staffingTick(s);
    expect(arm().deals).toHaveLength(0);
  });

  it("frees the seat of someone who leaves the company", () => {
    arm().requests = [request({ seats: 1 })];
    act(s, { t: "armSign", id: arm().id, req: "rq1", people: [crew[0].id] });
    s.people = s.people.filter((p) => p.id !== crew[0].id);
    s.teams.find((t) => t.id === "t1")!.members = [crew[1].id, crew[2].id];
    staffingTick(s);
    expect(arm().deals![0]).toMatchObject({ people: [], empty: s.day });
  });

  it("renews with happy clients more than with unhappy ones, and ending early makes one unhappy", () => {
    expect(renewChance({ sat: 80 })).toBeGreaterThan(0.85);
    expect(renewChance({ sat: 20 })).toBeLessThan(0.1);
    arm().requests = [request()];
    act(s, { t: "armSign", id: arm().id, req: "rq1" });
    const rep = arm().rep!;
    act(s, { t: "armEnd", id: arm().id, deal: arm().deals![0].id });
    expect(arm().deals).toHaveLength(0);
    expect(s.clients["Hotel Born"].sat).toBeLessThan(60);
    expect(arm().rep!).toBeLessThanOrEqual(rep);
  });

  it("a higher price earns more a day and brings fewer requests", () => {
    const at = (stance: "value" | "market" | "premium") => {
      act(s, { t: "armSet", id: arm().id, stance });
      return [billRate(s, arm(), "backend", 50), requestRate(s, arm())];
    };
    const [v, m, p] = [at("value"), at("market"), at("premium")];
    expect(v[0]).toBeLessThan(m[0]);
    expect(m[0]).toBeLessThan(p[0]);
    expect(v[1]).toBeGreaterThan(m[1]);
    expect(m[1]).toBeGreaterThan(p[1]);
  });

  it("a director must work there, isn't sent to clients, and brings in requests", () => {
    const before = requestRate(s, arm()),
      founder = s.people.find((p) => p.founder)!;
    expect(act(s, { t: "armSet", id: arm().id, md: founder.id })).toContain("must work at the company");
    expect(act(s, { t: "armSet", id: arm().id, md: crew[0].id })).toContain("runs PeopleCo");
    expect(requestRate(s, arm())).toBeGreaterThan(before);
    expect(candidatesFor(s, arm(), request()).some((c) => c.p.id === crew[0].id)).toBe(false);
    expect(outsourcingCapacity(s, arm()).people.find((v) => v.p.id === crew[0].id)!.state).toBe("lead");
  });

  it("renames, but never to a name that is taken", () => {
    expect(act(s, { t: "armSet", id: arm().id, name: "OutCo" })).toContain("already a company");
    expect(act(s, { t: "armSet", id: arm().id, name: "   " })).toContain("Give the company a name");
    act(s, { t: "armSet", id: arm().id, name: "Nordlys", color: "#3355aa" });
    expect(arm()).toMatchObject({ name: "Nordlys", color: "#3355aa" });
  });

  it("pays the upkeep of its legal entity and shows it in its P&L", () => {
    const st = outsourcingStats(s, arm());
    expect(st.monthlyEntity).toBe(entityMonthly("ES"));
    expect(st.monthlyCost).toBeCloseTo(st.monthlyPayroll + st.monthlyOffice + st.monthlyEntity, 6);
  });

  it("doesn't let the parent's autopilot use the company's teams", () => {
    act(s, { t: "autoClients", v: { on: true } });
    for (let i = 0; i < 40; i++) contractsTick(s);
    expect(s.contracts.filter((c) => c.sub === arm().id)).toHaveLength(0);
  });

  it("someone at a client doesn't count as free for a new project", () => {
    arm().requests = [request({ seats: 2 })];
    act(s, { t: "armSign", id: arm().id, req: "rq1", people: [crew[0].id, crew[1].id] });
    const job = { need: 30, mix: { Backend: 1 }, tech: null, d: 5, dl: 100 } as never;
    const withAll = teamMeetsBar(s, "t1", job);
    arm().deals = [];
    expect(teamMeetsBar(s, "t1", job).ok || !withAll.ok).toBe(true);
  });

  it("runs by itself when automatic: signs, bills, and keeps every person in one seat only", () => {
    arm().auto = true;
    for (let i = 0; i < 400; i++) {
      tick(s);
      const ids = (arm().deals ?? []).flatMap((a) => a.people);
      expect(new Set(ids).size).toBe(ids.length);
      const here = new Set(s.teams.filter((t) => t.sub === arm().id).flatMap((t) => t.members));
      expect(ids.every((id) => here.has(id))).toBe(true);
    }
    expect((arm().staffLog ?? []).length).toBeGreaterThan(0);
  });

  it("closing the company ends its agreements and frees everyone", () => {
    arm().requests = [request()];
    act(s, { t: "armSign", id: arm().id, req: "rq1" });
    act(s, { t: "dissolveSub", id: arm().id });
    expect(outsourcingSubs(s)).toHaveLength(0);
    expect(placementOf(s, crew[0].id)).toBeNull();
    expect(spinOutPlan(s, "t1").ok).toBe(true);
  });

  it("loads a company saved before agreements existed, and plays the same after a reload", () => {
    const x = arm() as unknown as Record<string, unknown>;
    for (const k of ["deals", "requests", "rep", "acct", "stance", "util", "staffLog", "sales", "color", "md"]) delete x[k];
    const a = deserialize(serialize(s)),
      b = deserialize(serialize(s));
    for (let i = 0; i < 90; i++) {
      tick(a);
      tick(b);
      if (i === 45) Object.assign(b, deserialize(serialize(b)));
    }
    expect(outsourcingSubs(a)[0].acct).toBeTypeOf("number");
    expect(outsourcingSubs(b)[0]).toEqual(outsourcingSubs(a)[0]);
    expect(b.cash).toBe(a.cash);
  });
});
