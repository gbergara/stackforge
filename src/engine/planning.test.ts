// [#352] Strategy, advisor, chiefs' goals and the quarter's plan work as one system.
import { act, tick, adoptAdvisorGoal, setFocus } from "../testPlay";
import { plain } from "../i18n/messages";
import { beforeEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Person, type RoleId } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import { advisorReport } from "./advisor";
import { focusOptions, proposals, strategyOf, type Okr } from "./exec";
import { cantAfford, goalPace, goalSolves, planCoverage, planSize, problems, recommended, seatWorries } from "./planning";
import { canAfford, cashPace, runway } from "./runway";
import { projectDashboard } from "./projection";
import { runwayMonths } from "./board";
import { burn, mrr } from "./ledger";

let s: GameState;
function hire(role: RoleId, x: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P${s.people.length} ${role}`, cc: "ES", sk: [60, 60, 65, 65], techs: ["PHP"], trait: "Calm" },
    role,
    2300,
  );
  Object.assign(p, { hired: s.day - 200, eng: "employee", morale: 70, level: 2, ...x });
  s.people.push(p);
  return p;
}
const chief = (role: RoleId, lead = 70) => hire(role, { track: "mgr", level: 7, lead, salary: 5500 });
const kinds = (a: Okr[]) => a.map((o) => o.kind);
beforeEach(() => {
  s = newGame(5, "mad", "Boardco", 2005);
  s.savings += 3000;
  registerNow(s, "Boardco", "llc");
  s.cash = 2_000_000;
  s.day += 5;
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  Object.assign(p, { stage: "live", launchDay: s.day - 200, users: 9000, paying: 450, mrr: 9000, tasks: null, bugs: 34, debt: 20 });
});

describe("[#352] one runway", () => {
  it("the top bar, the advisor, the board and the goals read the same number, with client work and loans in it", () => {
    chief("accountant");
    s.cash = 60_000;
    s.monthly = [1, 2, 3].map((i) => ({
      label: `M${i}`,
      rev: 6000,
      cost: 0,
      cash: 0,
      heads: 2,
      books: { rev: { "Client work|Invoices": 6000, "Asset sales|Old Co": 90_000 }, exp: {}, fin: 0, capex: 0, days: 30 },
    })) as never;
    s.loans = [
      {
        id: "l1",
        lid: "b",
        kind: "biz",
        P: 10_000,
        term: 12,
        grace: 0,
        start: 0,
        missed: 0,
        pmt: 1000,
        left: 10,
        apr: 8,
        lender: "Bank",
        bal: 9000,
      } as never,
    ];
    const pace = cashPace(s);
    expect(pace.earned).toBe(6000); // not the asset sale
    expect(pace.net).toBeCloseTo(mrr(s) + 6000 - burn(s) - 1000, 5);
    s.people[0].salary += 20_000; // a cost shows at once
    const m = runway(s);
    expect(m).toBeLessThan(6);
    expect(advisorReport(s).metrics.runway).toBe(m);
    expect(runwayMonths(s)).toBeCloseTo(m, 9);
    expect(projectDashboard(s).runway).toBe(Math.round(m * 10) / 10);
    expect(proposals(s).find((o) => o.kind === "runway")?.base).toBe(m);
    expect(canAfford(s, 1000)).toBe(false);
  });
});

describe("[#352] the plan answers the problems", () => {
  const broke = () => {
    s.cash = 23_000;
    chief("marketer");
    chief("accountant", 0); // the weakest CFO there is
    chief("pm");
  };
  it("a company with little money gets a plan about money, whatever the CFO's skill and quarter", () => {
    broke();
    for (let q = 0; q < 12; q++) {
      s.day += 91;
      const props = proposals(s),
        plan = recommended(s, props, strategyOf(s));
      expect(plan.length).toBeLessThanOrEqual(3);
      expect(plan.some((o) => goalSolves(o, "runway", advisorReport(s)))).toBe(true);
      expect(plan.some((o) => cantAfford(s, o))).toBe(false);
      expect(kinds(plan)).not.toContain("heads");
    }
  });
  it("the plan says how much money is missing, stops hiring, and names the round it can raise", () => {
    broke();
    const steps = proposals(s).find((o) => o.kind === "runway")!.steps!;
    expect(plain(steps.find((x) => x.key === "nav:costgap")?.l)).toMatch(/^Find €[\d,]+ a month: about \d+ salaries/);
    for (const o of proposals(s).filter((x) => ["rev", "mrr", "runway", "profit", "users"].includes(x.kind)))
      expect([o.kind, (o.steps ?? []).filter((x) => (x.act as { t?: string })?.t === "postJob").length]).toEqual([o.kind, 0]);
  });
  it("the focus is survival when money is short, ahead of any opportunity", () => {
    broke();
    expect(focusOptions(s)[0].focus).toBe("survive");
    expect(focusOptions(s).map((x) => x.focus)).not.toContain("enter");
  });
  it("isn't padded: every goal earns its place, and the same aim isn't picked twice", () => {
    chief("backend");
    chief("accountant");
    const props = proposals(s),
      plan = recommended(s, props, strategyOf(s)),
      k = new Set(kinds(plan));
    expect(plan.length).toBeGreaterThan(1);
    expect(new Set(plan.map((o) => `${o.kind}${o.pid}`)).size).toBe(plan.length);
    expect(k.has("bugs")).toBe(true); // 34 bugs is what the numbers call for
    expect(recommended(s, props.slice(0, 1), undefined)).toHaveLength(1);
  });
  it("the strategist brings what no chief covers, once", () => {
    chief("backend");
    hire("cso", { track: "mgr", level: 7, sk: [60, 60, 99, 99] });
    s.products[0].debt = 90;
    const props = proposals(s),
      r = advisorReport(s),
      adv = props.filter((o) => o.kind === "advisor");
    expect(adv).toHaveLength(1);
    expect(adv[0].seat).toBe("CSO");
    const others = props.filter((o) => o.kind !== "advisor");
    for (const f of problems(r))
      if (goalSolves(adv[0], f.id, r)) expect([f.id, others.some((o) => goalSolves(o, f.id, r))]).toEqual([f.id, false]);
    expect(planCoverage(props, r).find((x) => x.f.id === `debt-${s.products[0].id}`)?.by?.id).toBe(adv[0].id);
    expect(seatWorries(r).get("eng")).toBeDefined();
  });
  it("carries three goals after two weak quarters", () => {
    chief("accountant");
    expect(planSize(s)).toBe(5);
    act(s, { t: "execMeet" });
    s.exec!.hist = [0.2, 0.4].map((avg, i) => ({ q: `Q${i}`, okrs: [], avg }));
    expect(planSize(s)).toBe(3);
  });
});

describe("[#352] the meeting", () => {
  it("you choose the focus until the plan is approved; a hired CEO chooses it otherwise", () => {
    chief("accountant");
    expect(act(s, { t: "execMeet" })).toBe("");
    const opts = focusOptions(s);
    expect(opts.length).toBeGreaterThan(1);
    expect(s.exec!.strategy?.focus).toBe(opts[0].focus);
    expect(act(s, { t: "execFocus", focus: opts[1].focus })).toBe("");
    expect(s.exec!.strategy?.focus).toBe(opts[1].focus);
    expect(deserialize(serialize(s)).exec?.strategy?.focus).toBe(opts[1].focus);
    act(s, { t: "execPick", ids: recommended(s, s.exec!.props).map((o) => o.id) });
    expect(act(s, { t: "execFocus", focus: opts[0].focus })).toMatch(/next meeting/);
    hire("ceo", { level: 7 });
    s.exec!.held = false;
    expect(setFocus(s, opts[0].focus)).toMatch(/is the CEO/);
  });
  it("calling a meeting keeps the CEO's strategy and lets a CEO you trust run it", () => {
    hire("ceo", { level: 7, sk: [50, 50, 100, 100] });
    chief("backend");
    s.exec = { q: "2004 Q4", day: 0, props: [], picked: [], held: false, hist: [], delegate: true };
    expect(act(s, { t: "execMeet" })).toBe("");
    expect(s.exec!.strategy).toBeDefined();
    expect(s.exec!.delegate).toBe(true);
    expect(s.exec!.held).toBe(true);
  });
  it("chiefs left out two quarters running lose morale, and one quarter doesn't matter", () => {
    const cmo = chief("marketer"),
      cfo = chief("accountant");
    const run = () => {
      act(s, { t: "execMeet" });
      const mine = s.exec!.props.filter((o) => o.who === cfo.id).slice(0, 1);
      act(s, { t: "execPick", ids: mine.map((o) => o.id) });
      const q = s.exec!.q;
      cmo.morale = 70;
      let guard = 0;
      while (s.exec!.q === q && guard++ < 100) {
        cmo.morale = 70;
        s.cash = 2_000_000;
        tick(s);
      }
    };
    run();
    expect(s.exec!.hist[0].skipped).toContain(cmo.id);
    expect(s.exec!.hist[0].skipped).not.toContain(cfo.id);
    expect(s.feed.some((f) => /left out again/.test(f.title))).toBe(false);
    run();
    expect(s.feed.some((f) => /left out again: .*CMO/.test(f.title))).toBe(true);
    expect(cmo.morale).toBeLessThan(68.5);
  });
  it("chiefs don't open posts the company can't pay for, and say so", () => {
    chief("marketer", 100);
    const cto = chief("backend", 100);
    act(s, { t: "execMeet" });
    const step = {
      id: "st",
      l: "Hire",
      why: "",
      key: "job:ops:0",
      act: { t: "postJob", role: "ops", lvl: 2, sal: 2500, remote: "hybrid", lang: "", chan: "board", team: "auto::0" },
    } as never;
    const goal = {
      id: "g",
      who: cto.id,
      seat: "CTO",
      title: "Cover",
      why: "",
      kind: "cover",
      base: 0,
      target: 1,
      dir: 1,
      steps: [step],
    } as Okr;
    s.exec!.props = [goal];
    s.exec!.picked = ["g"];
    s.exec!.held = true;
    s.cash = 25_000;
    s.bank = true;
    for (let i = 0; i < 35 && !goal.steps![0].hold; i++) tick(s);
    expect(plain(s.exec!.props[0].steps![0].hold)).toMatch(/less than 6 months/);
    expect(s.jobs).toHaveLength(0);
  });
  it("due diligence on one company isn't done because you bought another", async () => {
    const { stepDone } = await import("./exec");
    s.subs = [{ id: "x", name: "Old", since: 0, rev: 1, margin: 0, heads: 1 } as never];
    expect(stepDone(s, { id: "a", l: "", why: "", key: "dd:deal9" })).toBe(false);
  });
  it("tells a goal on pace from one that is behind", () => {
    chief("marketer");
    act(s, { t: "execMeet" });
    const o = s.exec!.props.find((x) => x.kind === "users")!;
    act(s, { t: "execPick", ids: [o.id] });
    expect(goalPace(s, o).k).toBe("early");
    s.day += 45;
    s.products[0].users = o.base;
    expect(goalPace(s, o).k).toBe("behind");
    s.products[0].users = o.base + (o.target - o.base) * 0.5;
    expect(goalPace(s, o).k).toBe("ok");
    s.products[0].users = o.target;
    expect(goalPace(s, o).k).toBe("done");
  });
  it("the advisor's button still puts everything urgent into the plan", () => {
    chief("backend");
    expect(adoptAdvisorGoal(s)).toMatch(/added/);
    expect(s.exec!.props.some((o) => o.kind === "advisor")).toBe(true);
  });
});

describe("[#353] loading a save", () => {
  it("leaves the quarter's goals and their steps as they were", () => {
    chief("ceo");
    chief("accountant");
    for (let i = 0; i < 6; i++) hire("backend");
    s.cash = 6_000_000;
    act(s, { t: "execMeet" });
    const heads = s.exec!.props.find((o) => o.kind === "heads")!;
    expect(heads.steps?.some((x) => x.key.startsWith("jobs:"))).toBe(true);
    // the company moves on after the meeting, so a plan rebuilt on loading would come out different
    s.day += 40;
    for (let i = 0; i < 4; i++) hire("support");
    s.products[0].users = 40_000;
    const before = JSON.parse(JSON.stringify(s.exec!.props));
    expect(JSON.parse(JSON.stringify(deserialize(serialize(s)).exec!.props))).toEqual(before);
  });
  it("changes nothing at all: the whole company is the same after loading", () => {
    chief("ceo");
    chief("accountant");
    for (let i = 0; i < 6; i++) hire("backend");
    for (let i = 0; i < 45; i++) {
      tick(s);
      s.people[1].sk[0] += 0.1; // someone learnt something after the day's start
      const now = JSON.parse(JSON.stringify(s));
      expect(JSON.parse(JSON.stringify(deserialize(serialize(s))))).toEqual(now);
    }
  });
});
