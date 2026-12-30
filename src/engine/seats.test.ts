// [#272] Audit every C-level seat: real effects, reachable goals, visible facts. [#269] CPO and product org.
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Person, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import * as X from "./exec";
import * as O from "./orgs";
import * as W from "./work";
import { dutyOfRole, newTeamNeed, teamForRole } from "./leadership";
import { discoveryTick } from "./discovery";
import { seatStatus } from "./seatStatus";
import { legalCov, riskOf } from "./employment";
import { financeTier, advice } from "./forecast";
import { hrCov, hrRetention, deptCap } from "./hr";
import { salesLead } from "./contracts";
import { advisor } from "./advice";
import { secLevel } from "./privacy";
import { execNotes, quarterReport, quarters } from "./allhands";
import type { Feature, Product } from "./types";

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
const SK: Sk = [60, 60, 60, 60];

function setup(seed = 272) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 2_500_000;
  act(s, { t: "bank" });
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    {
      name: `P${s.people.length} ${role}`,
      cc: "ES",
      sk: SK,
      techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"],
      trait: "Calm",
    },
    role,
    4000,
  );
  Object.assign(p, { hired: s.day - 200, ...extra });
  s.people.push(p);
  return p;
}
function liveProduct(s: GameState, users = 5000) {
  const p = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    stack: STACK,
    features: ["Invoicing"],
  });
  p.stage = "live";
  p.launchDay = s.day - 100;
  p.users = users;
  p.paying = Math.round(users * 0.05);
  p.tasks = null;
  p.bugs = 0;
  p.debt = 0;
  p.features = p.features.map((f) => ({ ...f, status: "done" as const }));
  return p;
}
function addIdea(p: Product, name = "Reports", votes = 50): Feature {
  const f: Feature = { id: `ft-${p.features.length}`, name, status: "todo", origin: "category", votes };
  p.features.push(f);
  return f;
}
function onProduct(s: GameState, p: Product, p2: Person) {
  const t = s.teams[0];
  t.members.push(p2.id);
  t.alloc = [{ target: { kind: "product", id: p.id }, share: 1 }];
  p2.hours = 8;
}
function openSeatProposal(make: () => GameState, seat: string, kind?: string) {
  const s = make();
  for (let i = 0; i < 8; i++) {
    const props = X.proposals(s);
    if (props.some((o) => o.seat === seat && (!kind || o.kind === kind))) return { s, ok: true };
    s.day += 91;
  }
  return { s, ok: false };
}

describe("[#272] C-level seats have real, visible effects", () => {
  it("CEO: management boost lifts delivery and GTM output, sets strategy and covers missing seats", () => {
    const s = setup(100);
    const p = liveProduct(s);
    const dev = hire(s, "backend");
    onProduct(s, p, dev);
    const mkt = hire(s, "marketer");
    s.teams[0].members.push(mkt.id);
    mkt.hours = 8;
    const beforeRate = W.rate(s, dev, 80);
    const ceo = hire(s, "ceo", { sk: [10, 10, 80, 80] as Sk, lead: 80, level: 3, track: "ic" });
    X.ceoArrives(s);
    expect(X.mgmtBoost(s)).toBeGreaterThan(1.0);
    act(s, { t: "execPick", ids: s.exec!.props.slice(0, 3).map((o) => o.id) } as never);
    expect(X.mgmtBoost(s)).toBeCloseTo(1 + 0.06 * 0.8, 6);
    expect(W.rate(s, dev, 80)).toBeCloseTo(beforeRate * X.mgmtBoost(s), 6);
    expect(seatStatus(s, "exec").boostPct).toBeCloseTo(4.8, 1);
    expect(seatStatus(s, "exec").facts.find((f) => f.k === "staff")?.v).toBeGreaterThan(0);
    // the CEO covers a seat nobody holds, including legal
    const r = openSeatProposal(
      () => {
        const c = setup(101);
        const pr = liveProduct(c);
        addIdea(pr);
        const ceo2 = hire(c, "ceo", { sk: [10, 10, 100, 100] as Sk, lead: 100 });
        X.ceoArrives(c);
        void ceo2;
        return c;
      },
      "CEO",
      "legalCov",
    );
    expect(r.ok).toBe(true);
    // GTM output rises with the CEO too (marketing effort is wired to the boost)
    const s1 = setup(102);
    const p1 = liveProduct(s1);
    const m1 = hire(s1, "marketer");
    s1.teams[0].members.push(m1.id);
    s1.teams[0].alloc = [{ target: { kind: "product", id: p1.id }, share: 1 }];
    m1.hours = 8;
    W.allocateDay(s1);
    const s2 = setup(102);
    const p2 = liveProduct(s2);
    const m2 = hire(s2, "marketer");
    s2.teams[0].members.push(m2.id);
    s2.teams[0].alloc = [{ target: { kind: "product", id: p2.id }, share: 1 }];
    m2.hours = 8;
    hire(s2, "ceo", { sk: [10, 10, 80, 80] as Sk, lead: 80 });
    X.ceoArrives(s2);
    act(s2, { t: "execPick", ids: s2.exec!.props.slice(0, 3).map((o) => o.id) } as never);
    W.allocateDay(s2);
    expect(p2.gtm.marketing).toBeGreaterThan(p1.gtm.marketing);
    expect(p2.gtm.marketing / p1.gtm.marketing).toBeCloseTo(X.mgmtBoost(s2), 5);
    void ceo;
  });

  it("CTO: boosts engineering output and proposes quality goals even with low bugs", () => {
    const s = setup(110);
    const p = liveProduct(s);
    p.bugs = 20;
    const dev = hire(s, "backend");
    onProduct(s, p, dev);
    const before = W.rate(s, dev, 80);
    expect(X.deptBoost(s, dev)).toBe(1);
    const cto = hire(s, "backend", { track: "mgr", level: 7, lead: 100, sk: [90, 40, 40, 40] as Sk });
    expect(X.seatHolder(s, "eng").who?.id).toBe(cto.id);
    expect(X.deptBoost(s, dev)).toBeCloseTo(1.04, 9);
    expect(W.rate(s, dev, 80)).toBeCloseTo(before * 1.04, 9);
    expect(seatStatus(s, "eng").boostPct).toBe(4);
    expect(openSeatProposal(() => setup(111), "CTO").ok).toBe(false); // no engineers: no invented goals without numbers
    const r = openSeatProposal(
      () => {
        const c = setup(112);
        const pr = liveProduct(c);
        pr.bugs = 2; // low bugs: still a rating goal
        pr.rating = 4.0;
        hire(c, "backend", { track: "mgr", level: 7, lead: 100, sk: [90, 40, 40, 40] as Sk });
        return c;
      },
      "CTO",
      "rating",
    );
    expect(r.ok).toBe(true);
  });

  it("CMO: reads the market, boosts marketing effort and proposes user/new-market goals", () => {
    const s = setup(120);
    const p = liveProduct(s, 400);
    addIdea(p);
    const marketer = hire(s, "marketer");
    onProduct(s, p, marketer);
    const cmo = hire(s, "marketer", { track: "mgr", level: 7, lead: 100, sk: [40, 70, 40, 70] as Sk });
    expect(X.seatHolder(s, "marketing").who?.id).toBe(cmo.id);
    expect(advisor(s)?.p.id).toBe(cmo.id); // CMO reads the market even with no managers below
    expect(X.deptBoost(s, marketer)).toBeCloseTo(1.04, 9);
    expect(seatStatus(s, "marketing").boostPct).toBe(4);
    const r = openSeatProposal(
      () => {
        const c = setup(121);
        const pr = liveProduct(c, 0);
        addIdea(pr);
        const m = hire(c, "marketer", { track: "mgr", level: 7, lead: 100, sk: [40, 70, 40, 70] as Sk });
        void m;
        return c;
      },
      "CMO",
      "users",
    );
    expect(r.ok).toBe(true);
    const r2 = openSeatProposal(
      () => {
        const c = setup(122);
        liveProduct(c, 100);
        hire(c, "marketer", { track: "mgr", level: 7, lead: 100, sk: [40, 70, 40, 70] as Sk });
        return c;
      },
      "CMO",
      "enter",
    );
    expect(r2.ok).toBe(true);
  });

  it("VP Sales: leads client negotiation as best salesperson and boosts sales effort", () => {
    const s = setup(130);
    const p = liveProduct(s, 300);
    const vp = hire(s, "sales", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 40, 100] as Sk });
    expect(X.seatHolder(s, "sales").who?.id).toBe(vp.id);
    expect(salesLead(s)?.id).toBe(vp.id); // works as lead salesperson even with no salespeople yet
    const salesperson = hire(s, "sales");
    onProduct(s, p, salesperson);
    expect(X.deptBoost(s, salesperson)).toBeCloseTo(1.04, 9);
    expect(seatStatus(s, "sales").boostPct).toBe(4);
    const r = openSeatProposal(
      () => {
        const c = setup(131);
        liveProduct(c);
        hire(c, "sales", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 40, 100] as Sk });
        return c;
      },
      "VP of Sales",
      "clientRev",
    );
    expect(r.ok).toBe(true);
  });

  it("CFO: unlocks the CFO tools and finance capacity, and proposes finance goals", () => {
    const s = setup(140);
    const p = liveProduct(s, 2000);
    void p;
    expect(financeTier(s)).toBe(0);
    expect(advice(s)).toEqual([]);
    const cfo = hire(s, "accountant", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 80, 90] as Sk });
    expect(X.seatHolder(s, "finance").who?.id).toBe(cfo.id);
    expect(financeTier(s)).toBe(2);
    expect(deptCap(s, "finance").cap).toBeGreaterThan(0);
    expect(advice(s).length).toBeGreaterThan(0);
    expect(seatStatus(s, "finance").facts.find((f) => f.k === "financeTier")?.v).toBe(2);
    const r = openSeatProposal(
      () => {
        const c = setup(141);
        liveProduct(c, 1000);
        hire(c, "accountant", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 80, 90] as Sk });
        return c;
      },
      "CFO",
      "profit",
    );
    expect(r.ok).toBe(true);
  });

  it("Head of People: counts as HR capacity, improves retention, and proposes pay goals", () => {
    const s = setup(150);
    expect(hrCov(s)).toBe(0);
    const chro = hire(s, "recruiter", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 60, 90] as Sk });
    expect(X.seatHolder(s, "people").who?.id).toBe(chro.id);
    expect(hrCov(s)).toBeGreaterThan(0);
    expect(hrRetention(s)).toBeLessThan(1);
    expect(seatStatus(s, "people").facts.find((f) => f.k === "hrCoverage")?.v).toBeGreaterThan(0);
    const r = openSeatProposal(
      () => {
        const c = setup(151);
        const ch = hire(c, "recruiter", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 60, 90] as Sk });
        void ch;
        // morale is healthy; someone is badly underpaid
        for (const x of c.people) x.morale = 85;
        const low = hire(c, "backend", { salary: 300 });
        low.morale = 85;
        return c;
      },
      "Head of People",
      "pay",
    );
    expect(r.ok).toBe(true);
  });

  it("General Counsel: provides legal coverage, lowers contractor risk, and proposes legal goals", () => {
    const s = setup(160);
    const contractor = hire(s, "backend", { eng: "contractor", mode: "remote", hired: s.day - 800, salary: 3000 });
    const risk0 = riskOf(s, contractor);
    expect(legalCov(s)).toBe(0);
    expect(risk0).toBeGreaterThan(0);
    const gc = hire(s, "lawyer", { track: "mgr", level: 7, lead: 100, sk: [0, 0, 0, 0] as Sk });
    expect(X.seatHolder(s, "legal").who?.id).toBe(gc.id);
    expect(legalCov(s)).toBeGreaterThan(0);
    expect(riskOf(s, contractor)).toBeLessThan(risk0);
    expect(seatStatus(s, "legal").facts.find((f) => f.k === "legalCoverage")?.v).toBeGreaterThan(0);
    const r = openSeatProposal(
      () => {
        const c = setup(161);
        liveProduct(c);
        hire(c, "lawyer", { track: "mgr", level: 7, lead: 100, sk: [0, 0, 0, 0] as Sk });
        return c;
      },
      "General Counsel",
      "legalCov",
    );
    expect(r.ok).toBe(true);
    const r2 = openSeatProposal(
      () => {
        const c = setup(162);
        liveProduct(c);
        hire(c, "backend", { eng: "contractor", mode: "onsite", hired: c.day - 1200, salary: 3000 });
        hire(c, "lawyer", { track: "mgr", level: 7, lead: 100, sk: [70, 70, 70, 70] as Sk });
        return c;
      },
      "General Counsel",
      "contractors",
    );
    expect(r2.ok).toBe(true);
  });

  it("CPO: tests uncovered backlog ideas themselves, and speeds up PM tests with the department boost", () => {
    // CPO alone starts a test on a product no PM covers
    const s = setup(170);
    const p = liveProduct(s, 100_000);
    const idea = addIdea(p, "Reports", 99);
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
    cpo.hours = 8;
    expect(X.seatHolder(s, "product").who?.id).toBe(cpo.id);
    discoveryTick(s);
    expect(idea.test?.by).toBe(cpo.id);
    expect(seatStatus(s, "product").facts.find((f) => f.k === "uncoveredProducts")?.v).toBeGreaterThan(0);

    // a PM's test is faster with a CPO
    const run = (withCpo: boolean) => {
      const c = setup(171);
      const pr = liveProduct(c, 100_000);
      const f = addIdea(pr, "Reports", 99);
      const pm = hire(c, "pm", { track: "ic", level: 2, sk: [30, 60, 30, 90] as Sk });
      onProduct(c, pr, pm);
      if (withCpo) {
        const x = hire(c, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
        x.hours = 8;
      }
      discoveryTick(c);
      return f.test!.days;
    };
    const without = run(false);
    const withCpo = run(true);
    expect(without).toBe(14);
    expect(withCpo).toBeLessThan(without);

    // CPO goals include hiring/PMs, testing, launch and shipping features
    const r = openSeatProposal(
      () => {
        const c = setup(172);
        const pr = liveProduct(c, 1000);
        addIdea(pr);
        const cp = hire(c, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
        cp.hours = 8;
        return c;
      },
      "Chief Product Officer",
      "pms",
    );
    expect(r.ok).toBe(true);
    const r2 = openSeatProposal(
      () => {
        const c = setup(173);
        const pr = liveProduct(c, 1000);
        addIdea(pr);
        const cp = hire(c, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
        cp.hours = 8;
        return c;
      },
      "Chief Product Officer",
      "tested",
    );
    expect(r2.ok).toBe(true);
    const r3 = openSeatProposal(
      () => {
        const c = setup(174);
        const pr = liveProduct(c, 1000);
        pr.stage = "beta";
        const cp = hire(c, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
        cp.hours = 8;
        return c;
      },
      "Chief Product Officer",
      "launch",
    );
    expect(r3.ok).toBe(true);
    const r4 = openSeatProposal(
      () => {
        const c = setup(175);
        const pr = liveProduct(c, 1000);
        addIdea(pr);
        const cp = hire(c, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
        cp.hours = 8;
        return c;
      },
      "Chief Product Officer",
      "features",
    );
    expect(r4.ok).toBe(true);
  });

  it("COO: carries out steps of empty seats, reports the work, and proposes operations goals", () => {
    const s = setup(180);
    const p = liveProduct(s, 2000);
    p.price = 10;
    const coo = hire(s, "coo", { sk: [60, 60, 100, 100] as Sk });
    expect(X.seatOf(coo)).toBe("COO");
    const st: X.Step = {
      id: "st-price",
      l: "Set a price",
      why: "",
      key: `price:${p.id}:7`,
      act: { t: "price", id: p.id, price: 7 } as never,
    };
    s.exec = {
      q: "2012 Q2",
      day: s.day - 30,
      props: [
        {
          id: "o1",
          who: s.people[0].id,
          seat: "CMO",
          title: "Price goal",
          why: "",
          kind: "mrr",
          base: 0,
          target: 1,
          dir: 1,
          steps: [st],
        },
      ],
      picked: ["o1"],
      held: true,
      hist: [],
    };
    expect(X.executor(s, st)?.id).toBe(coo.id); // no CMO: the COO carries the empty seat's step
    expect(X.cooWork(s).pending).toBe(1);
    for (let i = 0; i < 10 && !st.done; i++) {
      s.day++;
      s.exec!.day = s.day - 7;
      X.execWeek(s);
    }
    expect(st.done).toBe(true);
    expect(st.by).toContain("(COO)");
    expect(X.cooWork(s).done).toBe(1);
    expect(seatStatus(s, "coo").facts.find((f) => f.k === "doneSteps")?.v).toBe(1);
    const r = openSeatProposal(
      () => {
        const c = setup(181);
        liveProduct(c, 1000);
        hire(c, "coo", { sk: [60, 60, 100, 100] as Sk });
        return c;
      },
      "COO",
      "cover",
    );
    expect(r.ok).toBe(true);
  });

  it("CISO: boosts security work and proposes security goals even with no engineers yet", () => {
    const s = setup(190);
    const p = liveProduct(s, 20_000);
    const sec = hire(s, "security", { sk: [60, 10, 60, 10] as Sk });
    onProduct(s, p, sec);
    const before = W.rate(s, sec, 50);
    const ciso = hire(s, "security", { track: "mgr", level: 7, lead: 100, sk: [80, 10, 80, 100] as Sk });
    expect(X.seatHolder(s, "security").who?.id).toBe(ciso.id);
    expect(X.deptBoost(s, sec)).toBeCloseTo(1.04, 9);
    expect(W.rate(s, sec, 50)).toBeCloseTo(before * 1.04, 9);
    expect(secLevel(p)).toBe(0);
    expect(seatStatus(s, "security").boostPct).toBe(4);
    expect(seatStatus(s, "security").facts.find((f) => f.k === "securityMaturity")?.v).toBe(0);
    const r = openSeatProposal(
      () => {
        const c = setup(191);
        liveProduct(c, 1000);
        hire(c, "security", { track: "mgr", level: 7, lead: 100, sk: [80, 10, 80, 100] as Sk });
        return c;
      },
      "CISO",
      "security",
    );
    expect(r.ok).toBe(true);
  });

  it("all-hands notes give every seat a real report line", () => {
    const s = setup(210);
    liveProduct(s, 1000);
    const seats: [RoleId, Partial<Person>][] = [
      ["ceo", { sk: [20, 20, 80, 80] as Sk }],
      ["backend", { track: "mgr", level: 7, lead: 100, sk: [90, 40, 40, 40] as Sk }],
      ["marketer", { track: "mgr", level: 7, lead: 100, sk: [40, 70, 40, 70] as Sk }],
      ["sales", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 40, 100] as Sk }],
      ["accountant", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 80, 90] as Sk }],
      ["recruiter", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 60, 90] as Sk }],
      ["lawyer", { track: "mgr", level: 7, lead: 100, sk: [70, 70, 70, 70] as Sk }],
      ["pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk }],
      ["security", { track: "mgr", level: 7, lead: 100, sk: [80, 10, 80, 100] as Sk }],
      ["coo", { sk: [60, 60, 90, 90] as Sk }],
      ["cso", { sk: [60, 60, 90, 90] as Sk }],
    ];
    for (const [r, extra] of seats) hire(s, r, extra);
    const r = quarterReport(s, quarters(s)[0]);
    const notes = execNotes(s, r);
    expect(notes.length).toBe(X.SEATS.length);
    for (const n of notes) {
      expect(n.who, n.seat).toBeTruthy();
      expect(n.lines.length, n.seat).toBeGreaterThan(0);
    }
  });

  it("old saves keep loading and every seat has a status entry", () => {
    const s = setup(200);
    const plain = JSON.parse(serialize(s));
    const loaded = deserialize(JSON.stringify(plain));
    expect(loaded.day).toBe(s.day);
    for (const [d] of X.SEATS) {
      const st = seatStatus(loaded, d);
      expect(st).toBeTruthy();
      expect(Array.isArray(st.facts)).toBe(true);
    }
  });
});

describe("[#302] old saves get a product organization and a CPO across the portfolio", () => {
  it("moves existing PMs into Product discovery under the CPO and keeps C-levels out of teams", () => {
    const s = setup(303);
    liveProduct(s, 1000);
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
    cpo.hours = 8;
    const pm = hire(s, "pm", { track: "ic", level: 2, sk: [30, 60, 30, 90] as Sk });
    s.teams[0].members.push(pm.id);
    s.orgs = [];
    s.teams = s.teams.filter((t) => !t.duties?.includes("product"));
    const raw = JSON.parse(serialize(s));
    delete raw.mig?.productOrg;
    const loaded = deserialize(JSON.stringify(raw));
    const org = loaded.orgs!.find((o) => o.duty === "product")!;
    expect(org).toBeTruthy();
    expect(org.director).toBe(cpo.id);
    const pteam = loaded.teams.find((t) => t.duties?.includes("product"))!;
    expect(pteam.members).toContain(pm.id);
    expect(pteam.members).not.toContain(cpo.id);
    expect(loaded.teams.some((t) => t.members.includes(cpo.id))).toBe(false);
    expect(O.planOrg(loaded, org).size).toBeGreaterThan(0);
  });

  it("CPO tests alongside covering PMs and asks for another PM when backlog outruns testing capacity", () => {
    const s = setup(304);
    const p = liveProduct(s, 100_000);
    const a = addIdea(p, "A", 99),
      b = addIdea(p, "B", 80);
    const pm = hire(s, "pm", { track: "ic", level: 2, sk: [30, 60, 30, 90] as Sk });
    onProduct(s, p, pm);
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk });
    cpo.hours = 8;
    discoveryTick(s);
    expect(a.test?.by ?? b.test?.by).toBe(pm.id);
    expect([a, b].some((f) => f.test?.by === cpo.id)).toBe(true);
    for (let i = 0; i < 8; i++) addIdea(p, `Idea ${i}`, 10);
    expect(X.proposals(s).some((o) => o.seat === "Chief Product Officer" && o.kind === "pms" && o.base === 1)).toBe(true);
  });
});

describe("[#269] CPO has a product organization and product managers under them", () => {
  it("maps PMs to the product duty and creates a Product discovery team when none covers it", () => {
    const s = setup(269);
    s.teams[0].duties = ["build"];
    const p = liveProduct(s);
    expect(dutyOfRole("pm")).toBe("product");
    expect(O.ORG_PRESETS.map(([d]) => d)).toContain("product");
    const need = newTeamNeed(s, "pm", p.id);
    expect(need?.duties).toEqual(["product"]);
    expect(need?.name).toBe("Product discovery");
    act(s, { t: "newDutyTeam", name: need!.name, duties: need!.duties, pid: p.id });
    const pteam = s.teams.find((t) => t.duties?.includes("product"))!;
    expect(pteam).toBeTruthy();
    expect(teamForRole(s, "pm", p.id)).toBe(pteam.id);
    expect(newTeamNeed(s, "pm", p.id)).toBeNull();
  });

  it("the CPO directs the Product org, PMs sit under them, and products are shared out", () => {
    const s = setup(270);
    const p1 = liveProduct(s, 1000);
    const p2 = liveProduct(s, 2000);
    addIdea(p1);
    addIdea(p2);
    act(s, { t: "newDutyTeam", name: "Product discovery", duties: ["product"] });
    const pteam = s.teams.find((t) => t.name === "Product discovery")!;
    const pm1 = hire(s, "pm", { track: "ic", level: 3 });
    const pm2 = hire(s, "pm", { track: "ic", level: 3 });
    pteam.members.push(pm1.id, pm2.id);
    pm1.hours = 8;
    pm2.hours = 8;
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 90 });
    expect(act(s, { t: "newOrg", duty: "product" })).toBe("");
    const org = s.orgs!.find((o) => o.duty === "product")!;
    expect(org.name).toBe("Product");
    expect(act(s, { t: "orgTeam", org: org.id, team: pteam.id, on: true })).toBe("");
    expect(O.directorsFor(s, org).some((p) => p.id === cpo.id)).toBe(true);
    expect(O.directorsFor(s, org).some((p) => p.id === pm1.id)).toBe(false);
    expect(act(s, { t: "orgDirector", org: org.id, who: cpo.id })).toBe("");
    expect(org.director).toBe(cpo.id);
    const plan = O.planOrg(s, org);
    expect(plan.size).toBe(2); // both products assigned to the product team
    for (const ts of plan.values()) expect(ts).toContain(pteam.id);
    expect(O.dutyLoad(p1, "product")).toBeGreaterThan(0);
    expect(O.orgItems(s, org).some((x) => x.target.kind === "product" && x.target.id === p1.id)).toBe(true);
    // PMs in the product team test ideas for its products
    discoveryTick(s);
    expect(p1.features.concat(p2.features).some((f) => f.test?.by === pm1.id || f.test?.by === pm2.id)).toBe(true);
    // old saves without the product duty still load
    const legacy = JSON.parse(serialize(s));
    delete legacy.orgs;
    delete legacy.mig.duties1;
    expect(() => deserialize(JSON.stringify(legacy))).not.toThrow();
    tick(s);
  });
});
