// [#355] Staff cuts: chosen by a rule, priced by law, and paid for in morale.
import { act, tick } from "../testPlay";
import { beforeEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Person, type RoleId } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { severance } from "./labour";
import {
  hiringFreeze,
  layoffHit,
  layoffMorale,
  layoffOrder,
  layoffPlan,
  layoffQuitRate,
  layoffQuitRisk,
  layoffRule,
  suggestLayoff,
} from "./layoffs";
import { delegatedAsks } from "./leadership";
import { toReplace } from "./exits";
import { cashPace } from "./runway";
import { hrRetention } from "./hr";
import { quitHazard } from "./people";

let s: GameState;
let n = 0;
function hire(role: RoleId = "backend", x: Partial<Person> = {}) {
  const p = makePerson(s, { name: `Pat${n++} Doe`, cc: "ES", sk: [60, 60, 65, 65], techs: ["PHP"], trait: "Calm" }, role, 2500);
  Object.assign(p, { hired: s.day - 800, eng: "employee", office: "of0", mode: "onsite", morale: 75, level: 2, salary: 2500, ...x });
  s.people.push(p);
  return p;
}
const staff = () => s.people.filter((p) => !p.founder);
/** three closed months of client income, so the company loses money without being hopeless */
const income = (amt: number) => {
  s.monthly = [1, 2, 3].map((i) => ({
    label: `M${i}`,
    rev: amt,
    cost: 0,
    cash: 0,
    heads: 9,
    books: { rev: { "Client work|Invoices": amt }, exp: {}, fin: 0, capex: 0, days: 30 },
  })) as never;
};
const mean = () => staff().reduce((a, p) => a + p.morale, 0) / staff().length;
beforeEach(() => {
  n = 0;
  s = newGame(11, "mad", "Cutco", 2012);
  s.savings += 3000;
  registerNow(s, "Cutco", "llc");
  s.bank = true;
  s.cash = 120_000;
  s.offices = [
    {
      id: "of0",
      city: "mad",
      kind: "office",
      name: "HQ",
      m2: 600,
      desks: 60,
      cond: 70,
      own: false,
      rent: 3000,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ] as never;
  s.hq = "of0";
  s.people[0].office = "of0";
});

describe("[#355] the plan", () => {
  it("lengthens the money, and never picks you, a chief or the only person in a role first", () => {
    for (let i = 0; i < 11; i++) hire();
    const only = hire("designer"),
      cto = hire("backend", { track: "mgr", level: 7, lead: 70 });
    s.cash = 90_000;
    income(30_000);
    const order = layoffOrder(s);
    expect(order.map((p) => p.id)).not.toContain(cto.id);
    expect(order.some((p) => p.founder)).toBe(false);
    expect(order.at(-1)!.id).toBe(only.id);
    const ids = suggestLayoff(s),
      plan = layoffPlan(s, ids);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.length).toBeLessThanOrEqual(Math.floor(order.length / 2));
    expect(plan.after).toBeGreaterThanOrEqual(cashPace(s).months + 3);
    expect(plan.cost).toBeGreaterThan(0);
    expect(plan.quits).toBeGreaterThan(0);
    expect(plan.output).toBeLessThan(1);
  });
  it("suggests nobody when a cut buys under three months", () => {
    for (let i = 0; i < 12; i++) hire("backend", { hired: s.day - 365 * 12 });
    s.cash = 45_000;
    expect(suggestLayoff(s)).toEqual([]);
    const all = layoffOrder(s)
      .slice(0, 6)
      .map((p) => p.id);
    expect(layoffPlan(s, all).after).toBeLessThan(cashPace(s).months);
  });
  it("Spain prices a dismissal for economic reasons below an unfair one", () => {
    const p = hire("backend", { hired: s.day - 365 * 6 });
    expect(severance(s, p, false, true).amt).toBeLessThan(severance(s, p, false).amt);
  });
});

describe("[#355] what it does", () => {
  it("shakes everyone who stays, at once and for a year; a second round adds to it; care softens it", () => {
    for (let i = 0; i < 9; i++) hire();
    const twin = deserialize(serialize(s)),
      ids = layoffOrder(s)
        .slice(0, 3)
        .map((p) => p.id),
      cash = s.cash,
      cost = layoffPlan(s, ids).cost,
      before = mean();
    act(s, { t: "layoff", ids });
    act(twin, { t: "layoff", ids, care: true });
    expect(staff()).toHaveLength(6);
    expect(cash - s.cash).toBeCloseTo(cost, -1);
    expect(before - mean()).toBeGreaterThan(15); // a third of the company gone
    const kind = twin.people.filter((p) => !p.founder);
    expect(kind.reduce((a, p) => a + p.morale, 0) / kind.length).toBeGreaterThan(mean());
    expect(layoffMorale(twin)).toBeGreaterThan(layoffMorale(s));
    const first = layoffMorale(s);
    expect(first).toBeCloseTo(-layoffHit(3 / 9), 5);
    s.day += 180;
    expect(layoffMorale(s)).toBeGreaterThan(first);
    act(s, { t: "layoff", ids: [layoffOrder(s)[0].id] });
    expect(layoffMorale(s)).toBeLessThan(-layoffHit(1 / 6));
    s.day += 400;
    expect(layoffMorale(s)).toBeCloseTo(0, 9);
  });
  it("doesn't hire the same jobs back", () => {
    for (let i = 0; i < 6; i++) hire();
    s.jobs.push({
      id: "j1",
      role: "backend",
      lvl: 2,
      sal: 3000,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      posted: s.day,
      apps: [],
    } as never);
    act(s, { t: "layoff", ids: [layoffOrder(s)[0].id] });
    expect(s.jobs).toHaveLength(0);
    expect(toReplace(s)).toHaveLength(0);
    expect(hiringFreeze(s)).toBe(true);
    s.delegate.headcount = true;
    s.cash = 5_000_000;
    expect(delegatedAsks(s)).toEqual([]);
    s.day += 91;
    expect(hiringFreeze(s)).toBe(false);
  });
});

describe("[#361] published downsizing turnover", () => {
  it("extra quits match Trevor & Nyberg's reported rates, and care softens them", () => {
    for (const [share, rate] of [
      [0.005, 0.026],
      [0.02, 0.037],
      [0.05, 0.045],
      [0.1, 0.051],
    ] as const) {
      expect(layoffQuitRate(share)).toBeCloseTo(rate, 3);
      expect(1 - Math.pow(1 - layoffQuitRisk(0, layoffQuitRate(share)), 12)).toBeCloseTo(layoffQuitRate(share), 10);
      const base = 0.02;
      expect(1 - Math.pow(1 - layoffQuitRisk(base, layoffQuitRate(share)), 12) - (1 - Math.pow(1 - base, 12))).toBeCloseTo(
        layoffQuitRate(share),
        10,
      );
    }
    expect(layoffQuitRate(0.05, true)).toBeCloseTo(layoffQuitRate(0.05) * 0.67, 10);
    expect(layoffQuitRate(0)).toBe(0);
  });
  it("a cut adds the published monthly hazard without counting the morale hit twice, and the plan forecasts it", () => {
    for (let i = 0; i < 198; i++) hire("backend");
    const of = staff().length,
      id = staff().at(-1)!.id,
      share = 1 / of,
      stay = staff().find((p) => p.id !== id)!,
      h0 = quitHazard(s, stay),
      ret = hrRetention(s),
      plan = layoffPlan(s, [id]),
      h1Want = layoffQuitRisk(h0, layoffQuitRate(share));
    const six = (h: number) => 1 - Math.pow(1 - h, 6);
    expect(ret).toBe(1);
    expect(plan.quits).toBeCloseTo((of - 1) * (six(h1Want) - six(h0)), 6);
    act(s, { t: "layoff", ids: [id] });
    const p = staff().find((x) => x.id === stay.id)!,
      h1 = quitHazard(s, p);
    expect(h1).toBeCloseTo(h1Want, 10);
    expect(1 - Math.pow(1 - h1, 12) - (1 - Math.pow(1 - h0, 12))).toBeCloseTo(layoffQuitRate(share), 10);
  });
  it("loads an old save without cut tracking and stores it on the next day", () => {
    for (let i = 0; i < 9; i++) hire("backend");
    act(s, { t: "layoff", ids: [staff().at(-1)!.id] });
    const raw = JSON.parse(serialize(s));
    for (const p of raw.people) delete p.cut;
    const old = deserialize(JSON.stringify(raw));
    const p = old.people.find((x) => !x.founder)!;
    expect(p.cut).toBeUndefined();
    expect(Number.isFinite(quitHazard(old, p))).toBe(true);
    tick(old);
    expect(Number.isFinite(old.people.find((x) => x.id === p.id)!.cut)).toBe(true);
  });
});

describe("[#355] the law", () => {
  it("ten people in a Spanish company under 100 wait 30 days; nine don't; calling it off keeps everyone", () => {
    for (let i = 0; i < 30; i++) hire();
    s.cash = 900_000;
    const o = layoffOrder(s);
    expect(layoffRule(s, o.slice(0, 9))).toBeNull();
    expect(layoffRule(s, o.slice(0, 10))).toMatchObject({ cc: "ES", n: 10, days: 30 });
    const ids = o.slice(0, 10).map((p) => p.id);
    act(s, { t: "layoff", ids });
    expect(staff()).toHaveLength(30);
    expect(layoffMorale(s)).toBeLessThan(0);
    const other = deserialize(serialize(s));
    act(other, { t: "layoffCancel" });
    expect(other.layoffNotice).toBeUndefined();
    for (let i = 0; i < 31; i++) tick(s);
    expect(s.people.some((p) => ids.includes(p.id))).toBe(false);
    expect(s.layoffNotice).toBeUndefined();
    expect(s.layoffs).toHaveLength(1);
  });
  it("counts the last 90 days, so splitting a cut in two doesn't avoid it", () => {
    for (let i = 0; i < 30; i++) hire();
    s.cash = 900_000;
    act(s, {
      t: "layoff",
      ids: layoffOrder(s)
        .slice(0, 6)
        .map((p) => p.id),
    });
    expect(staff()).toHaveLength(24);
    expect(layoffRule(s, layoffOrder(s).slice(0, 4))).toMatchObject({ n: 10, staff: 30 });
  });
});

describe("[#355] who raises it", () => {
  it("the CFO brings it when the money is short, and nobody leaves until you decide", () => {
    for (let i = 0; i < 10; i++) hire();
    hire("accountant", { track: "mgr", level: 7, lead: 70 });
    s.delegate.headcount = true;
    s.cash = 60_000;
    income(30_000);
    s.exec = { q: "", day: 0, props: [], picked: [], held: false, hist: [], delegate: true };
    let asked = false;
    for (let i = 0; i < 40 && !asked; i++) {
      tick(s);
      asked = s.feed.some((f) => f.titleMsg?.key === "{{v0}}: we need to talk about staff cuts");
    }
    expect(asked).toBe(true);
    expect(s.exits?.some((e) => e.kind === "let go") ?? false).toBe(false);
    expect(s.layoffs ?? []).toHaveLength(0);
  });
});
