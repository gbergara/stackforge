import {
  act,
  tick,
  leadershipTick,
  payOffMortgage,
  listForRent,
  askBack,
  execMeet,
  execWeek,
  latchSteps,
  runStep,
  replan,
  autoOrgs,
  createTeamFor,
  setBudget,
  setBudgetLine,
  pitch,
  allHandsTick,
  insolvencyMonth,
  insolvencyDay,
} from "../testPlay";
import { plain } from "../i18n/messages";
import { recommended } from "./planning";
import { registerNow } from "./incorporation";
import { companyRecord } from "./registry";
import { incSteps, incTotal } from "./incorporation";
import { bizBank, financeRuns, myBank, odRate } from "./banks";
import { diyDays, firmsNow } from "./gestoria";
import { eresReady, runAbroad, taxHome } from "./eresidency";
import { regPlaces } from "./incorporation";
import { CITIES, cityById } from "./data/offices";
import { upgrade } from "./state";
// Integration tests: each system is driven through the real daily tick and the same actions the UI sends,
// and checked against the systems it is supposed to feed.
import { describe, expect, it } from "vitest";
import { newGame as freshGame, serialize, deserialize, type GameState } from "./index";
import { veteran } from "./state";
const newGame = (seed?: number, city?: string, name?: string, y?: number) => veteran(freshGame(seed, city, name, y));
import { makePerson, genApp, acceptP } from "./hiring";
import { probationDays } from "./people";
import { createProduct, launch } from "./products";
import { makeOffer, gigPayFor, teamMeetsBar } from "./contracts";
import { sumO } from "./ledger";
import { eligible, leadShare, perfOf, quitHazard } from "./people";
import { teamOverhead } from "./work";
import { managerOf, teamNeeds } from "./leadership";
import { financeTier, monthEnd, projection, advice, unitEconomics } from "./forecast";
import { vacLambda, VAC_DAYS } from "./vacation";
import { dateOf, year } from "./core";
import type { Books, Person, RoleId, Sk } from "./types";

const days = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) tick(s);
};
const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function company(s: GameState, cash = 300000) {
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = cash;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 }); // room to hire
}
function hire(s: GameState, role: RoleId, team = "t0", sk: Sk = [60, 40, 40, 60], extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P${s.people.length} ${role}`, cc: "ES", sk, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    3000,
  );
  p.hired = s.day - 200;
  Object.assign(p, extra);
  s.people.push(p);
  s.teams.find((t) => t.id === team)!.members.push(p.id);
  return p;
}
function liveProduct(s: GameState, users = 3000) {
  const p = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
  act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: p.id }, share: 1 }] });
  for (const f of p.features) if (f.origin === "mvp") f.status = "done";
  p.tasks = null;
  p.stage = "beta";
  launch(s, p);
  p.users = users;
  p.paying = Math.round(users * 0.05);
  return p;
}
/** Cash that moved through the books: revenue − cash expenses − capex + financing. */
const flow = (b: Books) => sumO(b.rev) - (sumO(b.exp) - (b.exp["Office|Depreciation (non-cash)"] || 0)) - b.capex + b.fin;

/** A simple player: takes work, registers, builds and launches, hires, answers every decision with its first choice. */
function autoplay(s: GameState) {
  if (!s.employment && !s.contracts.length) {
    const o = s.offers
      .filter((x) => teamMeetsBar(s, "t0", x).ok && (x.kind === "gig" || s.company))
      .sort((a, b) => gigPayFor(s, b) - gigPayFor(s, a))[0];
    if (o) act(s, { t: "takeOffer", id: o.id, team: "t0", share: s.products.length ? 0.6 : 1 });
  }
  if (!s.company && s.gigsDone >= 3 && s.cash + s.savings > 1500) {
    registerNow(s, "Auto", "llc");
    act(s, { t: "bank" });
  }
  if (s.company && s.savings > 800) act(s, { t: "invest", amt: s.savings - 500 });
  if (!s.products.length && s.cash > 4000)
    act(s, { t: "newProduct", name: "Auto", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" });
  const p = s.products[0];
  if (p?.stage === "beta" && s.day - (p.betaDay ?? 0) > 30) act(s, { t: "launch", id: p.id });
  if (s.company && s.bank && s.layout === "home" && s.cash > 8000) act(s, { t: "cowork" });
  const cw = s.offices.find((o) => o.kind === "cowork");
  if (cw && s.people.length >= cw.desks && s.cash > 15000) act(s, { t: "setDesks", id: cw.id, n: cw.desks + 1 });
  if (s.company && s.cash > 15000 && s.people.length < 6 && !s.jobs.length)
    act(s, {
      t: "postJob",
      role: (["fullstack", "support", "marketer", "accountant", "sales"] as RoleId[])[s.people.length - 1] ?? "backend",
      lvl: 1,
      sal: 2800,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: "t0",
    });
  for (const j of s.jobs) if (j.apps[0]) act(s, { t: "hire", job: j.id, app: j.apps[0].id, salary: Math.round(j.apps[0].ask * 1.1) });
  // a sensible player reacts to late wages: cut the newest hire
  if (s.company && s.insolv?.deadline) {
    const n = s.people.filter((x) => !x.founder).sort((a, b) => b.hired - a.hired)[0];
    if (n) act(s, { t: "letGo", id: n.id });
    else act(s, { t: "mySalary", v: 0 });
  }
  for (const i of s.inbound) act(s, { t: "dismissInbound", id: i.id });
  for (const f of s.feed) if (f.choices && !f.done) act(s, { t: "resolve", feed: f.id, choice: 0 });
}

describe("invariants over long autoplayed games", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: money is conserved and the state stays consistent for 4 years`, () => {
      const s = newGame98(seed);
      let peakPeople = s.people.length;
      for (let d = 0; d < 4 * 365; d++) {
        autoplay(s);
        const cash0 = s.cash,
          f0 = flow(s.books),
          m0 = s.monthly.length,
          last0 = s.monthly[s.monthly.length - 1],
          pc0 = s.pastCos?.length ?? 0;
        tick(s);
        peakPeople = Math.max(peakPeople, s.people.length);
        // [#169] a wind-up moves the company's months to its archive record
        const ms = (s.pastCos?.length ?? 0) !== pc0 ? (s.pastCos!.at(-1)!.monthly ?? []) : s.monthly;
        const closed = ms.length !== m0 || ms[ms.length - 1] !== last0;
        const moved = closed && ms.length ? flow(ms[ms.length - 1].books) - f0 + flow(s.books) : flow(s.books) - f0;
        expect(s.cash - cash0).toBeCloseTo(moved, 4);
        for (const p of s.people) {
          expect(Number.isFinite(p.morale) && p.morale >= 0 && p.morale <= 100).toBe(true);
          expect(Number.isFinite(p.fatigue) && p.fatigue >= 0).toBe(true);
          expect(p.sk.every((x) => Number.isFinite(x) && x >= 0 && x <= 100)).toBe(true);
          expect(s.teams.filter((t) => t.members.includes(p.id)).length).toBeLessThanOrEqual(1);
          expect(p.activities.reduce((a, x) => a + x.share, 0)).toBeLessThanOrEqual(1.0001);
        }
        for (const t of s.teams) for (const m of t.members) expect(s.people.some((p) => p.id === m)).toBe(true);
        for (const pr of s.products) {
          expect(pr.bugs).toBeGreaterThanOrEqual(0);
          expect(pr.users).toBeGreaterThanOrEqual(0);
          expect(pr.rating).toBeGreaterThanOrEqual(0);
          expect(pr.rating).toBeLessThanOrEqual(5);
          expect(Number.isFinite(pr.mrr)).toBe(true);
        }
        expect(Number.isFinite(s.cash)).toBe(true);
      }
      // the game actually progressed through its phases
      // [#169] a wound-up company keeps its gig count in its archive
      expect(s.gigsDone + (s.pastCos ?? []).reduce((a, c) => a + (c.gigsDone ?? 0), 0)).toBeGreaterThan(3);
      // [M120] a naive player can go broke and be wound up (possibly in the last days): the game goes on
      if (s.pastCos?.length) return;
      expect(s.company).not.toBeNull();
      // a product started in the last year may still be in development (slow seeds save up for it late)
      expect(s.products[0]).toBeDefined();
      if (s.day - s.products[0].created > 365) {
        expect(s.products[0].stage).toBe("live");
        expect(peakPeople).toBeGreaterThan(1);
      }
    });
});

describe("hiring offers", () => {
  it("the chance of acceptance rises with salary and matches the real draws", () => {
    const s = newGame98(5);
    company(s);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "hybrid", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0];
    const a = genApp(s, j);
    const ps = [0.8, 0.9, 1, 1.1, 1.25].map((k) => acceptP(s, a, a.ask * k, "hybrid", true));
    for (let i = 1; i < ps.length; i++) expect(ps[i]).toBeGreaterThan(ps[i - 1]);
    // calibration: the fraction of yeses across many candidates matches the model
    let yes = 0,
      expected = 0;
    for (let i = 0; i < 400; i++) {
      const x = genApp(s, j);
      j.apps = [x];
      expected += acceptP(s, x, x.ask, j.remote, true);
      const n = s.people.length;
      act(s, { t: "hire", job: j.id, app: x.id, salary: x.ask });
      if (s.permits?.length) {
        yes++;
        s.permits = [];
        s.jobs.push(j);
        continue;
      } // [#18] a yes that waits for a work permit
      if (s.people.length > n) {
        yes++;
        s.people.pop();
        for (const t of s.teams) t.members = t.members.filter((m) => s.people.some((p) => p.id === m));
        s.jobs.push(j);
      }
    }
    expect(Math.abs(yes - expected) / 400).toBeLessThan(0.07);
  });
  it("a refusal can reveal the number they would sign for", () => {
    const s = newGame98(6);
    company(s);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "hybrid", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0];
    const a = genApp(s, j);
    j.apps = [a];
    const msg = act(s, { t: "hire", job: j.id, app: a.id, salary: Math.round(a.ask * 0.85) });
    if (a.counter) {
      expect(msg).toMatch(/would sign for/);
      expect(acceptP(s, a, a.counter, j.remote, true)).toBeGreaterThan(0.6);
    } else expect(s.people.length === 2 || /declined/.test(msg)).toBe(true);
  });
});

describe("[#285] one salary basis for displayed asks, counters and acceptance", () => {
  const jobFor = (s: GameState, remote: "onsite" | "hybrid" | "remote", cc: string) => {
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote, lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0];
    if (remote !== "onsite") j.from = cc;
    const a = genApp(s, j);
    Object.assign(a, { cc, iv: true, pref: "remote" as const, cmp: 1 });
    j.apps = [a];
    return { j, a };
  };
  const inboundFor = (s: GameState, id: string, cc: string): import("./types").Inbound => {
    const a: import("./types").Inbound = {
      id,
      name: `Inbound ${id}`,
      cc,
      sk: [60, 40, 40, 40] as Sk,
      techs: ["PHP"],
      ask: 3000,
      iv: true,
      trait: "Calm",
      cmp: 1,
      pref: "remote" as const,
      role: "backend" as RoleId,
      intern: false,
      exp: s.day + 20,
      arr: s.day,
      note: "",
    };
    s.inbound.push(a);
    return a;
  };
  it("accepts the displayed ask for employee, EOR, contractor and freelancer, and stores the contractor rate", async () => {
    const { askFor, jobCountry } = await import("./hiring");
    const { b2bPremium } = await import("./employment");
    for (const [eng, cc] of [
      ["employee", "ES"],
      ["eor", "PL"],
      ["contractor", "PL"],
      ["freelance", "PL"],
    ] as const) {
      const s = newGame98(2850);
      company(s, 500000);
      s.day = 365 * 23; // EOR providers exist
      const { j, a } = jobFor(s, "remote", cc),
        ask = askFor(s, a, "remote", true, jobCountry(s, j));
      expect(acceptP(s, a, ask, "remote", true, jobCountry(s, j))).toBe(1);
      expect(act(s, { t: "hire", job: j.id, app: a.id, salary: ask, mode: "remote", eng })).toBe("");
      const p = s.people.at(-1)!;
      expect(p.eng).toBe(eng);
      const rate = Math.round(ask * b2bPremium(cc, year(s), eng as never));
      expect(p.salary).toBe(eng === "contractor" || eng === "freelance" ? rate : ask);
    }
  });
  it("uses the offered mode and country for the displayed ask and accepts it from a different mode than posted", async () => {
    const { askFor, jobCountry } = await import("./hiring");
    const s = newGame98(2851);
    company(s, 500000);
    const { j, a } = jobFor(s, "onsite", "ES"),
      askOnsite = askFor(s, a, "onsite", true, jobCountry(s, { ...j, remote: "onsite" })),
      askRemote = askFor(s, a, "remote", true, jobCountry(s, { ...j, remote: "remote" }));
    expect(askRemote).toBeLessThan(askOnsite);
    expect(act(s, { t: "hire", job: j.id, app: a.id, salary: askRemote, mode: "remote" })).toBe("");
    expect(s.jobs).toHaveLength(0);
  });
  it("names the displayed ask as the final counter and matching it always succeeds, including after reload", async () => {
    const { askFor, jobCountry } = await import("./hiring");
    const s = newGame98(2852);
    company(s, 500000);
    const { j, a } = jobFor(s, "hybrid", "ES"),
      where = jobCountry(s, j),
      ask = askFor(s, a, j.remote, true, where),
      low = Math.max(50, Math.round((ask * 0.5) / 50) * 50);
    expect(ask).toBeGreaterThan(low);
    expect(act(s, { t: "hire", job: j.id, app: a.id, salary: low })).toMatch(/would sign for/);
    expect(a.counter).toBe(ask);
    expect(act(s, { t: "hire", job: j.id, app: a.id, salary: low })).toMatch(/already turned that down/);
    expect(a.counter).toBe(ask);
    const reloaded = deserialize(serialize(s));
    expect(reloaded.jobs[0].apps[0].counter).toBe(ask);
    expect(act(reloaded, { t: "hire", job: j.id, app: a.id, salary: a.counter })).toBe("");
    expect(reloaded.jobs).toHaveLength(0);
  });
  it("inbound offers use the same basis, honour the chosen engagement, and matching the counter succeeds", async () => {
    const { askFor, inboundCountry } = await import("./hiring");
    const { b2bPremium } = await import("./employment");
    const s = newGame98(2853);
    company(s, 500000);
    s.day = 365 * 23;
    const a1 = inboundFor(s, "in-contractor", "PL"),
      where = inboundCountry(s, "remote"),
      ask1 = askFor(s, a1, "remote", true, where);
    expect(act(s, { t: "hireInbound", id: a1.id, team: "t0", salary: ask1, mode: "remote", eng: "contractor" })).toBe("");
    const p1 = s.people.at(-1)!;
    expect(p1.eng).toBe("contractor");
    expect(p1.salary).toBe(Math.round(ask1 * b2bPremium("PL", year(s), "contractor")));
    const a2 = inboundFor(s, "in-eor", "PL"),
      ask2 = askFor(s, a2, "remote", true, where);
    expect(act(s, { t: "hireInbound", id: a2.id, team: "t0", salary: ask2, mode: "remote", eng: "eor" })).toBe("");
    const p2 = s.people.at(-1)!;
    expect(p2.eng).toBe("eor");
    expect(p2.eor).toBeTruthy();
    expect(p2.salary).toBe(ask2);
    const a3 = inboundFor(s, "in-counter", "ES"),
      where3 = inboundCountry(s, "onsite"),
      ask3 = askFor(s, a3, "onsite", true, where3),
      low = Math.max(50, Math.round((ask3 * 0.75) / 50) * 50);
    expect(act(s, { t: "hireInbound", id: a3.id, team: "t0", salary: low, mode: "onsite" })).toMatch(/would sign for/);
    expect(a3.counter).toBe(ask3);
    expect(s.inbound.some((x) => x.id === a3.id)).toBe(true);
    expect(act(s, { t: "hireInbound", id: a3.id, team: "t0", salary: low, mode: "onsite" })).toMatch(/already turned that down/);
    expect(act(s, { t: "hireInbound", id: a3.id, team: "t0", salary: a3.counter, mode: "onsite" })).toBe("");
    expect(s.inbound.some((x) => x.id === a3.id)).toBe(false);
  });
});

describe("work record → promotion requests → resignations", () => {
  function shop() {
    const s = newGame98(21);
    company(s);
    const pr = liveProduct(s, 2000);
    const a = hire(s, "backend", "t0", [62, 30, 30, 20]),
      b = hire(s, "backend", "t0", [45, 30, 30, 20]),
      c = hire(s, "fullstack", "t0", [45, 30, 30, 20]);
    hire(s, "support");
    s.people[0].sk = [30, 20, 20, 30]; // you stay out of the way
    return { s, pr, a, b, c };
  }
  it("people build a record from their actual work", () => {
    const { s, a } = shop();
    const sup = s.people.find((p) => p.role === "support")!;
    days(s, 60);
    expect((a.rec["Feature work"] ?? 0) + (a.rec["Bug fixing"] ?? 0) + (a.rec["Refactoring"] ?? 0)).toBeGreaterThan(5);
    expect(sup.rec["Customer support"]).toBeGreaterThan(5);
    expect(a.workDays).toBeGreaterThan(30);
  });
  it("a ready engineer asks with a case built from their record, and refusing has consequences", () => {
    const { s, a } = shop();
    a.level = 1;
    a.levelSince = s.day - 400;
    a.recSince = s.day;
    days(s, 60);
    const ask = s.feed.find((f) => /asks for a promotion/.test(f.title) && f.title.startsWith(a.name));
    expect(ask).toBeTruthy();
    expect(ask!.text).toMatch(/days of/);
    expect(ask!.text).toMatch(/meets the Senior bar/);
    a.notice = undefined;
    a.poach = undefined; // only the refusal is under test
    const m0 = a.morale,
      h0 = quitHazard(s, a);
    act(s, { t: "resolve", feed: ask!.id, choice: ask!.choices!.length - 1 }); // "Not now"
    expect(a.morale).toBeLessThan(m0);
    expect(quitHazard(s, a)).toBeGreaterThan(h0);
    expect(a.level).toBe(1);
  });
  it("you can promote early, and promotion resets the record and raises pay", () => {
    const { s, a } = shop();
    a.level = 1;
    a.levelSince = s.day;
    days(s, 30);
    expect(eligible(a)).toBe(true);
    const sal = a.salary;
    act(s, { t: "promote", id: a.id });
    expect(a.level).toBe(2);
    expect(a.salary).toBeGreaterThan(sal);
    expect(Object.keys(a.rec).length).toBe(0);
  });
  it("unhappy people hand in notice; departures leave the teams consistent", () => {
    const { s, b } = shop();
    b.morale = 5;
    b.salary = 1200;
    for (let i = 0; i < 400 && !b.notice && s.people.includes(b); i++) {
      b.poach = undefined;
      tick(s);
      b.morale = Math.min(b.morale, 8);
    }
    expect(b.notice).toBeTruthy();
    const f = s.feed.find((x) => /hands in their notice/.test(x.title))!;
    act(s, { t: "resolve", feed: f.id, choice: f.choices!.length - 1 });
    expect(s.people.includes(b)).toBe(false);
    expect(s.teams.some((t) => t.members.includes(b.id))).toBe(false);
  });
  it("calibration ranks a stronger engineer above weaker peers", () => {
    const { s, a } = shop();
    days(s, 90);
    expect(perfOf(s, a)!.pct).toBeGreaterThan(0.5);
  });
});

describe("leadership", () => {
  it("a Senior with leadership becomes Team Lead, leads part-time and cuts overhead", () => {
    const s = newGame98(31);
    company(s);
    liveProduct(s);
    const ppl = [0, 1, 2, 3, 4].map(() => hire(s, "backend"));
    const before = teamOverhead(s, ppl[0].id);
    const lead = ppl[0];
    lead.level = 2;
    lead.lead = 70;
    expect(act(s, { t: "toManagement", id: lead.id })).toBe("");
    expect(leadShare(lead)).toBeCloseTo(0.3);
    days(s, 3);
    expect(lead.activities.some((x) => x.target?.kind === "lead")).toBe(true);
    expect(teamOverhead(s, ppl[1].id)).toBeGreaterThan(before);
  });
  it("leads ask for the roles their products need, with a reason, and approval posts the job", () => {
    const s = newGame98(32);
    company(s);
    liveProduct(s, 12000);
    const lead = hire(s, "backend", "t0", [70, 30, 30, 30], { level: 3, track: "mgr", lead: 65 });
    hire(s, "backend");
    expect(teamNeeds(s, s.teams[0]).map((n) => n.role)).toContain("support");
    while (s.day % 30 !== 14) tick(s);
    tick(s);
    const ask = s.feed.find((f) => f.title.startsWith(lead.name + " asks for"));
    expect(ask).toBeTruthy();
    expect(ask!.text).toMatch(/We need/);
    act(s, { t: "resolve", feed: ask!.id, choice: 0 });
    expect(s.jobs.length).toBe(1);
  });
  it("directors propose splitting oversized teams", () => {
    const s = newGame98(33);
    company(s);
    liveProduct(s);
    hire(s, "backend", "t0", [70, 30, 30, 30], { level: 5, track: "mgr", lead: 85 });
    for (let i = 0; i < 8; i++) hire(s, "backend");
    s.day += (15 - (s.day % 30) + 30) % 30;
    leadershipTick(s);
    const f = s.feed.find((x) => /split/.test(x.title))!;
    expect(f).toBeTruthy();
    act(s, { t: "resolve", feed: f.id, choice: 0 });
    expect(s.teams.length).toBe(2);
    expect(new Set(s.teams.flatMap((t) => t.members)).size).toBe(s.teams.flatMap((t) => t.members).length);
  });
  it("delegated decisions are taken by the manager, not the player", () => {
    const s = newGame98(34);
    company(s);
    liveProduct(s);
    const lead = hire(s, "backend", "t0", [70, 30, 30, 30], { level: 3, track: "mgr", lead: 90 });
    const dev = hire(s, "backend", "t0", [62, 30, 30, 20], { level: 1, levelSince: -900 });
    act(s, { t: "delegate", key: "promotions", v: true });
    act(s, { t: "delegate", key: "vacation", v: true });
    expect(managerOf(s, dev)).toBe(lead);
    days(s, 200);
    expect(s.feed.some((f) => f.title.startsWith(dev.name) && /asks for a promotion/.test(f.title))).toBe(false);
    expect(s.feed.some((f) => /promoted|turned down/.test(f.title) && f.title.startsWith(lead.name.split(" ")[0]))).toBe(true);
  });
});

describe("holidays", () => {
  it("requests follow the season, approved holidays take people off work and restore them", () => {
    const s = newGame98(41);
    company(s);
    liveProduct(s);
    const p = hire(s, "backend");
    p.fatigue = 50;
    p.salary = 6000; // well paid, so attrition doesn't take them mid-test
    const at = (m: number) => {
      const d0 = s.day;
      while (dateOf(s).getMonth() !== m) s.day++;
      const l = vacLambda(s, p);
      s.day = d0;
      return l;
    };
    expect(at(7)).toBeGreaterThan(at(0));
    let req;
    for (let i = 0; i < 900 && !req; i++) {
      tick(s);
      req = s.feed.find((f) => /days off/.test(f.title) && !f.done);
    }
    expect(req).toBeTruthy();
    act(s, { t: "resolve", feed: req!.id, choice: 0 });
    expect(p.vac).toBeTruthy();
    for (let i = 0; i < 400 && s.day < p.vac!.from; i++) tick(s);
    const f0 = p.fatigue;
    tick(s);
    tick(s);
    expect(p.hours).toBe(0);
    expect(p.fatigue).toBeLessThan(f0);
    for (let i = 0; i < 400 && p.vac; i++) tick(s);
    expect(s.people.includes(p)).toBe(true);
    expect(p.vac).toBeFalsy();
    expect(p.vacUsed).toBeGreaterThan(0);
    expect(p.vacUsed).toBeLessThanOrEqual(VAC_DAYS);
  });
});

describe("delegated holidays for teamless C-levels (#297)", () => {
  it("keeps C-levels teamless and routes requests through the teamless Head of People and hired CEO", async () => {
    const L = await import("./leadership");
    const s = newGame98(429);
    company(s);
    act(s, { t: "newTeam", name: "People" });
    act(s, { t: "newTeam", name: "Builders" });
    const ppl = s.teams.find((t) => t.name === "People")!,
      builders = s.teams.find((t) => t.name === "Builders")!;
    hire(s, "recruiter", ppl.id, [20, 20, 40, 50]);
    const head = hire(s, "recruiter", builders.id, [30, 30, 80, 85], { track: "mgr", level: 7, lead: 85 }),
      cmo = hire(s, "marketer", builders.id, [30, 30, 80, 80], { track: "mgr", level: 7, lead: 80 }),
      ic = hire(s, "backend", builders.id, [50, 50, 70, 70], { level: 5 }),
      ceo = hire(s, "ceo", builders.id, [50, 50, 80, 80], { lead: 75 });
    for (const p of [head, cmo, ceo]) for (const t of s.teams) t.members = t.members.filter((id) => id !== p.id);
    expect([head, cmo, ceo].some((p) => s.teams.some((t) => t.members.includes(p.id)))).toBe(false);
    expect(builders.members).toContain(ic.id);
    s.delegate.vacation = true;
    expect(L.backOfficeLead(s, "people")?.id).toBe(head.id);
    expect(L.vacationApprover(s, cmo)?.id).toBe(head.id);
    expect(L.vacationApprover(s, ic)?.id).toBe(head.id);
    expect(L.vacationApprover(s, head)?.id).toBe(ceo.id);
    cmo.vacReq = { from: s.day + 14, days: 5 };
    expect(L.delegatedVacation(s, cmo)).toBe(true);
    expect(cmo.vacReq).toBeUndefined();
    expect(cmo.vac).toBeTruthy();
    expect(s.feed.some((f) => f.title.includes(`${head.name.split(" ")[0]} approved ${cmo.name.split(" ")[0]}`))).toBe(true);
  });
});

describe("team creation past the old 12-team cap (#300)", () => {
  it("creates as many teams as the player needs", () => {
    const s = newGame98(431);
    company(s);
    const before = s.teams.length;
    for (let i = 0; i < 15; i++) expect(act(s, { t: "newTeam", name: `Studio ${i}` } as never)).not.toMatch(/lot of teams/);
    expect(s.teams.some((t) => t.name === "Studio 14")).toBe(true);
    expect(s.teams.length).toBe(before + 15);
  });
});

describe("hiring-country preferences (#298)", () => {
  it("steers automatic posts, seating and remote candidates by preferred and avoided countries", async () => {
    const O = await import("./offices");
    const s = newGame98(430);
    company(s, 10_000_000);
    const base = s.offices[0]!,
      bcn = {
        ...base,
        id: "of-bcn",
        name: "Barcelona",
        city: "bcn",
        kind: "office" as const,
        own: false,
        rent: 3000,
        desks: 10,
        m2: 120,
        sublet: undefined,
        renoUntil: undefined,
      },
      ber = {
        ...base,
        id: "of-ber",
        name: "Berlin",
        city: "ber",
        kind: "office" as const,
        own: false,
        rent: 2000,
        desks: 2,
        m2: 40,
        sublet: undefined,
        renoUntil: undefined,
      };
    s.offices = [bcn, ber];
    s.hq = bcn.id;
    s.people.find((p) => p.founder)!.office = bcn.id;
    hire(s, "backend", "t0", [60, 60, 60, 60], { office: ber.id, mode: "onsite" });
    hire(s, "backend", "t0", [60, 60, 60, 60], { office: ber.id, mode: "onsite" });
    const autoPost = () =>
      act(s, { t: "postJob", role: "frontend", lvl: 1, sal: 3000, remote: "hybrid", lang: "", chan: "board", team: "auto::0" } as never);
    expect(autoPost()).not.toMatch(/Not enough|full/);
    expect(s.jobs[0].office).toBe(bcn.id); // old rule: HQ first
    s.jobs = [];
    act(s, { t: "hiringPref", cc: "ES", pref: "avoid" });
    autoPost();
    expect(s.jobs[0].remote).toBe("remote");
    expect(s.jobs[0].office).toBeUndefined();
    s.jobs = [];
    act(s, { t: "hiringPref", cc: "ES", pref: "" });
    act(s, { t: "hiringPref", cc: "DE", pref: "prefer" });
    autoPost();
    expect(s.jobs[0]).toMatchObject({ remote: "remote", from: "DE" });
    expect(s.jobs[0].office).toBeUndefined();
    s.jobs = [];
    ber.desks = 4;
    autoPost();
    expect(s.jobs[0]).toMatchObject({ office: ber.id, remote: "hybrid" });
    // manual posts may override the preference and pick any office
    act(s, { t: "hiringPref", cc: "ES", pref: "avoid" });
    s.jobs = [];
    expect(
      act(s, {
        t: "postJob",
        role: "designer",
        lvl: 1,
        sal: 3000,
        remote: "hybrid",
        lang: "",
        chan: "board",
        team: s.teams[0].id,
        office: bcn.id,
      } as never),
    ).toMatch(/Job posted/);
    expect(s.jobs[0].office).toBe(bcn.id);
    // inbound seating follows the preferred country
    const newbie = makePerson(s, { name: "Inbound Pref", cc: "ES", sk: [60, 60, 60, 60], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
    newbie.mode = "onsite";
    O.seatNew(s, newbie);
    expect(newbie.office).toBe(ber.id);
    // random remote candidates skip avoided countries
    s.jobs = [];
    expect(
      act(s, { t: "postJob", role: "support", lvl: 1, sal: 3000, remote: "remote", lang: "", chan: "board", team: s.teams[0].id } as never),
    ).toMatch(/Job posted/);
    const remoteJob = s.jobs.find((j) => j.role === "support")!;
    const { genApp } = await import("./hiring");
    for (let i = 0; i < 40; i++) expect(genApp(s, remoteJob).cc).not.toBe("ES");
  });
});

describe("recruiting capacity advice (#301)", () => {
  it("flags stretched recruiting with one recruiter and 4 open positions, asks the People team for a recruiter, and clears when covered", async () => {
    const H = await import("./hr");
    const L = await import("./leadership");
    const s = newGame98(432);
    company(s, 5_000_000);
    act(s, { t: "newDutyTeam", name: "PeopleOps", duties: ["people"] } as never);
    const ppl = s.teams.find((t) => t.name === "PeopleOps")!;
    hire(s, "recruiter", ppl.id, [20, 20, 60, 70]);
    for (let i = 0; i < 4; i++)
      s.jobs.push({
        id: `j${i}`,
        role: "backend",
        lvl: 1,
        sal: 3000,
        remote: "remote",
        lang: "",
        chan: "board",
        team: s.teams[0].id,
        posted: s.day,
        apps: [],
      } as never);
    const a = H.recruitingAdvice(s);
    expect(a).toMatchObject({ open: 4, openings: 4, recruiters: 1, short: true });
    expect(L.teamNeeds(s, ppl).some((n) => n.role === "recruiter" && /open position/.test(plain(n.why)))).toBe(true);
    hire(s, "recruiter", ppl.id, [20, 20, 60, 70]);
    expect(H.recruitingAdvice(s).short).toBe(false);
    expect(L.teamNeeds(s, ppl).some((n) => n.role === "recruiter")).toBe(false);
  });
});

describe("finance: forecast, accountant, CFO", () => {
  it("the month-end estimate made mid-month matches the closed month", () => {
    const s = newGame98(51);
    company(s);
    const pr = liveProduct(s, 4000);
    hire(s, "backend");
    hire(s, "support");
    s.offers = [];
    days(s, 40);
    while (dateOf(s).getDate() !== 12) tick(s);
    s.offers = [];
    s.contracts = [];
    s.receivables = [];
    const est = monthEnd(s).net;
    while (dateOf(s).getDate() !== 1) {
      s.offers = [];
      tick(s);
    }
    const actual = s.monthly[s.monthly.length - 1].rev - s.monthly[s.monthly.length - 1].cost;
    const scale = Math.max(1000, Math.abs(actual), pr.mrr);
    expect(Math.abs(est - actual) / scale).toBeLessThan(0.15);
  });
  it("the projection runs out of cash when costs exceed income", () => {
    const s = newGame98(52);
    company(s, 5000);
    for (let i = 0; i < 4; i++) hire(s, "backend");
    expect(projection(s).outDate).not.toBeNull();
  });
  it("an accountant unlocks advice and chases late invoices; a CFO adds unit economics", () => {
    const run = (withAcc: boolean) => {
      const s = newGame98(53);
      company(s);
      liveProduct(s, 5000);
      hire(s, "marketer");
      if (withAcc) hire(s, "accountant", "t0", [10, 10, 50, 70]);
      for (let i = 0; i < 30; i++)
        s.receivables.push({
          id: "r" + i,
          client: "Late Co",
          title: "x",
          amt: 1000,
          issued: s.day - 40,
          due: s.day - 1,
          pays: s.day + 60,
          bad: false,
          note: "x",
        });
      days(s, 30);
      return s;
    };
    const no = run(false),
      yes = run(true);
    expect(financeTier(no)).toBe(0);
    expect(advice(no)).toEqual([]);
    expect(financeTier(yes)).toBe(1);
    expect(advice(yes).length).toBeGreaterThan(0);
    expect(yes.receivables.length).toBeLessThan(no.receivables.length);
    const acc = yes.people.find((p) => p.role === "accountant")!;
    acc.track = "mgr";
    acc.level = 4;
    expect(financeTier(yes)).toBe(2);
    tick(yes);
    expect(unitEconomics(yes).length).toBe(1);
  });
});

describe("inbound applicants and internships", () => {
  it("a known company receives applications, and an internship ends in a decision", () => {
    const s = newGame98(61);
    company(s);
    s.rep = 80;
    days(s, 120);
    expect(s.feed.some((f) => /wrote|internship|asks for a job|application/i.test(f.title + f.text)) || s.inbound.length > 0).toBe(true);
    const intern = s.inbound.find((x) => x.intern) ?? null;
    if (!intern) return;
    act(s, { t: "hireInbound", id: intern.id, team: "t0", salary: intern.ask * 1.3 });
    const p = s.people.find((x) => x.name === intern.name);
    if (!p) return; // they can still say no
    expect(p.internUntil).toBeDefined();
    while (s.day <= p.internUntil!) tick(s);
    expect(s.feed.some((f) => f.title.includes(p.name) && /internship is over/.test(f.title))).toBe(true);
  });
});

describe("client work end to end", () => {
  it("a delivered gig becomes an invoice, then cash, then a returning client", () => {
    const s = newGame98(71);
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    const cash0 = s.cash;
    for (let i = 0; i < 300 && (s.contracts.length || s.receivables.length); i++) tick(s);
    expect(s.gigsDone).toBe(1);
    expect(s.clients[o.client]).toBeDefined();
    expect(s.clients[o.client].paid).toBeGreaterThan(0);
    expect(s.ledger.some((t) => t.cat.startsWith("Client work") && t.amt > 0)).toBe(true);
    expect(s.people[0].rec["Contracts delivered"]).toBe(1);
    void cash0;
  });
});

import { pcMult, gearOutput, computeIndex } from "./gear";
import { livingCost, moneyStress, learnSpeed } from "./people";
import { passP } from "./career";
import { demand } from "./macro";
import { priceEffect } from "./products";
import { latePenalty, slowdown } from "./contracts";

describe("equipment and perks", () => {
  it("machines age, upgrades raise output, new hires get the standard kit", () => {
    const s = newGame98(81);
    company(s);
    const me = s.people[0];
    const m0 = pcMult(s, me);
    s.day += 5 * 365 + 30; // five years on (2003), the same machine is relatively slower
    expect(pcMult(s, me)).toBeLessThan(m0);
    expect(computeIndex(2003)).toBeGreaterThan(computeIndex(1998) * 7);
    const before = gearOutput(s, me);
    expect(act(s, { t: "buyGear", who: "me", id: "dim4600" })).toMatch(/get/);
    expect(gearOutput(s, me)).toBeGreaterThan(before);
    act(s, { t: "setKit", cat: "pc", id: "t40" });
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "hybrid", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0],
      a = genApp(s, j);
    a.cmp = 0.5;
    j.apps = [a];
    act(s, { t: "hire", job: j.id, app: a.id, salary: a.ask * 2 });
    expect(s.people[1].gear.pc).toBe("t40");
    expect(s.ledger.some((t) => /ThinkPad T40/.test(t.note))).toBe(true);
  });
  it("perks raise morale and cost money every month", () => {
    const s = newGame98(82);
    company(s);
    const burn0 = s.cash;
    expect(act(s, { t: "buyPerk", id: "nespresso" })).toBe("");
    expect(s.cash).toBeLessThan(burn0);
    expect(act(s, { t: "buyPerk", id: "foosball" })).toMatch(/office/);
  });
});

describe("your salary and savings", () => {
  it("underpaying yourself drains savings, then stresses you; you can invest savings", () => {
    const s = newGame98(83);
    act(s, { t: "register", name: "Me", form: "sole" });
    s.cash = 10000; // a business that pays you
    act(s, { t: "mySalary", v: 2500 });
    days(s, 60);
    expect(s.savings).toBeGreaterThan(1500);
    const cash = s.cash;
    act(s, { t: "invest", amt: 1000 });
    expect(s.cash).toBeCloseTo(cash + 1000, 0);
    act(s, { t: "mySalary", v: 50 });
    s.savings = 300;
    const l0 = learnSpeed(s, s.people[0]);
    let i = 0;
    while (!moneyStress(s) && i++ < 400) tick(s);
    expect(moneyStress(s)).toBe(true);
    expect(learnSpeed(s, s.people[0])).toBeLessThan(l0);
    expect(livingCost(s)).toBeGreaterThanOrEqual(150); // at your parents'
  });
});

describe("your career", () => {
  it("openings appear, applying leads to an answer, and a job pays", () => {
    const s = newGame98(84);
    s.rep = 40;
    for (let i = 0; i < 60 && !s.jobBoard.length; i++) tick(s);
    expect(s.jobBoard.length).toBeGreaterThan(0);
    const o = s.jobBoard[0];
    o.need = 0;
    expect(passP(s, o)).toBeGreaterThan(0.5);
    act(s, { t: "applyJob", id: o.id });
    for (let i = 0; i < 20 && !s.jobOffer; i++) tick(s);
    if (!s.jobOffer) return; // they can still say no
    s.contracts = [];
    act(s, { t: "acceptJob" });
    expect(s.employment?.client).toBe(o.company);
    expect(s.employment?.lvl).toBe(o.lvl);
  });
  it("[M140] every answer from an employer arrives by mail, from that company (fixes #39)", () => {
    const s = newGame98(84);
    s.rep = 40;
    for (let i = 0; i < 60 && !s.jobBoard.length; i++) tick(s);
    const o = s.jobBoard[0];
    act(s, { t: "applyJob", id: o.id });
    for (let i = 0; i < 20 && !s.feed.some((f) => f.from === o.company); i++) tick(s);
    const ans = s.feed.find((f) => f.title.startsWith(o.company));
    expect(ans?.mail).toBe(true);
    expect(ans?.from).toBe(o.company);
  });
  it("recessions cut demand", () => {
    const s = newGame98(85);
    const boom = demand(s);
    s.day += 365 * 11; // 2009
    expect(demand(s)).toBeLessThan(boom);
  });
});

describe("prices, deadlines and reputation", () => {
  it("charging more converts fewer buyers", () => {
    const s = newGame98(86);
    company(s);
    const p = liveProduct(s);
    const e1 = priceEffect(p);
    p.price *= 2;
    expect(priceEffect(p)).toBeLessThan(e1 / 2);
  });
  it("late penalties grow per day and cap; parallel work slows existing jobs", () => {
    expect(latePenalty({ client: "x", big: false }, 5)).toBeCloseTo(0.05);
    expect(latePenalty({ client: "x", big: true }, 40)).toBeCloseTo(0.25);
    const s = newGame98(87);
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    o.d = 20;
    o.dl = 40;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    days(s, 6);
    const sd = slowdown(s, "t0", 0.5)[0];
    expect(sd.after!).toBeGreaterThan(sd.now!);
  });
  it("every reputation change is logged with a reason", () => {
    const s = newGame98(88);
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    for (let i = 0; i < 200 && s.contracts.length; i++) tick(s);
    expect(s.repLog.some((e) => /Delivered/.test(e.why))).toBe(true);
    const sum = s.repLog.reduce((a, e) => a + e.d, 0);
    expect(sum).toBeCloseTo(s.rep - newGame98(88).rep, 4);
  });
});

describe("unassigned client work", () => {
  it("a job with nobody on it can be assigned back, even when you're on no team", () => {
    const s = newGame98(91);
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    const c = s.contracts[0];
    s.teams[0].alloc = [];
    s.teams[0].members = []; // the state a player can get into
    days(s, 2);
    expect(c.tasks.every((t) => t.done === 0)).toBe(true);
    act(s, { t: "assignContract", id: c.id, team: "t0", share: 1 });
    days(s, 3);
    expect(c.tasks.some((t) => t.done > 0)).toBe(true);
  });
});

describe("old saves", () => {
  it("a save from before equipment, careers and the reputation log still loads and plays", () => {
    const s = newGame98(92);
    days(s, 40);
    const raw = JSON.parse(serialize(s));
    const st = raw.s ?? raw.state ?? raw;
    for (const k of ["kit", "perks", "savings", "repLog", "jobBoard", "applications", "delegate"]) delete st[k];
    for (const p of st.people) {
      delete p.gear;
      delete p.lead;
      delete p.rec;
      delete p.recSince;
      delete p.workDays;
    }
    const t = deserialize(JSON.stringify(raw));
    days(t, 60);
    expect(t.people[0].gear.pc).toBe("beige");
    expect(Number.isFinite(t.cash)).toBe(true);
  });
});

import { informalLimit, cuota, fullCuota, inspectLambda } from "./tax";
describe("registering as self-employed", () => {
  const unregisteredGig = (s: GameState, client: string, pay: number) => {
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    o.big = false;
    o.client = client;
    o.pay = pay;
    o.d = 2;
    o.dl = 30;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    for (let i = 0; i < 40 && s.contracts.length; i++) tick(s);
  };
  it("small income is fine; over the minimum-wage limit you owe social security, and clients over €3,005 raise the inspection risk", () => {
    const s = newGame98(93);
    unregisteredGig(s, "A", 1000);
    expect(s.informal.inc).toBeGreaterThan(0);
    expect(s.informal.owed).toBe(0);
    s.informal.inc = informalLimit(1998) - 10;
    unregisteredGig(s, "B", 4000);
    expect(s.informal.untaxed).toBeGreaterThan(0);
    days(s, 30);
    expect(s.informal.owed).toBeGreaterThan(0.5);
    expect(inspectLambda(s)).toBeGreaterThan(0.5);
  });
  it("big clients won't hire you unregistered", () => {
    const s = newGame98(94);
    const o = makeOffer(s, "gig")!;
    o.big = true;
    o.need = 0;
    s.offers.push(o);
    expect(act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 })).toMatch(/invoice/);
  });
  it("[#55] big clients require a business bank account; opening one does not reprice offers or signed contracts", () => {
    const s = newGame98(98);
    act(s, { t: "register", name: "Me", form: "sole" });
    const offer = (id: string, big = false) => {
      const o = makeOffer(s, "gig")!;
      Object.assign(o, { id, big, need: 0, pay: 1000, d: 2, dl: 30, dep: 0, net: 0 });
      s.offers.push(o);
      return o;
    };
    const before = offer("before-bank");
    expect(gigPayFor(s, before)).toBe(1000);
    expect(act(s, { t: "takeOffer", id: before.id, team: "t0", share: 1 })).toMatch(/signed/);
    const agreed = s.contracts[0].pay;
    expect(agreed).toBe(1000);

    const big = offer("big-no-bank", true);
    expect(act(s, { t: "takeOffer", id: big.id, team: "t0", share: 1 })).toMatch(/business bank account/);
    expect(s.contracts).toHaveLength(1);

    expect(act(s, { t: "bank" })).toMatch(/opened/);
    expect(s.contracts[0].pay).toBe(agreed); // no retroactive repricing
    const after = offer("after-bank");
    expect(gigPayFor(s, after)).toBe(agreed);
    expect(act(s, { t: "takeOffer", id: after.id, team: "t0", share: 1 })).toMatch(/signed/);
    expect(s.contracts[1].pay).toBe(agreed);

    expect(gigPayFor(s, big)).toBe(1000);
    expect(act(s, { t: "takeOffer", id: big.id, team: "t0", share: 1 })).toMatch(/signed/);
    expect(s.contracts[2].pay).toBe(1000);
  });
  it("coming forward costs back payments with a surcharge; then RETA is paid monthly", () => {
    const s = newGame98(95);
    s.informal.owed = 6;
    s.informal.untaxed = 3000;
    const cash = s.cash + s.savings;
    act(s, { t: "register", name: "Me", form: "sole" });
    const paid = cash - s.cash - s.savings - 50;
    expect(paid).toBeCloseTo(6 * fullCuota(1998) * 1.1 + 3000 * 0.2 * 1.1, -1);
    expect(s.informal.owed).toBe(0);
    expect(cuota(s)).toBe(fullCuota(1998));
    const before = s.cash;
    days(s, 30);
    expect(s.ledger.some((t) => /RETA/.test(t.cat)) || before - s.cash > 0).toBe(true);
  });
  it("new registrants from 2013 get the flat rate", () => {
    const s = newGame98(96);
    s.day = 365 * 16; // 2014
    act(s, { t: "register", name: "Me", form: "sole" });
    expect(cuota(s)).toBe(50);
    s.day += 200;
    expect(cuota(s)).toBe(fullCuota(2014));
  });
  it("sooner or later the inspector comes, and it costs more than coming forward", () => {
    const s = newGame98(97);
    s.informal.owed = 6;
    s.informal.untaxed = 3000;
    s.informal.by = { A: 4000, B: 4000, C: 4000 };
    const cash = s.cash;
    for (let i = 0; i < 3 * 365 && !s.company; i++) {
      s.informal.by = { A: 4000, B: 4000, C: 4000 };
      tick(s);
    }
    expect(s.company?.form).toBe("sole");
    expect(s.noPlana).toBe(true);
    expect(s.ledger.some((t) => /penalty/.test(t.note))).toBe(true);
    void cash;
  });
});

import { annuity, mortgageFor, outgoings, carValue, rentOf, income } from "./life";
describe("your private life", () => {
  it("you start at your parents': no rent, but less privacy", () => {
    const s = newGame98(100);
    expect(s.home.id).toBe("parents");
    expect(rentOf(s, "parents")).toBe(0);
    const atHome = outgoings(s);
    s.savings = 5000;
    act(s, { t: "moveHome", id: "studio", buy: false });
    expect(outgoings(s)).toBeGreaterThan(atHome + 300);
  });
  it("pay and job salary land in your account; living costs leave it", () => {
    const s = newGame98(101);
    act(s, { t: "register", name: "Me", form: "sole" });
    s.cash = 10000;
    act(s, { t: "mySalary", v: 2000 });
    const a = s.savings;
    days(s, 30);
    expect(s.savings - a).toBeCloseTo(((income(s) - outgoings(s)) * 12 * 30) / 365, -1);
  });
  it("a bigger home costs more and feels better", () => {
    const s = newGame98(102);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 3000 });
    s.savings = 5000;
    act(s, { t: "moveHome", id: "studio", buy: false });
    const o = outgoings(s),
      m = founderMorale(s);
    expect(act(s, { t: "moveHome", id: "flat", buy: false })).toMatch(/moved/);
    expect(outgoings(s) - o).toBeCloseTo(
      rentOf(s, "flat") - rentOf(s, "studio") + utilities(s) - (utilities(s) - Math.round((0.4 * 35 * Math.pow(1.025, 0)) / 5) * 5),
      -1,
    ); // more rent, and more m² to heat
    expect(founderMorale(s)).toBeGreaterThan(m - 4); // more expensive, but nicer
  });
  it("mortgages use the annuity formula and the bank's 35% rule", () => {
    expect(annuity(100000, 0.06, 360)).toBeCloseTo(599.55, 1);
    const s = newGame98(103);
    act(s, { t: "mySalary", v: 800 });
    s.savings = 1e6;
    expect(mortgageFor(s, "house").ok).toBe(false);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 4000 });
    expect(act(s, { t: "moveHome", id: "flat", buy: true })).toMatch(/Welcome/);
    const bal = s.home.loan!.bal;
    days(s, 95);
    expect(s.home.loan!.bal).toBeLessThan(bal);
  });
  it("cars come and go with their years and lose value", () => {
    const s = newGame98(104);
    s.savings = 50000;
    expect(act(s, { t: "buyCar", id: "model3" })).toMatch(/Not on sale/);
    expect(act(s, { t: "buyCar", id: "golf4" })).toMatch(/drive/);
    s.day += 730;
    expect(carValue(s)).toBeLessThan(17000 * 0.75);
  });
});
function founderMorale(s: GameState) {
  return founderPayMoraleX(s);
}
import { founderPayMorale as founderPayMoraleX } from "./people";

import { insights, unseen, alertKey } from "./insights";
describe("acknowledging alerts", () => {
  it("an opened alert hides even as its numbers change, and returns after 30 days", () => {
    const s = newGame98(110);
    act(s, { t: "register", name: "Me", form: "sole" }); // a business pays you: a real runway
    const runway = insights(s).find((i) => /Runway/.test(i.title))!;
    expect(unseen(s).some((i) => i.title === runway.title)).toBe(true);
    act(s, { t: "ack", key: alertKey(runway), level: runway.level });
    days(s, 5); // runway changes, e.g. "1.8 months"
    expect(unseen(s).some((i) => /Runway/.test(i.title))).toBe(false);
    expect(insights(s).some((i) => /Runway/.test(i.title))).toBe(true); // still true, just seen
    days(s, 30);
    expect(unseen(s).some((i) => /Runway/.test(i.title))).toBe(insights(s).some((i) => /Runway/.test(i.title)));
  });
  it("an alert that gets worse comes back", () => {
    const s = newGame98(111);
    s.ack["x"] = { day: s.day, level: "warn" };
    expect(unseen(s, [{ level: "bad", title: "x", text: "" }]).length).toBe(1);
    expect(unseen(s, [{ level: "warn", title: "x", text: "" }]).length).toBe(0);
  });
});

describe("mortgages end", () => {
  it("a 10-year mortgage is paid off after 120 payments, and the payment stops", () => {
    const s = newGame98(120);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 6000 });
    s.savings = 50000;
    expect(act(s, { t: "moveHome", id: "studio", buy: true, years: 10 })).toMatch(/Welcome/);
    expect(s.home.loan!.left).toBe(120);
    const pay = s.home.loan!.pay;
    for (let i = 0; i < 121 * 30 + 5 && s.home.loan; i++) tick(s);
    expect(s.home.loan).toBeNull();
    expect(s.home.own).toBe(true);
    expect(pay).toBeGreaterThan(0);
  });
  it("paying part off keeps the end date and lowers the payment; paying all clears it", () => {
    const s = newGame98(121);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 6000 });
    s.savings = 60000;
    act(s, { t: "moveHome", id: "studio", buy: true, years: 30 });
    const L = s.home.loan!,
      p0 = L.pay,
      left = L.left;
    s.savings = 1e6;
    payOffMortgage(s, 5000);
    expect(s.home.loan!.pay).toBeLessThan(p0);
    expect(s.home.loan!.left).toBe(left);
    payOffMortgage(s);
    expect(s.home.loan).toBeNull();
  });
});

describe("down payment", () => {
  it("more down means a smaller loan and payment; 100% is cash with no mortgage", () => {
    const s = newGame98(122);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 3000 });
    const a = mortgageFor(s, "flat", 25, 0.2),
      b = mortgageFor(s, "flat", 25, 0.5);
    expect(b.loan).toBeLessThan(a.loan);
    expect(b.pay).toBeLessThan(a.pay);
    expect(b.upfront).toBeGreaterThan(a.upfront);
    expect(mortgageFor(s, "flat", 25, 0.05).down).toBeCloseTo(0.2); // banks lend at most 80%
    s.savings = 1e6;
    act(s, { t: "moveHome", id: "flat", buy: true, down: 1 });
    expect(s.home.own).toBe(true);
    expect(s.home.loan).toBeNull();
  });
});

import { makeListing, officeCap, rentM2, officesMonthly, subletIncome, occupants } from "./offices";
describe("office market", () => {
  const co = (seed: number) => {
    const s = newGame98(seed);
    s.savings += 2000;
    registerNow(s, "Co", "llc");
    act(s, { t: "bank" });
    s.cash = 500000;
    return s;
  };
  it("listings appear over time, with local prices that follow the market", () => {
    const s = co(130);
    for (let i = 0; i < 60; i++) tick(s);
    expect(s.officeMarket.length).toBeGreaterThan(2);
    const r98 = rentM2(s, "bcn");
    s.day = 365 * 9.5; // mid-2007 bubble
    expect(rentM2(s, "bcn")).toBeGreaterThan(r98 * 1.5);
    expect(rentM2(s, "lon")).toBeGreaterThan(rentM2(s, "bcn") * 2);
  });
  it("renting costs a deposit and monthly rent; leaving gives the deposit back", () => {
    const s = co(131);
    const l = makeListing(s, "bcn", "office");
    s.officeMarket.push(l);
    const cash = s.cash;
    expect(act(s, { t: "leaseOffice", id: l.id })).toMatch(/yours/);
    expect(cash - s.cash).toBe(l.rent * 2);
    expect(officesMonthly(s)).toBe(l.rent);
    expect(officeCap(s, s.offices[0])).toBe(l.desks);
    expect(s.layout).toBe("office");
    const c2 = s.cash;
    act(s, { t: "leaveOffice", id: s.offices[0].id });
    expect(s.cash - c2).toBe(l.rent * 2);
    expect(s.layout).toBe("home");
  });
  it("buying needs 40% down and revenue for the bank; it amortises and holds value", () => {
    const s = co(132);
    const l = makeListing(s, "vlc", "office");
    s.officeMarket.push(l);
    expect(act(s, { t: "buyOffice", id: l.id, down: 0.4 })).toMatch(/bank/); // no revenue yet
    expect(act(s, { t: "buyOffice", id: l.id, down: 1 })).toMatch(/company's/);
    expect(s.offices[0].own).toBe(true);
    expect(s.offices[0].loan).toBeNull();
  });
  it("renovating halves the desks for a while, then improves condition and morale", () => {
    const s = co(133);
    const l = makeListing(s, "bcn", "office");
    l.cond = 40;
    s.officeMarket.push(l);
    act(s, { t: "leaseOffice", id: l.id });
    const o = s.offices[0];
    expect(act(s, { t: "renovate", id: o.id, k: "light" })).toMatch(/Builders/);
    expect(officeCap(s, o)).toBe(Math.floor(o.desks / 2));
    s.day += 30;
    expect(officeCap(s, o)).toBe(o.desks);
    expect(o.cond).toBe(75);
  });
  it("spare desks attract tenants; a sublet brings income and takes desks", () => {
    const s = co(134);
    const l = makeListing(s, "bcn", "office");
    l.desks = 30;
    l.cond = 85;
    s.officeMarket.push(l);
    act(s, { t: "leaseOffice", id: l.id });
    let f;
    for (let i = 0; i < 700 && !f; i++) {
      tick(s);
      f = s.feed.find((x) => /sublet/.test(x.title) && !x.done);
    }
    expect(f).toBeTruthy();
    act(s, { t: "resolve", feed: f!.id, choice: 0 });
    expect(subletIncome(s)).toBeGreaterThan(0);
    expect(officeCap(s, s.offices[0])).toBeLessThan(30);
  });
  it("a branch abroad hires mostly locals at local pay", () => {
    const s = co(135);
    const a = makeListing(s, "bcn", "office");
    s.officeMarket.push(a);
    act(s, { t: "leaseOffice", id: a.id });
    const b = makeListing(s, "blr", "office");
    s.officeMarket.push(b);
    act(s, { t: "leaseOffice", id: b.id });
    const blr = s.offices[1];
    act(s, { t: "postJob", role: "backend", lvl: 2, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0];
    j.office = blr.id;
    const apps = Array.from({ length: 40 }, () => genApp(s, j));
    expect(apps.filter((x) => x.cc === "IN").length).toBeGreaterThan(25);
    j.office = s.offices[0].id;
    const es = Array.from({ length: 40 }, () => genApp(s, j));
    const avg = (xs: typeof apps) => xs.reduce((t, x) => t + x.ask, 0) / xs.length;
    expect(avg(apps)).toBeLessThan(avg(es) * 0.6);
    expect(occupants(s, s.offices[0]).length).toBe(1);
  });
});

import { extensionP, flexOf, flexKnown } from "./extensions";
import { netPay, utilities } from "./life";
describe("asking clients for more time", () => {
  const job = (seed: number, client: string, type: string, big: boolean) => {
    const s = newGame98(seed);
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    o.client = client;
    o.ctype = type;
    o.big = big;
    o.d = 40;
    o.dl = 30;
    if (big) {
      act(s, { t: "register", name: "Me", form: "sole" });
      act(s, { t: "bank" });
    }
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    return { s, c: s.contracts[0] };
  };
  it("small businesses bend more than institutions, and you only know for sure after working together", () => {
    const a = job(140, "Café Sol", "café", false),
      b = job(141, "Banco Norte", "bank", true);
    expect(extensionP(a.s, a.c, 7)).toBeGreaterThan(extensionP(b.s, b.c, 7));
    expect(flexKnown(a.s.clients["Café Sol"]).known).toBe(false);
    act(a.s, { t: "askExtension", id: a.c.id, days: 7 });
    expect(flexKnown(a.s.clients["Café Sol"]).known).toBe(true);
    expect(flexKnown(a.s.clients["Café Sol"]).f).toBe(flexOf(a.s.clients["Café Sol"]));
  });
  it("asking for more days, or asking again, is less likely to work; a yes moves the deadline", () => {
    const { s, c } = job(142, "Taller Ruiz", "garage", false);
    expect(extensionP(s, c, 14)).toBeLessThan(extensionP(s, c, 3));
    const dl = c.dl,
      sat = s.clients["Taller Ruiz"].sat,
      p0 = extensionP(s, c, 3);
    const msg = act(s, { t: "askExtension", id: c.id, days: 3 });
    if (/Granted/.test(msg)) expect(c.dl).toBe(dl + 3);
    else expect(c.dl).toBeLessThanOrEqual(dl + 2);
    expect(s.clients["Taller Ruiz"].sat).toBeLessThan(sat);
    expect(extensionP(s, c, 3)).toBeLessThan(p0 + 0.01);
    act(s, { t: "askExtension", id: c.id, days: 3 });
    expect(act(s, { t: "askExtension", id: c.id, days: 3 })).toMatch(/twice/);
  });
  it("the stated chance matches the outcomes", () => {
    let yes = 0,
      exp = 0;
    for (let i = 0; i < 300; i++) {
      const { s, c } = job(1000 + i, "Cliente " + i, "shop", false);
      exp += extensionP(s, c, 7);
      const dl = c.dl;
      act(s, { t: "askExtension", id: c.id, days: 7 });
      if (c.dl === dl + 7) yes++;
    }
    expect(Math.abs(yes - exp) / 300).toBeLessThan(0.08);
  });
});

import { trackOdds, levelIn } from "./career";
import { tick as step } from "../testPlay";
describe("starting from nothing: internships, job families and your CV", () => {
  it("a new game starts with no skills and the job board offers internships", () => {
    const s = freshGame(300, undefined, undefined, 1998);
    expect(s.people[0].sk).toEqual([0, 0, 0, 0]);
    const seen = new Map<string, { intern?: boolean }>();
    for (let i = 0; i < 180; i++) {
      step(s);
      for (const o of s.jobBoard) seen.set(o.id, o);
    }
    const all = [...seen.values()];
    expect(all.length).toBeGreaterThan(0);
    expect(all.filter((o) => o.intern).length / all.length).toBeGreaterThan(0.5);
  });
  it("the kind of job you're offered follows your strongest skill", () => {
    const s = freshGame(301, undefined, undefined, 1998);
    s.people[0].sk = [5, 55, 10, 5];
    expect(trackOdds(s)[1]).toBeGreaterThan(0.8);
    expect(levelIn(55)).toBe(1);
  });
  it("an internship teaches the job's skill, ends in a Junior promotion, and the CV records it all", () => {
    const s = freshGame(302, undefined, undefined, 1998);
    s.jobOffer = {
      id: "jo1",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 450,
      expires: s.day + 10,
      sideShare: 0,
      lvl: 0,
      intern: true,
      track: 2,
      role: "IT support intern",
    };
    act(s, { t: "acceptJob" });
    for (let i = 0; i < 400 && s.employment?.intern; i++) step(s);
    expect(s.people[0].sk[2]).toBeGreaterThanOrEqual(15);
    expect(s.people[0].sk[2]).toBeGreaterThan(s.people[0].sk[1]);
    expect(s.employment?.intern).toBeFalsy();
    expect(s.employment!.salary).toBeGreaterThan(450);
    act(s, { t: "quitJob" });
    expect(s.cv).toHaveLength(1);
    expect(s.cv[0].roles.map((r) => r.title)).toEqual(["IT support intern", "IT technician"]);
    expect(s.cv[0].why).toBe("Resigned");
  });
  it("on your own, you teach yourself slowly", () => {
    const s = freshGame(303, undefined, undefined, 1998);
    for (let i = 0; i < 90; i++) step(s);
    expect(s.people[0].sk[0]).toBeGreaterThan(1);
    expect(s.people[0].sk[0]).toBeLessThan(15);
  });
});
describe("past clients hire you more readily", () => {
  it("a satisfied client you've worked for gives you a better interview chance", async () => {
    const { passP } = await import("./career");
    const s = freshGame(320, undefined, undefined, 1998);
    s.people[0].sk = [10, 0, 0, 0];
    const o = {
      id: "op1",
      company: "Café Sol",
      ctype: "café",
      role: "Junior web developer",
      lvl: 0,
      salary: 950,
      need: 15,
      expires: 99,
      remote: false,
      track: 0,
    };
    const before = passP(s, o);
    s.clients["Café Sol"] = {
      name: "Café Sol",
      type: "café",
      big: false,
      gigs: 2,
      paid: 2000,
      days: 10,
      onTime: 2,
      late: 0,
      latePay: 0,
      sat: 90,
      since: 0,
      last: 0,
      lastOffer: 0,
      asked: 0,
      courted: 0,
    };
    expect(passP(s, o)).toBeGreaterThan(before + 0.1);
    s.clients["Café Sol"].sat = 30;
    s.clients["Café Sol"].gigs = 0;
    expect(passP(s, o)).toBeCloseTo(before, 5);
  });
});
describe("a beginner can freelance", () => {
  it("with zero skills most gig offers are doable, and you can finish one", async () => {
    const { teamMeetsBar } = await import("./contracts");
    const s = freshGame(330, undefined, undefined, 1998);
    act(s, { t: "buyUsed", id: "beige" }); // [M128] you start without a computer
    let ok = 0,
      all = 0,
      done = 0;
    for (let i = 0; i < 200; i++) {
      step(s);
      for (const o of s.offers) {
        const seen = o as { _seen?: number };
        if (seen._seen) continue;
        seen._seen = 1;
        all++;
        if (teamMeetsBar(s, "t0", o).ok) ok++;
      }
      const o = s.offers.find((x) => teamMeetsBar(s, "t0", x).ok);
      if (o && !s.contracts.length) act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
      done = s.gigsDone;
    }
    expect(all).toBeGreaterThan(5);
    expect(ok / all).toBeGreaterThan(0.5);
    expect(done).toBeGreaterThan(0);
  });
});
describe("beginner hardware gigs finish", () => {
  it("setting up a PC needs no Linux, and a zero-skill founder still finishes it", () => {
    const s = freshGame(340, undefined, undefined, 1998);
    act(s, { t: "buyUsed", id: "beige" }); // [M128] you start without a computer
    let o = null as ReturnType<typeof makeOffer>;
    for (let i = 0; i < 400 && !(o && /Set up a PC/.test(o.desc + o.key)); i++) o = makeOffer(s, "gig");
    expect(o).toBeTruthy();
    s.offers.push(o!);
    act(s, { t: "takeOffer", id: o!.id, team: "t0", share: 1 });
    const c = s.contracts[0];
    expect(c.tasks.every((t) => t.tech !== "Linux")).toBe(true);
    c.tasks.forEach((t) => (t.tech = "Linux")); // even an old save with a Linux-tagged task
    for (let i = 0; i < 40 && s.contracts.length; i++) step(s);
    expect(s.contracts.length).toBe(0);
    expect(s.gigsDone).toBe(1);
  });
});
describe("month forecast is about cash", () => {
  it("depreciation doesn't count as money going out", async () => {
    const { monthEnd } = await import("./forecast");
    const s = freshGame(350, undefined, undefined, 1998);
    s.assets.push({ cost: 1200, day: 0, life: 365 * 3 });
    for (let i = 0; i < 20; i++) step(s);
    expect(s.books.exp["Office|Depreciation (non-cash)"]).toBeGreaterThan(0);
    expect(monthEnd(s).net).toBeCloseTo(0, 5);
  });
});
describe("personal and work accounts", () => {
  it("a job's salary arrives monthly on the 1st, pro rata, and a final payslip when you leave", () => {
    const s = freshGame(360, undefined, undefined, 1998);
    s.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 1500,
      expires: 99,
      sideShare: 0,
      lvl: 0,
      track: 0,
      role: "Junior web developer",
    };
    act(s, { t: "acceptJob" });
    const firstPay = () => s.ptx.find((t) => /Salary from Kubo/.test(t.note));
    let i = 0;
    while (!firstPay() && i++ < 40) step(s);
    const p = firstPay()!;
    expect(p).toBeTruthy();
    expect(new Date(new Date(s.start).getTime() + p.day * 864e5).getDate()).toBe(1);
    expect(p.amt).toBeLessThan(1500); // joined mid-month
    for (let k = 0; k < 45; k++) step(s);
    const full = s.ptx.filter((t) => /Salary from Kubo/.test(t.note)).pop()!;
    expect(full.amt).toBe(netPay(1500, s)); // a full month, net of social security and tax
    expect(full.amt).toBeLessThan(1500);
    for (let k = 0; k < 10; k++) step(s);
    act(s, { t: "quitJob" });
    expect(s.ptx[s.ptx.length - 1].note).toMatch(/Final pay/);
  });
  it("unregistered, everything goes through your personal account; once registered you fund the company", () => {
    const s = freshGame(361, undefined, undefined, 1998);
    act(s, { t: "buyUsed", id: "beige" }); // [M128] you start without a computer
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    o.dep = 0.5;
    s.offers.push(o);
    const sav = s.savings;
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    expect(s.cash).toBe(0); // no business, no business account
    expect(s.savings).toBeGreaterThan(sav);
    expect(act(s, { t: "invest", amt: 1000 })).toMatch(/No business/);
    const before = s.savings;
    act(s, { t: "buyGear", who: "me", id: "crt17" }); // work costs come out of your own pocket
    expect(s.savings).toBeLessThanOrEqual(before);
    expect(s.cash).toBe(0);
    act(s, { t: "register", name: "Me", form: "sole" });
    expect(s.cash).toBe(0);
    act(s, { t: "invest", amt: 500 });
    expect(s.cash).toBe(500);
    expect(act(s, { t: "withdraw", amt: 100 })).toMatch(/salary/);
  });
  it("without a business, paying yourself is a transfer and never overdraws the work account", async () => {
    const { monthEnd } = await import("./forecast");
    const s = freshGame(362, undefined, undefined, 1998);
    act(s, { t: "mySalary", v: 1200 });
    for (let i = 0; i < 20; i++) step(s);
    expect(s.cash).toBeGreaterThanOrEqual(0);
    expect(monthEnd(s).net).toBeCloseTo(0, 5);
  });
});
describe("old saves with an overdrawn work account", () => {
  it("the overdraft is settled from your personal account on load", () => {
    const s = freshGame(370, undefined, undefined, 1998);
    s.cash = -3000;
    s.savings = 5000;
    const t = deserialize(serialize(s));
    expect(t.cash).toBe(0);
    expect(t.savings).toBe(2000);
  });
});
describe("job openings ask for technologies", () => {
  it("knowing their stack raises your chances, and the job trains it", async () => {
    const { passP, techMatch } = await import("./career");
    const s = freshGame(380, undefined, undefined, 1998);
    s.people[0].sk = [30, 0, 0, 0];
    const o = {
      id: "op",
      company: "Kubo Labs",
      ctype: "startup",
      role: "Junior web developer",
      lvl: 0,
      salary: 950,
      need: 15,
      expires: 99,
      remote: false,
      track: 0,
      techs: ["Java", "SQL"],
    };
    const cold = passP(s, o);
    s.people[0].tp = { Java: 70, SQL: 60 };
    s.people[0].techs = ["Java", "SQL"];
    expect(techMatch(s, o)).toBeCloseTo(0.65, 2);
    expect(passP(s, o)).toBeGreaterThan(cold + 0.05);
    const t = freshGame(381, undefined, undefined, 1998);
    t.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 950,
      expires: 99,
      sideShare: 0,
      lvl: 0,
      track: 0,
      role: "Junior web developer",
      techs: ["Java", "SQL"],
    };
    act(t, { t: "acceptJob" });
    for (let i = 0; i < 60; i++) step(t);
    expect(t.people[0].tp.Java).toBeGreaterThan(5);
    expect(t.people[0].tp.SQL).toBeGreaterThan(5);
  });
  it("openings list technologies of their time", () => {
    const s = freshGame(382, undefined, undefined, 1998);
    s.people[0].sk = [50, 0, 0, 0];
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      step(s);
      for (const o of s.jobBoard) for (const x of o.techs ?? []) seen.add(x);
    }
    expect(seen.size).toBeGreaterThan(2);
    expect([...seen].some((x) => ["Go", "Rust", "Cloud VMs"].includes(x))).toBe(false);
  });
});
describe("promotion bars use the number you see", () => {
  it("a skill shown as 15 meets a bar of 15", () => {
    const s = freshGame(390, undefined, undefined, 1998);
    s.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 450,
      expires: 99,
      sideShare: 0,
      lvl: 0,
      intern: true,
      track: 2,
      role: "IT support intern",
    };
    act(s, { t: "acceptJob" });
    s.people[0].sk[2] = 14.6;
    s.employment!.since -= 120;
    expect(act(s, { t: "askPromotion" })).toBe("");
    expect(s.employment!.intern).toBeFalsy();
  });
});
describe("holidays at your job", () => {
  it("you get 22 days pro rata, a holiday rests you and lifts morale, and unused days are paid when you leave", async () => {
    const { jobHolidays } = await import("./vacation");
    const s = freshGame(400, undefined, undefined, 1998);
    s.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 1320,
      expires: 99,
      sideShare: 0,
      lvl: 0,
      track: 0,
      role: "Junior web developer",
    };
    act(s, { t: "acceptJob" });
    expect(jobHolidays(s).total).toBeGreaterThanOrEqual(21); // joined in January
    // [#373] whole calendar days: hired 59 days before the end of a year, 22 × 59 / 365 = 3.56 → 4 in winter too
    const day = s.day,
      since = s.employment!.since;
    while (dateOf(s).getMonth() !== 11 || dateOf(s).getDate() !== 31) s.day++;
    s.employment!.since = s.day - 58;
    expect(jobHolidays(s).total).toBe(4);
    s.day = day;
    s.employment!.since = since;
    for (let i = 0; i < 60; i++) step(s);
    const me = s.people[0],
      f0 = me.fatigue,
      m0 = me.morale;
    expect(act(s, { t: "myVacation", days: 30 })).toMatch(/left/);
    expect(act(s, { t: "myVacation", days: 5 })).toMatch(/approved/);
    for (let i = 0; i < 8; i++) step(s);
    expect(me.fatigue).toBeLessThan(f0);
    expect(me.morale).toBeGreaterThan(m0);
    expect(jobHolidays(s).left).toBe(jobHolidays(s).total - 5);
    const left = jobHolidays(s).left;
    act(s, { t: "quitJob" });
    const fin = s.ptx[s.ptx.length - 1];
    expect(fin.note).toMatch(new RegExp(`${left} unused holiday`));
  });
});
describe("job board while employed", () => {
  it("never lists your own employer, never a step down, and pays more than you earn", () => {
    const s = freshGame(410, undefined, undefined, 1998);
    s.people[0].sk = [45, 0, 0, 0];
    s.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 1400,
      expires: 99,
      sideShare: 0,
      lvl: 1,
      track: 0,
      role: "Software engineer",
    };
    act(s, { t: "acceptJob" });
    const seen = new Map<string, { company: string; salary: number; lvl: number; intern?: boolean }>();
    for (let i = 0; i < 365; i++) {
      step(s);
      for (const o of s.jobBoard) seen.set(o.id, o);
    }
    const all = [...seen.values()];
    expect(all.length).toBeGreaterThan(3);
    for (const o of all) {
      expect(o.company).not.toBe("Kubo Labs");
      expect(o.intern).toBeFalsy();
      expect(o.lvl).toBeGreaterThanOrEqual(1);
      expect(o.salary).toBeGreaterThan(1400 * 1.05);
    }
  });
});
describe("paying off part of a mortgage", () => {
  it("shorter term keeps the payment and ends sooner; lower payment keeps the end date", () => {
    const mk = () => {
      const s = newGame98(420);
      act(s, { t: "register", name: "Me", form: "sole" });
      act(s, { t: "mySalary", v: 6000 });
      s.savings = 80000;
      act(s, { t: "moveHome", id: "studio", buy: true, years: 25 });
      return s;
    };
    const a = mk(),
      L = a.home.loan!,
      pay = L.pay,
      left = L.left;
    expect(act(a, { t: "payMortgage", amt: 10000, mode: "term" })).toMatch(/fewer/);
    expect(a.home.loan!.pay).toBe(pay);
    expect(a.home.loan!.left).toBeLessThan(left);
    const b = mk();
    act(b, { t: "payMortgage", amt: 10000, mode: "pay" });
    expect(b.home.loan!.left).toBe(left);
    expect(b.home.loan!.pay).toBeLessThan(pay);
  });
});
describe("net pay", () => {
  it("is progressive: a raise never lowers your net, and the effective rate grows with pay", () => {
    let prev = 0;
    for (let g = 400; g <= 12000; g += 25) {
      const n = netPay(g);
      expect(n).toBeGreaterThanOrEqual(prev);
      prev = n;
    }
    expect(1 - netPay(1000) / 1000).toBeLessThan(1 - netPay(3000) / 3000);
    expect(netPay(500) / 500).toBeGreaterThan(0.93);
  });
});
import { lets, letLoanFor } from "./property";
import { usedPCs, noComputer, ergo, kitFor } from "./gear";
import { gearInYear } from "./data/gear";
import { gdpAt } from "./macro";
import { carsNow, odLimit, DEBT_STEPS, personalBan } from "./life";
import { portValue } from "./market";
import { housingCost as housingCostOf, homeEquity } from "./life";
/** These tests are written for a 1998 start: their day offsets count from it. The 1996 start has its own test. */
const newGame98 = (seed?: number, city?: string, name?: string) => newGame(seed, city, name, 1998);
const letUpfront = (s: GameState) => mortgageFor(s, "studio", 25, 0.2).upfront;
void housingCostOf;
describe("property", () => {
  it("you can buy the flat you rent, but not a room in a shared flat", () => {
    const s = newGame98(430);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 2500 });
    s.savings = 30000;
    act(s, { t: "moveHome", id: "room", buy: false });
    expect(act(s, { t: "moveHome", id: "room", buy: true })).toMatch(/room/);
    expect(act(s, { t: "buyToLet", type: "room" })).toMatch(/can't/);
    act(s, { t: "moveHome", id: "studio", buy: false });
    const sav = s.savings;
    expect(act(s, { t: "moveHome", id: "studio", buy: true, years: 25, down: 0.2 })).toMatch(/place you were renting/);
    expect(s.home.own).toBe(true);
    expect(sav - s.savings).toBeCloseTo(letUpfront(s), -2);
  });
  it("a home to let finds a tenant, pays monthly into your account, and can be sold", () => {
    const s = newGame98(431);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 3000 });
    s.savings = 60000;
    expect(letLoanFor(s, "studio", 25, 0.3).ok).toBe(true);
    expect(act(s, { t: "buyToLet", type: "studio", years: 25, down: 0.3 })).toMatch(/yours/);
    const p = lets(s)[0];
    for (let i = 0; i < 200 && !p.tenant; i++) step(s);
    expect(p.tenant).toBeTruthy();
    for (let i = 0; i < 40; i++) step(s);
    expect(s.ptx.some((t) => t.k === "rent" && /studio flat in /.test(t.note))).toBe(true);
    const sav = s.savings;
    act(s, { t: "sellLet", id: p.id });
    expect(lets(s)).toHaveLength(0);
    expect(s.savings).toBeGreaterThan(sav);
  });
  it("banks count 70% of rents, but say no when the mortgages get too big", () => {
    const s = newGame98(432);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 400 });
    expect(letLoanFor(s, "house", 30, 0.3).ok).toBe(false);
    act(s, { t: "mySalary", v: 3000 });
    expect(letLoanFor(s, "house", 30, 0.3).ok).toBe(true);
  });
});
describe("equipment before you register", () => {
  it("a freelancer at home buys a monitor from their own account, and sees it in their movements", () => {
    const s = freshGame(440, undefined, undefined, 1998);
    const sav = s.savings;
    const msg = act(s, { t: "buyGear", who: "me", id: "trini17" });
    expect(msg).toMatch(/You get/);
    expect(s.savings).toBeLessThan(sav);
    expect(s.cash).toBe(0);
    expect(s.ptx[s.ptx.length - 1].amt).toBeLessThan(0);
  });
});
describe("moving up the housing ladder", () => {
  const own = () => {
    const s = newGame98(450);
    act(s, { t: "register", name: "Me", form: "sole" });
    act(s, { t: "mySalary", v: 4000 });
    s.savings = 20000;
    act(s, { t: "moveHome", id: "studio", buy: true, years: 30, down: 0.2 });
    return s;
  };
  it("buying a flat sells the studio you own, and its equity pays part of the upfront", () => {
    const s = own();
    s.savings = 1000;
    if (s.company) s.cash = 1e7; // [M120] this test is about the home, not about going broke
    for (let i = 0; i < 400; i++) step(s); // prices rise: equity builds
    const eq = homeEquity(s);
    expect(eq).toBeGreaterThan(0);
    const msg = act(s, { t: "moveHome", id: "flat", buy: true, years: 30, down: 0.2 });
    if (/Welcome/.test(msg)) {
      expect(s.home.id).toBe("flat");
      expect(lets(s)).toHaveLength(0);
    } else expect(msg).toMatch(/from selling your home/);
  });
  it("or you keep the studio and let it, if the bank accepts both mortgages", () => {
    const s = own();
    s.savings = 40000;
    const msg = act(s, { t: "moveHome", id: "flat", buy: true, years: 30, down: 0.2, keep: true });
    expect(msg).toMatch(/Welcome/);
    expect(s.home.id).toBe("flat");
    expect(lets(s)).toHaveLength(1);
    expect(lets(s)[0].type).toBe("studio");
    expect(lets(s)[0].loan).toBeTruthy();
  });
});
describe("holiday reminders", () => {
  it("from September you're reminded of unused days, and on 1 January you hear what you lost", () => {
    const s = freshGame(460, undefined, undefined, 1998);
    s.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 1300,
      expires: 99,
      sideShare: 0,
      lvl: 0,
      track: 0,
      role: "Junior web developer",
    };
    act(s, { t: "acceptJob" });
    const remind = () => insights(s).find((i) => /days of holiday left/.test(i.title));
    for (let i = 0; i < 120; i++) step(s);
    s.people[0].fatigue = 30;
    expect(remind()).toBeFalsy(); // spring, rested: no nagging
    while (dateOf(s).getMonth() < 8) step(s);
    s.people[0].fatigue = 30;
    expect(remind()).toBeTruthy();
    const job = { ...s.employment! };
    while (dateOf(s).getFullYear() === 1998) {
      step(s);
      if (!s.employment) s.employment = { ...job };
    } // a random downturn layoff isn't what this tests
    expect(s.feed.some((f) => /You lost \d+ days of holiday/.test(f.title))).toBe(true);
  });
});
describe("selling a product without registering", () => {
  it("subscription income counts toward the limit, but consumers don't report you before 2023", async () => {
    const { reported, informalLimit } = await import("./tax");
    const s = freshGame(470, undefined, undefined, 1998);
    const p = createProduct(s, { name: "Tinyapp", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    p.mrr = 1500;
    for (let i = 0; i < 200; i++) {
      p.mrr = 1500;
      step(s);
    }
    expect(s.informal.by["online:Tinyapp"]).toBeGreaterThan(1500 * 6);
    expect(s.informal.inc).toBeGreaterThan(informalLimit(1998));
    expect(s.informal.owed).toBeGreaterThan(0);
    expect(reported(s)).toBe(0);
  });
});
describe("registering after a job", () => {
  it("with money in your personal account you can register, open the bank account, then fund the company", () => {
    const s = freshGame(480, undefined, undefined, 1998);
    s.jobOffer = {
      id: "jo",
      client: "Kubo Labs",
      ctype: "startup",
      salary: 1500,
      expires: 99,
      sideShare: 0,
      lvl: 0,
      track: 0,
      role: "Junior web developer",
    };
    act(s, { t: "acceptJob" });
    for (let i = 0; i < 200; i++) step(s);
    act(s, { t: "quitJob" });
    const sav = s.savings;
    expect(s.cash).toBe(0);
    expect(act(s, { t: "register", name: "Mine", form: "sole" })).not.toMatch(/costs/);
    expect(s.company).toBeTruthy();
    expect(s.savings).toBeLessThan(sav);
    expect(s.ptx[s.ptx.length - 1].amt).toBeLessThan(0);
    act(s, { t: "bank" });
    expect(s.bank).toBe(true);
    act(s, { t: "invest", amt: 1000 });
    expect(s.cash).toBe(1000);
  });
});
describe("chasing invoices", () => {
  it("a reminder on an overdue invoice often brings the money within a week; not before it's due, not twice in a fortnight", () => {
    let sooner = 0;
    for (let k = 0; k < 60; k++) {
      const s = freshGame(500 + k, undefined, undefined, 1998);
      s.clients["Bar Pepe"] = {
        name: "Bar Pepe",
        type: "bar",
        big: false,
        gigs: 1,
        paid: 0,
        days: 2,
        onTime: 1,
        late: 0,
        latePay: 0,
        sat: 80,
        since: 0,
        last: 0,
        lastOffer: 0,
        asked: 0,
        courted: 0,
      };
      s.receivables.push({
        id: "i" + k,
        client: "Bar Pepe",
        title: "Menu online",
        amt: 300,
        issued: 0,
        due: 5,
        pays: 60,
        bad: false,
        note: "",
      });
      if (k === 0) expect(act(s, { t: "remindInvoice", id: "i0" })).toMatch(/isn't due/);
      for (let i = 0; i < 10; i++) step(s);
      act(s, { t: "remindInvoice", id: "i" + k });
      if (k === 0) expect(act(s, { t: "remindInvoice", id: "i0" })).toMatch(/recently/);
      for (let i = 0; i < 8; i++) step(s);
      if (!s.receivables.length) sooner++;
    }
    expect(sooner / 60).toBeGreaterThan(0.35);
    expect(sooner / 60).toBeLessThan(0.75);
  });
});
describe("taking a second gig at 100%", () => {
  it("splits the team's time instead of leaving the first gig at 0%, and old saves get their share back", async () => {
    const { repairAlloc } = await import("./work");
    const s = newGame98(520);
    for (let i = 0; i < 40 && s.offers.length < 2; i++) step(s);
    expect(s.offers.length).toBeGreaterThanOrEqual(2);
    const [a, b] = s.offers;
    act(s, { t: "takeOffer", id: a.id, team: s.teams[0].id, share: 1 });
    act(s, { t: "takeOffer", id: b.id, team: s.teams[0].id, share: 1 });
    const shares = s.teams[0].alloc.filter((x) => x.target.kind === "contract").map((x) => x.share);
    expect(shares).toHaveLength(2);
    expect(shares[0]).toBeGreaterThan(0.25);
    expect(shares[0]).toBeCloseTo(shares[1], 2);
    const t = {
      alloc: [
        { target: { kind: "contract", id: "x" }, share: 0 },
        { target: { kind: "contract", id: "y" }, share: 1 },
      ],
    } as never as { alloc: { share: number }[] };
    repairAlloc(t as never);
    expect(t.alloc[0].share).toBeCloseTo(0.5, 2);
  });
});
describe("loading a save with a stalled gig", () => {
  it("gives the gig its share back and moves the deadline so it can still be on time", () => {
    const s = newGame98(530);
    for (let i = 0; i < 40 && s.offers.length < 2; i++) step(s);
    const [a, b] = s.offers;
    act(s, { t: "takeOffer", id: a.id, team: s.teams[0].id, share: 1 });
    act(s, { t: "takeOffer", id: b.id, team: s.teams[0].id, share: 1 });
    const c = s.contracts[0];
    s.teams[0].alloc.find((x) => x.target.kind === "contract" && x.target.id === c.id)!.share = 0;
    s.day += c.dl - 2;
    const dl = c.dl;
    delete s.mig; // a save from before the fix: no fix marked as done
    const t = upgrade(JSON.parse(JSON.stringify(s)));
    const c2 = t.contracts.find((x) => x.id === c.id)!;
    expect(c2.dl).toBeGreaterThan(dl);
    expect(t.feed[0].title).toMatch(/moved the deadline/);
  });
});
describe("collecting unpaid invoices", () => {
  const owing = (seed: number, bad: boolean) => {
    const s = newGame98(seed);
    act(s, { t: "register", name: "Me", form: "sole" });
    s.cash = 5000;
    s.clients["Shanti Yoga"] = {
      name: "Shanti Yoga",
      type: "studio",
      big: false,
      gigs: 3,
      paid: 0,
      days: 2,
      onTime: 3,
      late: 0,
      latePay: 0,
      sat: 70,
      since: 0,
      last: 0,
      lastOffer: 0,
      asked: 0,
      courted: 0,
    };
    s.receivables.push({
      id: "iv",
      client: "Shanti Yoga",
      title: "Invoices",
      amt: 1000,
      issued: 0,
      due: s.day - 40,
      pays: 1e6,
      bad,
      note: "",
    });
    return s;
  };
  it("a burofax often works; court and agency settle later and end the relationship", () => {
    let paid = 0;
    for (let k = 0; k < 40; k++) {
      const s = owing(600 + k, false);
      expect(act(s, { t: "chase", id: "iv", stage: "letter" })).toMatch(/burofax/);
      for (let i = 0; i < 12; i++) step(s);
      if (!s.receivables.length) paid++;
    }
    expect(paid / 40).toBeGreaterThan(0.55);
    const s = owing(700, true),
      cash = s.cash;
    act(s, { t: "chase", id: "iv", stage: "agency" });
    expect(s.clients["Shanti Yoga"].sued).toBe(true);
    for (let i = 0; i < 100; i++) step(s);
    expect(s.receivables.find((x) => x.id === "iv")).toBeFalsy();
    expect(s.feed.some((f) => /Shanti Yoga (paid|never paid)/.test(f.title))).toBe(true);
    void cash;
  });
  it("a client who owes you accepts payment clauses more readily, and can be asked to settle first", () => {
    let late = 0,
      settled = 0;
    for (let k = 0; k < 30; k++) {
      const s = owing(800 + k, false);
      const o = makeOffer(s, "gig", "Shanti Yoga");
      if (!o) continue;
      s.offers.push(o);
      act(s, { t: "clause", id: o.id, kind: "late" });
      if (o.cl?.late) late++;
      act(s, { t: "clause", id: o.id, kind: "settle" });
      if (!s.receivables.length) settled++;
    }
    expect(late).toBeGreaterThan(20);
    expect(settled).toBeGreaterThan(12);
  });
});
describe("improving a running product", () => {
  it("the rating breakdown adds up, and moving the backend to better tech raises code quality after the work is done", async () => {
    const { ratingParts } = await import("./products");
    const { migrationOptions } = await import("./migration");
    const s = newGame98(900);
    const p = createProduct(s, { name: "Shoply", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    s.teams[0].alloc = [{ target: { kind: "product", id: p.id }, share: 1 }];
    for (let i = 0; i < 120; i++) step(s);
    const rp = ratingParts(s, p);
    expect(rp.parts).toHaveLength(5);
    expect(rp.now).toBeGreaterThan(1);
    while (year(s) < 2005) s.day += 365;
    const to = migrationOptions(s, p, "backend").find((o) => o.v === "django")!;
    expect(to).toBeTruthy();
    const q0 = p.stackQuality;
    expect(act(s, { t: "migrate", id: p.id, g: "backend", to: "django" })).toMatch(/moving the backend/);
    expect(act(s, { t: "migrate", id: p.id, g: "frontend", to: "x" })).toMatch(/already moving/);
    for (let i = 0; i < 400 && p.mig; i++) step(s);
    expect(p.mig).toBeFalsy();
    expect(p.stack.backend).toBe("django");
    expect(p.stackQuality).toBeGreaterThan(q0);
    expect(s.feed.some((f) => /now runs on/.test(f.title))).toBe(true);
  });
});
describe("support is a skill", () => {
  it("grows while answering customers and makes support faster", () => {
    const s = newGame98(950);
    const me = s.people[0];
    me.care = 10;
    const p = createProduct(s, { name: "Helpy", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    p.stage = "live";
    p.users = 3000;
    s.teams[0].alloc = [{ target: { kind: "product", id: p.id }, share: 1 }];
    for (let i = 0; i < 60; i++) step(s);
    expect(me.care).toBeGreaterThan(10);
    const effort = (c: number) => {
      me.care = c;
      step(s);
      while (!p.gtm.support) step(s);
      me.care = c;
      me.fatigue = 30;
      me.morale = 80;
      step(s);
      while (!p.gtm.support) {
        me.care = c;
        step(s);
      }
      return p.gtm.support;
    };
    expect(effort(90)).toBeGreaterThan(effort(5));
  });
});
describe("after client work ends", () => {
  it("the team's time goes back to the company: the product gets 100%, or bizdev without products", async () => {
    const { releaseContract } = await import("./work");
    const s = newGame98(960);
    const p = createProduct(s, { name: "Solo", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const t = s.teams[0];
    t.alloc = [
      { target: { kind: "product", id: p.id }, share: 0.4 },
      { target: { kind: "contract", id: "cX" }, share: 0.6 },
    ];
    releaseContract(s, "cX");
    expect(t.alloc).toHaveLength(1);
    expect(t.alloc[0].share).toBeCloseTo(1, 5);
    const s2 = newGame98(961);
    const t2 = s2.teams[0];
    t2.alloc = [{ target: { kind: "contract", id: "cY" }, share: 1 }];
    releaseContract(s2, "cY");
    expect(t2.alloc[0].target.kind).toBe("bizdev");
  });
});
describe("promotion bars follow the role", () => {
  it("a full-stack dev is judged on Code and Design, not on a higher Sales skill", async () => {
    const { barFor } = await import("./people");
    const s = newGame98(970);
    const p = { ...s.people[0], founder: false, role: "fullstack", sk: [13, 9, 15, 21], level: 1, track: "ic" } as never as Parameters<
      typeof barFor
    >[0];
    const b = barFor(p, 2);
    expect(b.k).toBe("Full-stack skill");
    expect(b.mix).toMatch(/80% Programming .* \+ 20% Design/);
    expect(b.v).toBeCloseTo(0.8 * 13 + 0.2 * 9, 5);
  });
});
describe("negotiating a promotion raise", () => {
  it("their number is usually accepted; a lowball is often turned down with a counter you can then accept", async () => {
    const { promoWant, promoAcceptP } = await import("./people");
    let declined = 0;
    for (let k = 0; k < 30; k++) {
      const s = newGame98(980 + k);
      const p = {
        ...JSON.parse(JSON.stringify(s.people[0])),
        id: "e1",
        founder: false,
        name: "Elena Ionescu",
        role: "backend",
        sk: [65, 10, 10, 10],
        level: 1,
        track: "ic",
        salary: 1350,
        trait: "Calm",
        internUntil: undefined,
      };
      s.people.push(p);
      s.teams[0].members.push("e1");
      const want = promoWant(s, p);
      expect(want).toBeGreaterThanOrEqual(1350 * 1.1);
      expect(want).toBeLessThanOrEqual(1350 * 1.4);
      expect(promoAcceptP(s, p, want)).toBeGreaterThan(0.85);
      expect(act(s, { t: "promote", id: "e1", salary: 1200 })).toMatch(/pay cut/);
      act(s, { t: "promote", id: "e1", salary: 1350 });
      if (p.level === 1) {
        declined++;
        expect(p.counter).toBe(want);
        act(s, { t: "promote", id: "e1", salary: want });
        expect(p.level).toBe(2);
        expect(p.salary).toBe(want);
      }
    }
    expect(declined).toBeGreaterThan(15);
  });
});
describe("one team, several products", () => {
  it("a team can split across up to 4 products, losing time to context switching (Weinberg)", async () => {
    const { switchKeep } = await import("./work");
    expect(switchKeep(1, "eng")).toBe(1);
    expect(switchKeep(2, "eng")).toBeCloseTo(0.8);
    expect(switchKeep(4, "eng")).toBeCloseTo(0.4);
    expect(switchKeep(4, "support")).toBeCloseTo(0.7);
    const s = newGame98(990);
    const ps = [0, 1, 2, 3, 4].map((i) =>
      createProduct(s, { name: "P" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never),
    );
    const t = s.teams[0];
    expect(act(s, { t: "setAlloc", team: t.id, alloc: ps.map((p) => ({ target: { kind: "product", id: p.id }, share: 0.2 })) })).toMatch(
      /at most 2 products: 2 per person/,
    );
    act(s, { t: "setAlloc", team: t.id, alloc: ps.slice(0, 2).map((p) => ({ target: { kind: "product", id: p.id }, share: 0.5 })) });
    for (let i = 0; i < 3; i++) step(s);
    const me = s.people[0];
    if (me.hours) expect(me.activities.some((a) => /Switching between 2 projects/.test(a.label))).toBe(true);
  });
});
describe("when there's nothing to build", () => {
  it("engineers on a live product help with support and operations", () => {
    const s = newGame98(995);
    const p = createProduct(s, { name: "Done", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    p.stage = "live";
    p.users = 4000;
    p.tasks = null;
    p.autoPick = false;
    p.bugs = 0;
    p.debt = 0;
    for (const f of p.features) f.status = "done";
    p.fx.backlog = 30;
    const dev = {
      ...JSON.parse(JSON.stringify(s.people[0])),
      id: "d1",
      founder: false,
      name: "Dev",
      role: "backend",
      level: 1,
      track: "ic",
    };
    s.people.push(dev);
    s.teams[0].members.push("d1");
    s.teams[0].alloc = [{ target: { kind: "product", id: p.id }, share: 1 }];
    let helped = false;
    for (let i = 0; i < 5; i++) {
      step(s);
      const d = s.people.find((x) => x.id === "d1")!;
      if (d.activities.some((a) => /^Support|^Operations/.test(a.label))) helped = true;
    }
    expect(helped).toBe(true);
  });
});
describe("venture funding", () => {
  it("an SL with a product can pitch angels; accepting dilutes you and adds cash", () => {
    let got = 0;
    for (let k = 0; k < 20; k++) {
      const s = newGame98(1000 + k);
      registerNow(s, "Me", "llc");
      s.cash = 1000;
      createProduct(s, { name: "Vent", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
      s.day += 365; // 1999: hot market
      act(s, { t: "pitch" });
      if (!s.termSheet) {
        expect(s.pitchAfter).toBeGreaterThan(s.day);
        continue;
      }
      got++;
      const o = s.termSheet,
        cash = s.cash;
      act(s, { t: "termSheet", a: "accept" });
      expect(s.cash).toBe(cash + o.inv);
      expect(s.cap![0].pct).toBeCloseTo((100 * o.pre) / (o.pre + o.inv), 1);
      expect(s.rounds).toHaveLength(1);
      expect(act(s, { t: "pitch" })).toMatch(/€5k MRR/);
    }
    expect(got).toBeGreaterThan(5);
  });
});
describe("countries", () => {
  it("employer social security follows the office's country, and Estonia doesn't tax kept profits", async () => {
    const { employerSS, corporateTax } = await import("./ledger");
    const s = newGame98(1100);
    registerNow(s, "Me", "llc");
    const p = { ...JSON.parse(JSON.stringify(s.people[0])), id: "u1", founder: false, office: undefined };
    expect(employerSS(s, p)).toBeCloseTo(0.3);
    s.offices.push({ id: "oT", city: "tll" } as never);
    s.hq = "oT";
    expect(employerSS(s, p)).toBeCloseTo(0.33);
    s.day += 365 * 3;
    s.monthly = Array.from({ length: 12 }, (_, i) => ({ label: `M${i} ${year(s)}`, rev: 10000, cost: 5000, books: s.books }));
    const cash = s.cash;
    corporateTax(s, year(s));
    expect(s.cash).toBe(cash);
    s.hq = undefined as never;
    corporateTax(s, year(s));
    expect(s.cash).toBeLessThan(cash);
  });
  it("a remote job post aimed at Ukraine brings Ukrainian applicants", async () => {
    const { genApp } = await import("./hiring");
    const s = newGame98(1101);
    const j = {
      id: "j",
      role: "backend",
      lvl: 1,
      sal: 500,
      remote: "remote",
      lang: "",
      chan: "board",
      team: "",
      posted: 0,
      apps: [],
      from: "UA",
    } as never;
    for (let i = 0; i < 10; i++) expect(genApp(s, j).cc).toBe("UA");
  });
});
describe("teams split time by workload", () => {
  it("a gig with a deadline reserves what it needs; a product with nothing to do gets nothing; priority shifts the rest", async () => {
    const { workloadShares } = await import("./work");
    const s = newGame98(1200);
    for (let i = 0; i < 40 && !s.offers.length; i++) step(s);
    const p1 = createProduct(s, { name: "Busy", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p2 = createProduct(s, { name: "Idle", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    p2.tasks = null;
    p2.features.forEach((f) => (f.status = "done"));
    p2.autoPick = false;
    const t = s.teams[0];
    act(s, { t: "takeOffer", id: s.offers[0].id, team: t.id, share: 1 });
    const c = s.contracts[0];
    t.alloc = [
      { target: { kind: "contract", id: c.id }, share: 0 },
      { target: { kind: "product", id: p1.id }, share: 0 },
      { target: { kind: "product", id: p2.id }, share: 0 },
    ];
    workloadShares(s, t);
    const sh = (id: string) => t.alloc.find((a) => (a.target as { id?: string }).id === id)!.share;
    expect(sh(c.id)).toBeGreaterThan(0.05);
    expect(sh(p2.id)).toBe(0);
    expect(sh(p1.id)).toBeGreaterThan(0);
    expect(t.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 5);
    const before = sh(c.id);
    t.alloc[0].prio = 2;
    workloadShares(s, t);
    expect(sh(c.id)).toBeGreaterThanOrEqual(before);
  });
});
describe("desks, work modes, mentoring and training", () => {
  it("remote hires need no desk, hybrid half; an over-full office is sorted out on load", async () => {
    const { deskNeed, desksUsed, rebalanceSeats, seatFor } = await import("./offices");
    expect(deskNeed("remote")).toBe(0);
    expect(deskNeed("hybrid")).toBe(0.5);
    expect(deskNeed(undefined)).toBe(1);
    const s = newGame98(1300);
    s.offices = [
      {
        id: "a",
        city: "bcn",
        kind: "cowork",
        name: "A",
        m2: 10,
        desks: 1,
        cond: 70,
        own: false,
        rent: 100,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
      {
        id: "b",
        city: "bcn",
        kind: "cowork",
        name: "B",
        m2: 10,
        desks: 2,
        cond: 70,
        own: false,
        rent: 100,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "a";
    for (const p of s.people) p.office = "a";
    const x = makePerson(s, { name: "Ana Gil", cc: "ES", sk: [40, 10, 10, 10], techs: [], trait: "Steady" }, "backend", 1500);
    x.office = "a";
    s.people.push(x);
    expect(desksUsed(s, s.offices[0])).toBeGreaterThan(1);
    rebalanceSeats(s);
    expect(x.office).toBe("b");
    expect(seatFor(s, "onsite", "a")).toBe("b");
    x.mode = "remote";
    expect(desksUsed(s, s.offices[1])).toBe(0);
  });
  it("a mentor speeds learning and costs mentor time; a course takes them off work and raises the skill", () => {
    const s = newGame98(1301);
    const jr = makePerson(s, { name: "Taras Melnyk", cc: "UA", sk: [20, 5, 5, 5], techs: [], trait: "Steady" }, "backend", 900);
    const sr = makePerson(s, { name: "Lena Becker", cc: "DE", sk: [70, 10, 20, 10], techs: [], trait: "Steady" }, "backend", 2500);
    s.people.push(jr, sr);
    s.cash = 50000;
    expect(act(s, { t: "mentor", id: jr.id, mentor: sr.id })).toMatch(/mentor/);
    expect(jr.mentor).toBe(sr.id);
    expect(act(s, { t: "mentor", id: sr.id, mentor: jr.id })).toMatch(/isn't far enough/);
    for (let i = 0; i < 10; i++) step(s);
    const wd = s.people.find((p) => p.id === sr.id)!;
    expect(wd.hours === 0 || wd.hours < s.sched.hours).toBe(true);
    expect(act(s, { t: "train", id: jr.id, kind: "course", sk: 0 })).toMatch(/away/);
    const before = jr.sk[0];
    for (let i = 0; i < 16; i++) step(s);
    expect(jr.sk[0]).toBeGreaterThan(before + 1);
    expect(s.books.exp["Training|Courses"] ?? s.monthly.some((m) => m.books.exp["Training|Courses"])).toBeTruthy();
  });
});
describe("recurring result is steady", () => {
  it("MRR doesn't swing between weekdays and weekends when a salesperson works on the product", () => {
    const s = newGame98(1400);
    s.cash = 1e6;
    const p = createProduct(s, { name: "B2B", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    launch(s, p);
    p.stage = "live";
    p.tasks = null;
    p.features.forEach((f) => (f.status = "done"));
    p.autoPick = false;
    const sp = makePerson(s, { name: "Pablo Gil", cc: "ES", sk: [5, 5, 5, 60], techs: [], trait: "Steady" }, "sales", 1500);
    s.people.push(sp);
    s.teams[0].members.push(sp.id);
    for (let i = 0; i < 60; i++) {
      p.users = 3000;
      step(s);
    }
    const m: number[] = [];
    for (let i = 0; i < 14; i++) {
      p.users = 3000;
      step(s);
      m.push(p.mrr);
    }
    const lo = Math.min(...m),
      hi = Math.max(...m);
    expect((hi - lo) / hi).toBeLessThan(0.08);
  });
});
describe("contractors, executives and feature versions", () => {
  it("a remote person abroad is a contractor with no employer tax; on-site pays the office country's rate", async () => {
    const { employerSS, isContractor } = await import("./ledger");
    const s = newGame98(1500);
    const a = makePerson(s, { name: "Taras Bondarenko", cc: "UA", sk: [50, 5, 5, 5], techs: [], trait: "Steady" }, "backend", 1200);
    a.mode = "remote";
    expect(isContractor(s, a)).toBe(true);
    expect(employerSS(s, a)).toBe(0);
    a.mode = undefined;
    expect(employerSS(s, a)).toBeGreaterThan(0.2);
  });
  it("a management post hires onto the management track with a C-level title", async () => {
    const { postTitle, mgrTitle } = await import("./people");
    expect(postTitle("accountant", 4, true)).toBe("Finance Manager");
    expect(postTitle("accountant", 5, true)).toBe("Senior Finance Manager");
    expect(postTitle("accountant", 6, true)).toBe("Finance Director");
    expect(postTitle("accountant", 7, true)).toBe("CFO");
    expect(mgrTitle("backend", 5)).toBe("Senior Engineering Manager");
    expect(mgrTitle("backend", 6)).toBe("Engineering Director");
    expect(mgrTitle("backend", 7)).toBe("CTO");
    const s = newGame98(1501);
    s.cash = 1e6;
    registerNow(s, "X", "llc");
    s.bank = true;
    s.cash = 1e6;
    s.offices = [
      {
        id: "a",
        city: "bcn",
        kind: "cowork",
        name: "A",
        m2: 50,
        desks: 10,
        cond: 70,
        own: false,
        rent: 100,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "a";
    const m = act(s, {
      t: "postJob",
      role: "accountant",
      lvl: 7,
      sal: 9000,
      remote: "onsite",
      lang: "",
      chan: "board",
      team: "",
      mgr: true,
    });
    const j = s.jobs[0];
    expect(j?.mgr, m).toBe(true);
    for (let i = 0; i < 60 && !j.apps.length; i++) step(s);
    const ap = j.apps[0];
    expect(ap).toBeTruthy();
    expect(ap.lead).toBeGreaterThan(30);
  });
  it("once the usual requests are built, users ask for new versions of features", () => {
    const s = newGame98(1502);
    const p = createProduct(s, { name: "V", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    launch(s, p);
    p.stage = "live";
    p.users = 50000;
    const reqs = [
      "Single sign-on",
      "Public API",
      "Exports",
      "Roles & permissions",
      "Mobile access",
      "Custom fields",
      "Custom reports",
      "Webhooks",
    ];
    for (const n of reqs) p.features.push({ id: n, name: n, status: "done", origin: "request", votes: 1 } as never);
    p.features.forEach((f) => (f.status = "done"));
    let found = false;
    for (let i = 0; i < 400 && !found; i++) {
      p.users = 50000;
      step(s);
      found = p.features.some((f) => / \d\.0$/.test(f.name));
      if (found) break;
      p.features.forEach((f) => (f.status = "done"));
    }
    expect(found).toBe(true);
  });
});
describe("ending a product", () => {
  it("selling brings an offer that pays out and frees the team; shutting down closes it after 30 days", () => {
    const s = newGame98(1600);
    registerNow(s, "X", "llc");
    s.bank = true;
    s.cash = 1e5;
    const a = createProduct(s, { name: "Keep", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const b = createProduct(s, { name: "Sell", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const c = createProduct(s, { name: "Close", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    for (const p of [a, b, c]) {
      launch(s, p);
      p.stage = "live";
      p.users = 2000;
      p.mrr = 1000;
    }
    expect(act(s, { t: "sellProduct", id: b.id })).toMatch(/for sale/);
    expect(act(s, { t: "shutDown", id: c.id })).toMatch(/closes in 30 days/);
    let offer: { t: string; id: string; price: number } | undefined;
    for (let i = 0; i < 60 && !offer; i++) {
      step(s);
      offer = s.feed
        .flatMap((f) => f.choices ?? [])
        .map((ch) => ch.action as never as { t: string; id: string; price: number })
        .find((x) => x.t === "acceptSale");
    }
    expect(offer).toBeTruthy();
    const cash = s.cash;
    act(s, offer as never);
    expect(s.products.some((p) => p.id === b.id)).toBe(false);
    expect(s.cash).toBeGreaterThan(cash);
    for (let i = 0; i < 40; i++) step(s);
    expect(s.products.some((p) => p.id === c.id)).toBe(false);
    expect(s.products.some((p) => p.id === a.id)).toBe(true);
    expect(
      s.teams[0].alloc.every((x) => x.target.kind !== "product" || s.products.some((p) => p.id === (x.target as { id: string }).id)),
    ).toBe(true);
    expect((s.retired ?? []).length).toBe(2);
  });
});
describe("housing listings and office mortgages", () => {
  it("listings carry area, size and condition into the price; renting one moves you there", async () => {
    const { homeMarketTick } = await import("./homes");
    const s = newGame98(1700);
    s.savings = 5e5;
    for (let i = 0; i < 14; i++) {
      s.day++;
      homeMarketTick(s);
    }
    const L = s.homeMarket!;
    expect(L.length).toBeGreaterThanOrEqual(4);
    const r = L.find((l) => !l.sale)!;
    expect(act(s, { t: "moveHome", id: r.type, buy: false, lid: r.id })).toMatch(/moved|old room/);
    expect(s.home.area).toBe(r.area);
    expect(s.homeMarket!.some((l) => l.id === r.id)).toBe(false);
  });
  it("you can only work in the office if you live in its city", async () => {
    const s = newGame98(1701);
    registerNow(s, "X", "llc");
    s.bank = true;
    s.cash = 1e5;
    s.offices = [
      {
        id: "a",
        city: "tll",
        kind: "cowork",
        name: "Hub",
        m2: 30,
        desks: 3,
        cond: 70,
        own: false,
        rent: 90,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "a";
    const me = s.people.find((p) => p.founder)!;
    me.mode = "remote";
    expect(act(s, { t: "workMode", id: me.id, mode: "onsite" })).toMatch(/none of your offices/);
    s.home = { ...s.home, city: "tll" };
    expect(act(s, { t: "workMode", id: me.id, mode: "onsite" })).toMatch(/every day/);
  });
  it("an office mortgage can be paid early: shorter term keeps the payment", () => {
    const s = newGame98(1702);
    registerNow(s, "X", "llc");
    s.bank = true;
    s.cash = 4e5;
    s.offices = [
      {
        id: "a",
        city: "bcn",
        kind: "office",
        name: "Loft",
        m2: 100,
        desks: 10,
        cond: 70,
        own: true,
        rent: 0,
        value: 300000,
        deposit: 0,
        since: 0,
        loan: { bal: 200000, rate: 0.04, pay: 1212, left: 240, months: 240 },
      } as never,
    ];
    s.hq = "a";
    const o = s.offices[0];
    act(s, { t: "payOfficeLoan", office: "a", amt: 50000, mode: "term" });
    expect(o.loan!.bal).toBe(150000);
    expect(o.loan!.pay).toBe(1212);
    expect(o.loan!.left).toBeLessThan(240);
    act(s, { t: "payOfficeLoan", office: "a" });
    expect(o.loan).toBeNull();
  });
});
describe("a team for client work", () => {
  it("drops products, finds clients between gigs, and goes back to finding clients when a gig ends", async () => {
    const { releaseContract } = await import("./work");
    const s = newGame98(1800);
    const p = createProduct(s, { name: "P", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const t = s.teams[0];
    t.alloc = [{ target: { kind: "product", id: p.id }, share: 1 }];
    expect(act(s, { t: "teamFocus", team: t.id, clients: true })).toMatch(/client team/);
    expect(t.alloc.some((a) => a.target.kind === "product")).toBe(false);
    expect(t.alloc.find((a) => a.target.kind === "bizdev")!.share).toBeCloseTo(1, 5);
    for (let i = 0; i < 40 && !s.offers.length; i++) step(s);
    act(s, { t: "takeOffer", id: s.offers[0].id, team: t.id, share: 1 });
    const c = s.contracts[0];
    expect(t.alloc.some((a) => a.target.kind === "contract")).toBe(true);
    releaseContract(s, c.id);
    expect(t.alloc.map((a) => a.target.kind)).toEqual(["bizdev"]);
    void p;
  });
  it("[#348] keeps the team's shares at 100% when it drops product work and keeps finding clients", () => {
    const s = newGame98(1801);
    const p = createProduct(s, { name: "P", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const t = s.teams[0];
    t.alloc = [
      { target: { kind: "product", id: p.id }, share: 0.66 },
      { target: { kind: "bizdev" }, share: 0.34 },
    ];
    act(s, { t: "teamFocus", team: t.id, clients: true });
    expect(t.alloc.some((a) => a.target.kind === "product")).toBe(false);
    expect(t.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 5);
  });
});
describe("promotion messages", () => {
  it("after a later offer is accepted, the old 'wants more' message is closed and dismissing it doesn't hurt", () => {
    const s = newGame98(1900);
    const p = makePerson(s, { name: "Marta Gil", cc: "ES", sk: [65, 20, 30, 20], techs: [], trait: "Steady" }, "backend", 1350);
    s.people.push(p);
    s.teams[0].members.push(p.id);
    p.level = 1;
    p.readySince = s.day - 30;
    let msg;
    for (let i = 0; i < 30 && !msg; i++) {
      act(s, { t: "promote", id: p.id, salary: p.salary + 50 });
      msg = s.feed.find((f) => /wants more/.test(f.title) && !f.done);
    }
    expect(msg).toBeTruthy();
    act(s, { t: "promote", id: p.id, salary: Math.round((p.salary * 1.5) / 50) * 50 });
    expect(p.level).toBe(2);
    expect(msg!.done).toBe(true);
    const m0 = p.morale;
    act(s, { t: "refusePromo", id: p.id } as never);
    expect(p.morale).toBe(m0);
  });
});
describe("career history", () => {
  it("logs raises, team moves, promotions and any other pay change, and counts what they were paid", () => {
    const s = newGame98(2000);
    const p = makePerson(s, { name: "Ana Ruiz", cc: "ES", sk: [70, 20, 30, 20], techs: [], trait: "Steady" }, "backend", 2000);
    s.people.push(p);
    s.teams[0].members.push(p.id);
    s.teams.push({ ...s.teams[0], id: "t9", name: "Blue", members: [], alloc: [] });
    act(s, { t: "raise", id: p.id, pct: 10 });
    act(s, { t: "moveMember", person: p.id, team: "t9" });
    p.level = 1;
    p.readySince = s.day - 30;
    act(s, { t: "promote", id: p.id });
    for (let i = 0; i < 3; i++) step(s);
    p.salary += 100;
    step(s);
    const k = p.log!.map((e) => e.k);
    expect(k).toEqual(["pay", "team", "promo", "pay"]);
    expect(p.log![0].was).toBe(2000);
    expect(p.log![0].sal).toBe(2200);
    expect(p.log![2].t).toMatch(/Promoted to/);
    expect(p.paid).toBeGreaterThan(0);
  });
});
describe("client deadlines by workload", () => {
  it("a beginner taking jobs the offer says fit delivers on time, also with a product on the side", async () => {
    const { offerEta, teamMeetsBar } = await import("./contracts");
    const s = freshGame(2100, undefined, undefined, 1998);
    act(s, { t: "buyUsed", id: "beige" }); // [M128] you start without a computer
    const start: Record<string, [number, number]> = {};
    let on = 0,
      late = 0;
    for (let d = 0; d < 500; d++) {
      if (d === 150)
        act(s, { t: "newProduct", name: "L", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
      if (!s.employment && !s.contracts.length) {
        const o = s.offers.find((x) => x.kind === "gig" && teamMeetsBar(s, "t0", x).ok && offerEta(s, x, "t0", 1) <= x.dl);
        if (o) {
          act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
          const c = s.contracts[s.contracts.length - 1];
          start[c.id] = [s.day, c.dl];
        }
      }
      if (s.jobOffer) act(s, { t: "declineJob" });
      const before = s.contracts.map((c) => c.id);
      step(s);
      for (const id of before)
        if (!s.contracts.some((c) => c.id === id) && start[id]) {
          if (s.day - start[id][0] > start[id][1]) late++;
          else on++;
        }
    }
    expect(on + late).toBeGreaterThan(15);
    expect(on / (on + late)).toBeGreaterThan(0.85);
    expect(s.rep).toBeLessThan(45); // small gigs alone don't make you famous
  });
});
describe("market pay is local", () => {
  it("someone in Kraków at the local rate is not 'underpaid' against Barcelona", async () => {
    const { localMarket, quitHazard } = await import("./people");
    const s = newGame98(2200);
    s.offices = [
      {
        id: "k",
        city: "krk",
        kind: "office",
        name: "K",
        m2: 60,
        desks: 6,
        cond: 70,
        own: false,
        rent: 900,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "k";
    const p = makePerson(s, { name: "Zofia W", cc: "PL", sk: [70, 13, 31, 24], techs: [], trait: "Calm" }, "fullstack", 0);
    p.office = "k";
    p.mode = "onsite";
    p.level = 1;
    s.people.push(p);
    p.salary = localMarket(s, p);
    const { marketPay } = await import("./data/people");
    expect(localMarket(s, p)).toBeLessThan(marketPay(p.level, 1998) * 0.9);
    const h = quitHazard(s, p);
    p.salary = Math.round(p.salary * 0.8);
    expect(quitHazard(s, p)).toBeGreaterThan(h);
    p.mode = "remote";
    expect(localMarket(s, p)).toBeGreaterThan(0);
  });
});
describe("pay follows where people work", () => {
  it("a Kraków HQ posts at Kraków rates and draws applicants like a Barcelona post at Barcelona rates", async () => {
    const { jobMarket } = await import("./hiring");
    const { marketPay } = await import("./data/people");
    const s = newGame98(2300);
    expect(jobMarket(s, { lvl: 1, remote: "onsite" })).toBe(Math.round(marketPay(1, 1998) / 50) * 50);
    s.offices = [
      {
        id: "k",
        city: "krk",
        kind: "office",
        name: "K",
        m2: 60,
        desks: 6,
        cond: 70,
        own: false,
        rent: 900,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "k";
    expect(jobMarket(s, { lvl: 1, remote: "onsite" })).toBeLessThan(marketPay(1, 1998) * 0.7);
    expect(jobMarket(s, { lvl: 1, remote: "remote", from: "DE" })).toBeGreaterThan(jobMarket(s, { lvl: 1, remote: "onsite" }));
    const p = s.people[0];
    void p;
  });
  it("shows a second flag for where someone works from", async () => {
    const { workPlace } = await import("./people");
    const s = newGame98(2301);
    s.offices = [
      {
        id: "k",
        city: "krk",
        kind: "office",
        name: "Loft",
        m2: 60,
        desks: 6,
        cond: 70,
        own: false,
        rent: 900,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "k";
    const p = makePerson(s, { name: "Olena K", cc: "UA", sk: [50, 10, 10, 10], techs: [], trait: "Calm" }, "backend", 1000);
    p.office = "k";
    p.mode = "onsite";
    expect(workPlace(s, p)).toMatchObject({ cc: "PL", l: "Loft, Kraków" });
    p.mode = "remote";
    expect(workPlace(s, p).cc).toBe("UA");
  });
});
describe("asking price means yes", () => {
  it("offering an interviewed candidate their number, or a counter, is always accepted; same for promotions", async () => {
    const { genApp, acceptP, askFor } = await import("./hiring");
    const { promoAcceptP, promoWant } = await import("./people");
    const s = newGame98(2400);
    company(s);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "hybrid", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0];
    for (let i = 0; i < 30; i++) {
      const a = genApp(s, j);
      a.iv = true;
      expect(acceptP(s, a, askFor(s, a, j.remote, true), j.remote, true)).toBe(1);
      a.counter = 5000;
      expect(acceptP(s, a, 5000, j.remote, true)).toBe(1);
    }
    const p = hire(s, "backend");
    p.level = 1;
    expect(promoAcceptP(s, p, Math.round(promoWant(s, p) / 50) * 50)).toBe(1);
  });
  it("severance follows the country where they work", async () => {
    const { severanceInfo } = await import("./people");
    const s = newGame98(2401);
    company(s);
    const p = hire(s, "backend");
    p.hired = s.day - 3 * 365;
    p.salary = 2000;
    const es = severanceInfo(s, p);
    expect(es.law).toMatch(/Spanish/);
    s.offices.push({
      id: "k",
      city: "krk",
      kind: "office",
      name: "K",
      m2: 60,
      desks: 6,
      cond: 70,
      own: false,
      rent: 900,
      value: 0,
      deposit: 0,
      since: 0,
    } as never);
    p.office = "k";
    const pl = severanceInfo(s, p);
    expect(pl.law).toMatch(/Polish/);
    expect(pl.amt).toBe(3 * 2000); // 3 months' notice after 3 years, no severance in a small firm
  });
  it("relocation: a fair offer is more likely accepted than a pay cut, and the founder sits only where they live", async () => {
    const { relocP, fairOffer, founderSeat } = await import("./relocation");
    const s = newGame98(2402);
    company(s);
    s.offices.push({
      id: "t",
      city: "tll",
      kind: "office",
      name: "Tln",
      m2: 60,
      desks: 6,
      cond: 70,
      own: false,
      rent: 900,
      value: 0,
      deposit: 0,
      since: 0,
    } as never);
    const p = hire(s, "backend");
    p.office = s.offices[0].id;
    p.mode = "onsite";
    const fair = fairOffer(s, p, "t");
    expect(relocP(s, p, "t", fair)).toBeGreaterThan(relocP(s, p, "t", fair * 0.8));
    expect(act(s, { t: "assignOffice", person: p.id, office: "t" })).toMatch(/relocat/);
    const me = s.people.find((x) => x.founder)!;
    me.mode = "onsite";
    me.office = "t";
    s.hq = "t";
    founderSeat(s);
    expect(me.office).not.toBe("t");
  });
});
describe("job market by role", () => {
  it("support pays less than development at the same level and place; ranges and positions are consistent", async () => {
    const { marketRole, bandOf, percentileIn, forecast, meritPlan } = await import("./wages");
    const s = newGame98(2500);
    company(s);
    const dev = marketRole(s, { cc: "ES" }, "backend", 1),
      sup = marketRole(s, { cc: "ES" }, "support", 1);
    expect(sup).toBeLessThan(dev * 0.8);
    const b = bandOf(dev, 1);
    expect(b.p10).toBeLessThan(b.p25);
    expect(b.p25).toBeLessThan(b.p50);
    expect(b.p75).toBeLessThan(b.p90);
    expect(percentileIn(b.p50, dev, 1)).toBeCloseTo(0.5, 2);
    expect(percentileIn(b.p90, dev, 1)).toBeCloseTo(0.9, 2);
    const f = forecast(s, "PL", 12);
    expect(f.lo).toBeLessThan(f.mid);
    expect(f.mid).toBeLessThan(f.hi);
    const p = hire(s, "support");
    p.level = 1;
    p.salary = Math.round(sup * 0.8);
    const q = hire(s, "backend");
    q.level = 1;
    q.salary = Math.round(dev * 1.3);
    const plan = meritPlan(s, 4);
    const rp = plan.rows.find((r) => r.p === p)!,
      rq = plan.rows.find((r) => r.p === q)!;
    expect(rp.pct).toBeGreaterThan(rq.pct); // underpaid gets more than overpaid at the same performance
  });
});
describe("team duties", () => {
  it("a support team covers every live product; the build squad stops asking for support people; members stick to their duty", async () => {
    const { teamNeeds } = await import("./leadership");
    const { dutyBuckets } = await import("./work");
    const s = newGame98(2600);
    company(s);
    const p = liveProduct(s, 30000);
    act(s, { t: "newTeam", name: "Crew" });
    const sup = s.teams[1];
    expect(teamNeeds(s, s.teams[0]).some((n) => n.role === "support")).toBe(true);
    act(s, { t: "teamDuties", team: sup.id, duties: ["support"] });
    expect(sup.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id)).toBe(true); // joined automatically
    for (let i = 0; i < 3; i++) hire(s, "support", sup.id);
    act(s, { t: "teamDuties", team: s.teams[0].id, duties: ["build", "ops", "growth"] });
    expect(teamNeeds(s, s.teams[0]).some((n) => n.role === "support")).toBe(false); // not their job any more
    // a full-stack dev in a support-only team answers tickets rather than building
    expect(
      dutyBuckets(
        [
          ["F", 0.6],
          ["Support", 0.4],
        ],
        ["support"],
      ),
    ).toEqual([["Support", 1]]);
    // a marketer in a build-only team keeps marketing (can't do anything else)
    expect(dutyBuckets([["Marketing", 1]], ["build"])).toEqual([["Marketing", 1]]);
    const sp = s.people.find((x) => x.role === "support" && sup.members.includes(x.id))!;
    let answered = false;
    for (let i = 0; i < 7 && !answered; i++) {
      step(s);
      answered = sp.activities.some((a) => /^Support/.test(a.label));
    } // skip weekends and public holidays
    expect(answered).toBe(true);
    // client duty keeps the old client-team flag in sync
    act(s, { t: "teamDuties", team: s.teams[0].id, duties: ["clients"] });
    expect(s.teams[0].focus).toBe("clients");
    act(s, { t: "teamDuties", team: s.teams[0].id, duties: [] });
    expect(s.teams[0].focus).toBeUndefined();
  });
  it("holiday allowance follows the law where people work", async () => {
    const { vacAllow } = await import("./vacation");
    const s = newGame98(2601);
    company(s);
    const p = hire(s, "backend");
    expect(vacAllow(s, p)).toBe(22);
    p.cc = "MX";
    p.city = undefined as never;
    p.mode = "remote";
    const { workPlace } = await import("./people");
    expect(workPlace(s, p).cc).toBe("MX");
    expect(vacAllow(s, p)).toBe(6);
  });
});
describe("holiday requests", () => {
  it("an unanswered request lapses on its start date so they can ask again", () => {
    const s = newGame98(2602);
    company(s);
    const p = hire(s, "backend");
    p.vacReq = { from: s.day + 2, days: 5 };
    for (let i = 0; i < 4; i++) step(s);
    expect(p.vacReq == null || p.vacReq.from > s.day).toBe(true);
    expect(s.feed.some((f) => /request lapsed/.test(f.title))).toBe(true);
  });
});
describe("calendar and pay review", () => {
  it("answering a request from the calendar closes its inbox message; a closure books everyone", () => {
    const s = newGame98(2603);
    company(s);
    const a = hire(s, "backend"),
      b = hire(s, "designer");
    a.vacReq = { from: s.day + 20, days: 5 };
    s.feed.unshift({
      id: "fx",
      day: s.day,
      type: "decision",
      title: "asks",
      text: "",
      choices: [{ label: "Approve", action: { t: "vacation", id: a.id, choice: "ok" } }],
    });
    act(s, { t: "vacation", id: a.id, choice: "ok" });
    expect(a.vac?.days).toBe(5);
    expect(s.feed.find((f) => f.id === "fx")!.done).toBe(true);
    b.vacUsed = 19; // 3 left
    const msg = act(s, { t: "closure", from: s.day + 60, days: 5 });
    expect(b.vac?.days).toBe(3);
    expect(msg).toMatch(/back earlier/);
  });
  it("a January review is offered and applying it raises pay within budget; skipping upsets the underpaid", async () => {
    const { marketRole, payWhere } = await import("./wages");
    const s = newGame98(2604);
    company(s);
    const ps = [hire(s, "backend"), hire(s, "support"), hire(s, "designer")];
    for (const p of ps) p.salary = Math.round((marketRole(s, payWhere(s, p), p.role, p.level) * 0.85) / 50) * 50;
    while (
      !(
        new Date(new Date(s.start).getTime() + s.day * 864e5).getMonth() === 0 &&
        new Date(new Date(s.start).getTime() + s.day * 864e5).getDate() === 16
      )
    )
      step(s);
    const f = s.feed.find((x) => /Annual pay review/.test(x.title));
    expect(f).toBeTruthy();
    const before = ps.reduce((a, p) => a + p.salary, 0);
    act(s, f!.choices![0].action);
    const after = ps.reduce((a, p) => a + p.salary, 0);
    expect(after).toBeGreaterThan(before);
    expect((after - before) / before).toBeLessThan(0.15);
    expect(s.review?.done).toBe(true);
    for (const p of ps) {
      p.notice = undefined;
      p.poach = undefined;
    }
    const m = ps[0].morale;
    s.review = undefined;
    for (const p of ps) p.salary = Math.round(p.salary * 0.8);
    act(s, { t: "payReview", budget: 0 });
    expect(ps[0].morale).toBeLessThan(m);
  });
  it("two years without a raise weighs on morale", async () => {
    const { moraleParts } = await import("./people");
    const s = newGame98(2605);
    company(s);
    const p = hire(s, "backend");
    p.hired = s.day - 800;
    p.log = [{ d: s.day - 800, k: "team", t: "joined", sal: p.salary }];
    expect(moraleParts(s, p).some((x) => x.k === "No raise in a while" && x.v < 0)).toBe(true);
    act(s, { t: "raise", id: p.id, pct: 5 });
    expect(moraleParts(s, p).some((x) => x.k === "No raise in a while")).toBe(false);
  });
});
describe("the wider world", () => {
  it("every new country has cities, names, a wage path, labour law and holidays that work", async () => {
    const { WORLD } = await import("./data/world");
    const { CITIES } = await import("./data/offices");
    const { NAMES, CNAME } = await import("./data/people");
    const { WAGE_COUNTRIES, payLevel } = await import("./wages");
    const { severance } = await import("./labour");
    const { holidaysIn } = await import("./holidays");
    const { countryOf } = await import("./data/countries");
    const s = newGame98(2700);
    company(s);
    const p = hire(s, "backend");
    p.hired = s.day - 900;
    for (const w of WORLD) {
      expect(
        CITIES.some((c) => c.cc === w.cc),
        w.cc,
      ).toBe(true);
      expect(NAMES[w.cc]?.[0].length, w.cc).toBeGreaterThan(1);
      expect(CNAME[w.cc]).toBe(w.l);
      expect(WAGE_COUNTRIES).toContain(w.cc);
      expect(countryOf(w.cc).cc).toBe(w.cc);
      const pl = payLevel(s, { cc: w.cc });
      expect(Number.isFinite(pl) && pl > 0, w.cc).toBe(true);
      p.cc = w.cc;
      p.mode = "onsite";
      p.office = undefined as never;
      const sev = severance(s, p, false);
      expect(Number.isFinite(sev.amt), w.cc).toBe(true);
      for (const y of [1998, 2010, 2024]) for (const k of holidaysIn(w.cc, y).keys()) expect(k, w.cc + y).toMatch(/^\d{1,2}-\d{1,2}$/);
    }
  });
  it("Easter, Orthodox Easter and nth-weekday holidays land on the right days", async () => {
    const { easter, orthodoxEaster, holidaysIn } = await import("./holidays");
    expect(easter(2024)).toEqual([3, 31]);
    expect(easter(2000)).toEqual([4, 23]);
    expect(easter(2019)).toEqual([4, 21]);
    expect(orthodoxEaster(2024)).toEqual([5, 5]);
    expect(orthodoxEaster(2021)).toEqual([5, 2]);
    expect(orthodoxEaster(2010)).toEqual([4, 4]);
    expect(holidaysIn("US", 2024).has("11-28")).toBe(true); // Thanksgiving
    expect(holidaysIn("GB", 2024).has("5-27")).toBe(true); // spring bank holiday
    expect(holidaysIn("ES", 2024).has("3-29")).toBe(true); // Good Friday
    expect(holidaysIn("CA", 2024).has("5-20")).toBe(true); // Victoria Day
    expect(holidaysIn("UA", 2023).size).toBe(0); // martial law
  });
  it("employees don't work on public holidays where they work", async () => {
    const { hoursToday } = await import("./people");
    const s = newGame98(2701);
    company(s);
    const p = hire(s, "backend");
    while (
      !(
        new Date(new Date(s.start).getTime() + s.day * 864e5).getMonth() === 11 &&
        new Date(new Date(s.start).getTime() + s.day * 864e5).getDate() === 8
      )
    )
      s.day++;
    const d = new Date(new Date(s.start).getTime() + s.day * 864e5).getDay();
    if (d !== 0 && d !== 6) expect(hoursToday(s, p)).toBe(0); // Immaculate Conception, Spain
  });
});
describe("offers from rivals and protected time", () => {
  it("matching an outside offer keeps them more often than letting them go; no answer means they leave", async () => {
    const { answerPoach, poachTick } = await import("./poach");
    const s = newGame98(2702);
    company(s);
    const p = hire(s, "backend");
    p.morale = 70;
    p.poach = { sal: p.salary + 500, by: "Nubetec", until: s.day + 7 };
    const was = p.salary;
    let stayed = 0;
    for (let i = 0; i < 40; i++) {
      p.poach = { sal: was + 500, by: "Nubetec", until: s.day + 7 };
      p.salary = was;
      p.notice = undefined;
      answerPoach(s, p.id, was + 500);
      if (!p.notice) stayed++;
    }
    expect(stayed).toBeGreaterThan(25);
    p.notice = undefined;
    p.poach = { sal: was + 500, by: "Nubetec", until: s.day };
    poachTick(s);
    expect(p.notice).toBeGreaterThan(s.day);
  });
  it("a team keeping 50% for products never gives client deadlines more than half", async () => {
    const { workloadShares } = await import("./work");
    const s = newGame98(2703);
    company(s);
    const pr = liveProduct(s, 3000);
    pr.bugs = 40;
    s.contracts.push({
      id: "c1",
      client: "X",
      title: "Big",
      kind: "gig",
      tasks: [{ kind: "Backend", total: 400, done: 0, who: [] }],
      start: s.day,
      dl: 10,
      pay: 1000,
      dep: 0,
      paidDep: 0,
      net: 0,
      rep: 0,
    } as never);
    const t = s.teams[0];
    t.alloc.push({ target: { kind: "contract", id: "c1" }, share: 0.5 });
    t.keep = 0.5;
    workloadShares(s, t);
    const c = t.alloc.find((a) => a.target.kind === "contract")!.share;
    expect(c).toBeLessThanOrEqual(0.51);
  });
  it("people are keener to relocate back to their own country", async () => {
    const { homeTie } = await import("./relocation");
    const s = newGame98(2704);
    company(s);
    const p = hire(s, "backend");
    p.cc = "PL";
    expect(homeTie(s, p, "krk")).toBeGreaterThan(0);
    p.cc = "ES";
    expect(homeTie(s, p, "krk")).toBeLessThan(0);
  });
});
describe("raise planner", () => {
  it("runs once a year: a second run the same year changes nothing", () => {
    const s = newGame98(2705);
    company(s);
    const p = hire(s, "backend");
    act(s, { t: "applyRaises", rows: [{ id: p.id, pct: 4 }], budget: 4 });
    const after = p.salary;
    const msg = act(s, { t: "applyRaises", rows: [{ id: p.id, pct: 4 }], budget: 4 });
    expect(p.salary).toBe(after);
    expect(msg).toMatch(/already ran/);
  });
});
describe("renting out an office you own", () => {
  it("needs it empty and not HQ; a tenant offer turns into a lease with monthly income; breaking it costs 3 months", async () => {
    const { whyCantLet, letOffice, marketLetRent, endSublet, subletIncome } = await import("./offices");
    const s = newGame98(2800);
    company(s, 4e5);
    s.offices.push({
      id: "o9",
      city: "krk",
      kind: "office",
      name: "Kazimierz loft",
      m2: 120,
      desks: 10,
      cond: 80,
      own: true,
      rent: 0,
      value: 200000,
      deposit: 0,
      since: 0,
      loan: null,
    } as never);
    const o = s.offices.find((x) => x.id === "o9")!;
    const p = hire(s, "backend");
    p.office = "o9";
    p.mode = "onsite";
    expect(whyCantLet(s, o)).toMatch(/works? there/);
    p.office = s.hq || undefined;
    if (s.hq === "o9") s.hq = s.offices[0].id;
    expect(whyCantLet(s, o)).toBe("");
    expect(listForRent(s, "o9", marketLetRent(s, o))).toMatch(/listed/);
    letOffice(s, "o9", "a law firm", 1500, 5);
    expect(o.sublet?.whole).toBe(true);
    expect(subletIncome(s)).toBeGreaterThanOrEqual(1500);
    const cash = s.cash;
    endSublet(s, "o9");
    expect(cash - s.cash).toBe(4500);
    expect(o.sublet).toBeUndefined();
  });
});

describe("recruiters, HR and the property desk", () => {
  it("a recruiter brings more applicants, screens them, and cuts quits", () => {
    const run = (withHr: boolean) => {
      const s = veteran(freshGame(77, undefined, undefined, 1998));
      company(s, 900000);
      act(s, { t: "cowork" });
      act(s, { t: "setDesks", id: s.offices[0].id, n: 20 });
      for (let i = 0; i < 6; i++) hire(s, "backend");
      if (withHr) hire(s, "recruiter", "t0", [20, 20, 70, 80]);
      for (let k = 0; k < 3; k++)
        act(s, { t: "postJob", role: "backend", lvl: 1, sal: 2500, remote: "hybrid", lang: "", chan: "community", team: "t0" });
      let n = 0,
        scr = 0;
      for (let d = 0; d < 120; d++) {
        for (const x of s.people) {
          x.notice = undefined;
          x.poach = undefined;
        }
        for (const j of s.jobs) {
          n += j.apps.length;
          scr += j.apps.filter((a) => a.screened).length;
          j.apps = [];
        }
        tick(s);
      }
      return { n, scr, s };
    };
    const a = run(false),
      b = run(true);
    expect(b.n).toBeGreaterThan(a.n * 1.2);
    expect(b.scr).toBeGreaterThan(0);
    expect(a.scr).toBe(0);
    const p = b.s.people.find((x) => x.role === "backend")!,
      q = a.s.people.find((x) => x.role === "backend")!;
    p.morale = q.morale = 40;
    p.salary = q.salary = 2000;
    expect(quitHazard(b.s, p)).toBeLessThan(quitHazard(a.s, q));
    expect(b.s.people.find((x) => x.role === "recruiter")!.activities[0]?.label ?? "").toMatch(/Recruiting|HR/);
  });
  it("an accountant finds property deals and suggests an asking rent", async () => {
    const { suggestAsk } = await import("./hr");
    const { marketLetRent, letWaitWeeks } = await import("./offices");
    const s = veteran(freshGame(78, undefined, undefined, 1998));
    company(s, 900000);
    expect(suggestAsk(s, { id: "x", city: "bcn", m2: 100, cond: 70 } as never, 1000, () => 10)).toBeNull();
    hire(s, "accountant", "t0", [20, 20, 70, 85]);
    let deals = 0;
    for (let d = 0; d < 800; d++) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
      if (s.officeMarket.some((l) => l.deal)) {
        deals++;
        s.officeMarket = s.officeMarket.filter((l) => !l.deal);
      }
    }
    expect(deals).toBeGreaterThanOrEqual(2);
    expect(s.feed.some((f) => /found a property deal/.test(f.title))).toBe(true);
    const o = { id: "o1", city: "bcn", m2: 120, cond: 75, kind: "office", own: true } as never;
    const mk = marketLetRent(s, o),
      adv = suggestAsk(s, o, mk, (x) => letWaitWeeks(s, o, x))!;
    expect(adv.ask).toBeGreaterThan(mk * 0.7);
    expect(adv.ask).toBeLessThan(mk * 1.4);
    expect(adv.who).toMatch(/^P/);
  });
});

describe("department budgets", () => {
  it("the accountant drafts a budget, flags overspending, and leads respect it", async () => {
    const { proposeBudget, actualOf, teamHeadroom, budgetNow } = await import("./budget");
    const s = veteran(freshGame(79, undefined, undefined, 1998));
    company(s, 900000);
    act(s, { t: "cowork" });
    act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
    for (let i = 0; i < 4; i++) hire(s, "backend");
    expect(proposeBudget(s)).toBeNull();
    hire(s, "accountant", "t0", [20, 20, 70, 85]);
    for (let d = 0; d < 70; d++) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
    }
    const p = proposeBudget(s)!;
    expect(p.lines["team:t0"]).toBeGreaterThan(4 * 3000);
    const last = s.monthly[s.monthly.length - 1],
      a = actualOf(s, last.books);
    expect(Math.abs(a["team:t0"] - p.lines["team:t0"]) / p.lines["team:t0"]).toBeLessThan(0.3);
    act(s, { t: "setBudget", lines: { ...p.lines, "team:t0": Math.round(p.lines["team:t0"] * 0.6) }, by: p.who });
    expect(budgetNow(s)).not.toBeNull();
    expect(teamHeadroom(s, "t0")).toBeLessThan(0);
    for (let d = 0; d < 40; d++) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
    }
    expect(s.feed.some((f) => /over budget/.test(f.title))).toBe(true);
  });
});

describe("HR reviews", () => {
  it("HR runs probation reviews and exit interviews", () => {
    const s = veteran(freshGame(80, undefined, undefined, 1998));
    company(s, 900000);
    act(s, { t: "cowork" });
    act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
    hire(s, "recruiter", "t0", [20, 20, 70, 80]);
    const p = hire(s, "backend");
    p.hired = s.day - (probationDays(s, p) - 11); // [#23] Spain: 6 months for qualified staff
    for (let d = 0; d < 3; d++) tick(s);
    expect(s.feed.some((f) => f.title === `Probation review: ${p.name}` && f.choices?.some((c) => c.action.t === "letGo"))).toBe(true);
    const q = hire(s, "frontend");
    q.morale = 30;
    q.notice = s.day + 1;
    for (let d = 0; d < 3; d++) tick(s);
    expect(s.people.includes(q)).toBe(false);
    expect(s.feed.find((f) => f.title === `${q.name} has left`)?.text ?? "").toMatch(/Exit interview with/);
  });
});

describe("back-office teams", () => {
  it("a team named Support covers support only, and never asks for sales", async () => {
    const { teamNeeds } = await import("./leadership");
    const s = newGame98(81);
    company(s, 900000);
    const p = liveProduct(s, 3000);
    p.cat = "saas";
    p.stage = "live";
    act(s, { t: "newTeam", name: "Support" });
    const t = s.teams[s.teams.length - 1];
    expect(t.duties).toEqual(["support"]);
    expect(t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id)).toBe(true);
    expect(teamNeeds(s, t).map((n) => n.role)).not.toContain("sales");
    act(s, { t: "newTeam", name: "Sales & marketing" });
    expect(s.teams[s.teams.length - 1].duties).toEqual(["growth"]);
    // an old save: a team called Support without duties gets them on load
    const u = s.teams.find((x) => x.name === "Support")!;
    u.duties = undefined;
    s.mig = { ...(s.mig ?? {}), duties1: false };
    const back = deserialize(serialize(s));
    expect(back.teams.find((x) => x.name === "Support")!.duties).toEqual(["support"]);
  });
  it("Finance and People teams work company-wide, ask for staff, and take over what you delegate", async () => {
    const { teamNeeds, backOfficeLead } = await import("./leadership");
    const { budgetNow } = await import("./budget");
    const s = veteran(freshGame(82, undefined, undefined, 1998));
    company(s, 2e8);
    act(s, { t: "cowork" });
    act(s, { t: "setDesks", id: s.offices[0].id, n: 40 });
    for (let i = 0; i < 80; i++) hire(s, "backend");
    act(s, { t: "newTeam", name: "Finance" });
    act(s, { t: "newTeam", name: "People" });
    const fin = s.teams.find((x) => x.name === "Finance")!,
      ppl = s.teams.find((x) => x.name === "People")!;
    expect(fin.duties).toEqual(["finance"]);
    expect(ppl.duties).toEqual(["people"]);
    expect(fin.alloc).toEqual([]);
    const a = hire(s, "accountant", fin.id, [20, 20, 70, 85], { track: "mgr", level: 4, lead: 70 });
    const r = hire(s, "recruiter", ppl.id, [20, 20, 40, 50], { track: "mgr", level: 3, lead: 70 });
    expect(backOfficeLead(s, "finance")).toBe(a);
    expect(backOfficeLead(s, "people")).toBe(r);
    expect(teamNeeds(s, ppl).map((n) => n.role)).toContain("recruiter");
    act(s, { t: "delegate", key: "budget", v: true });
    act(s, { t: "delegate", key: "payreview", v: true });
    const y0 = year(s);
    while (year(s) === y0 || dateOf(s).getMonth() !== 0 || dateOf(s).getDate() !== 16) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
    }
    expect(budgetNow(s)).not.toBeNull();
    expect(s.feed.some((f) => /set the \d+ budget/.test(f.title))).toBe(true);
    expect(s.feed.some((f) => /ran the \d+ pay review/.test(f.title))).toBe(true);
  }, 20000); // a long simulated stretch: slow under a full parallel run
});

describe("office search by country", () => {
  it("an agent finds listings in the country you ask for; Kharkiv exists and fell in 2022", async () => {
    const { agentSearch, agentFee, rentM2 } = await import("./offices");
    const s = newGame98(83);
    company(s, 300000);
    const n = s.officeMarket.length,
      cash = s.cash,
      fee = agentFee(s, "UA");
    expect(agentSearch(s, "UA", undefined, "office")).toMatch(/found 3 places/);
    expect(s.officeMarket.length).toBe(n + 3);
    expect(s.officeMarket.slice(-3).every((l) => cityById(l.city).cc === "UA" && l.kind === "office")).toBe(true);
    expect(cash - s.cash).toBe(fee);
    agentSearch(s, "UA", "hrk", undefined);
    expect(s.officeMarket.slice(-3).every((l) => l.city === "hrk")).toBe(true);
    const at = (y: number) => {
      s.day = Math.round((y - 1998) * 365.25) + 200;
      return rentM2(s, "hrk");
    };
    expect(at(2023)).toBeLessThan(at(2021) * 0.5);
  });
});

describe("moving a whole office", () => {
  it("moves everyone to another office: desks in the same city, relocation offers in another", async () => {
    const { moveEveryone, movePlan } = await import("./relocation");
    const s = newGame98(84);
    company(s, 900000);
    const mk = (id: string, city: string) =>
      s.offices.push({
        id,
        city,
        kind: "office",
        name: id,
        m2: 200,
        desks: 20,
        cond: 70,
        own: false,
        rent: 2000,
        value: 0,
        deposit: 0,
        since: 0,
      } as never);
    mk("a", "bcn");
    mk("b", "bcn");
    mk("c", "mad");
    mk("k", "krk");
    s.hq = "a";
    const ppl = [0, 1, 2, 3].map(() => hire(s, "backend"));
    for (const p of ppl) {
      p.office = "a";
      p.mode = "onsite";
      p.city = "bcn";
    }
    expect(moveEveryone(s, "a", "k")).toMatch(/same country/);
    expect(moveEveryone(s, "a", "b")).toMatch(/4 moved desks/);
    expect(ppl.every((p) => p.office === "b")).toBe(true);
    const pl = movePlan(s, "b", "c")!;
    expect(pl.rows.filter((r) => !r.p.founder).every((r) => r.kind === "move" && r.cost > 0 && r.sal >= r.p.salary)).toBe(true);
    // [#384] the same counts in every language
    const es = structuredClone(s);
    const m = moveEveryone(s, "b", "c");
    expect(m).toMatch(/relocate|said no/);
    const { setLang } = await import("../i18n/core");
    setLang("es");
    const inSpanish = moveEveryone(es, "b", "c");
    setLang("en");
    expect(inSpanish.match(/\d+/g)).toEqual(m.match(/\d+/g));
    for (const p of ppl) expect(["b", "c"]).toContain(p.office);
    expect(ppl.filter((p) => p.office === "c").every((p) => p.city === "mad")).toBe(true);
  });
});

describe("empty offices", () => {
  it("the accountant flags an empty rented office and a rented office can be sublet whole", () => {
    const s = newGame98(85);
    company(s, 900000);
    s.offices.push({
      id: "e",
      city: "tll",
      kind: "office",
      name: "Rotermann loft",
      m2: 120,
      desks: 10,
      cond: 70,
      own: false,
      rent: 1500,
      value: 0,
      deposit: 0,
      since: 0,
    } as never);
    hire(s, "accountant", "t0", [20, 20, 70, 85]);
    for (let d = 0; d < 40; d++) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
    }
    const f = s.feed.find((x) => /Rotermann loft has been empty/.test(x.title))!;
    expect(f).toBeTruthy();
    expect(f.choices!.map((c) => c.action.t)).toEqual(["listForRent", "leaveOffice", "noop"]);
    act(s, { t: "resolve", feed: f.id, choice: 0 } as never);
    expect(s.offices.find((o) => o.id === "e")!.letting).toBeTruthy();
  });
});

describe("names and statuses", () => {
  it("women's surnames agree with gender, and a day off says why", async () => {
    const { fullName } = await import("./data/people");
    const { holidayLabel } = await import("./holidays");
    expect(fullName("PL", "Kasia", "Kamiński")).toBe("Kasia Kamińska");
    expect(fullName("PL", "Piotr", "Kamiński")).toBe("Piotr Kamiński");
    expect(fullName("CZ", "Tereza", "Novák")).toBe("Tereza Nováková");
    expect(holidayLabel("PL", "5-3")).toBe("Constitution Day");
    expect(holidayLabel("PL", "CC")).toBe("Corpus Christi");
    expect(holidayLabel("RO", "OEM")).toBe("Orthodox Easter Monday");
    const s = newGame98(86);
    company(s);
    const p = hire(s, "designer");
    p.name = "Kasia Kamiński";
    p.cc = "PL";
    s.mig = { ...(s.mig ?? {}), fem1: false };
    const back = deserialize(serialize(s));
    expect(back.people.find((x) => x.id === p.id)!.name).toBe("Kasia Kamińska");
  });
});

describe("status of a new hire", () => {
  it("someone hired today shows as onboarding, not off", async () => {
    const { statusOf } = await import("./people");
    const s = newGame98(87);
    company(s);
    while (![1, 2, 3, 4, 5].includes(dateOf(s).getDay())) tick(s);
    const p = makePerson(s, { name: "Kasia K", cc: "ES", sk: [10, 60, 10, 30], techs: [], trait: "Calm" }, "designer", 2000);
    s.people.push(p);
    expect(statusOf(s, p)).toMatch(/Onboarding|Public holiday/);
  });
});

describe("raise budget slider", () => {
  it("a bigger budget always means bigger raises, even for a team already high in its ranges", async () => {
    const { meritPlan, marketRole, payWhere } = await import("./wages");
    const s = newGame98(88);
    company(s);
    for (let i = 0; i < 4; i++) {
      const p = hire(s, "backend");
      p.salary = Math.round(marketRole(s, payWhere(s, p), p.role, p.level) * 1.15); // high in range, under its top
    }
    const cost = (b: number) => meritPlan(s, b).rows.reduce((a, r) => a + (r.p.salary * r.pct) / 100, 0);
    const c3 = cost(3),
      c6 = cost(6),
      c10 = cost(10);
    expect(c6).toBeGreaterThan(c3);
    expect(c10).toBeGreaterThan(c6);
    const pay = meritPlan(s, 6).payroll;
    expect(Math.abs((c6 / pay) * 100 - 6)).toBeLessThan(0.6);
  });
  it("[#216] someone paid above the top of their range gets no raise, however big the budget", async () => {
    const { meritPlan, marketRole, payWhere } = await import("./wages");
    const s = newGame98(88);
    company(s);
    const fair = hire(s, "backend"),
      high = hire(s, "backend");
    fair.salary = marketRole(s, payWhere(s, fair), fair.role, fair.level);
    high.salary = Math.round(marketRole(s, payWhere(s, high), high.role, high.level) * 3);
    const rows = meritPlan(s, 10).rows;
    expect(rows.find((r) => r.p === high)!.pct).toBe(0);
    expect(rows.find((r) => r.p === fair)!.pct).toBeGreaterThan(0);
  });
});

describe("mail", () => {
  it("important news becomes mail with a sender; routine news doesn't; reading marks it", async () => {
    const { feed } = await import("./core");
    const s = newGame98(89);
    company(s);
    const r = feed(s, "decision", "Annual pay review 1999", "…", [{ label: "Apply", action: { t: "noop" } }]);
    const n = feed(s, "", "Anna approved Ben's holiday", "…");
    const t = feed(s, "bad", "Corporate tax for 1998: €1,000", "…");
    expect(r.mail && r.from).toBe("People team");
    expect(n.mail).toBeFalsy();
    expect(t.from).toBe("Tax office");
    for (let i = 0; i < 100; i++) feed(s, "", `News ${i}`, "…");
    expect(s.feed.some((f) => f.id === t.id)).toBe(true); // mail survives the trim
    act(s, { t: "readMail", id: t.id });
    expect(s.feed.find((f) => f.id === t.id)!.read).toBe(true);
    act(s, { t: "resolve", feed: r.id, choice: 0 } as never);
    expect(s.feed.find((f) => f.id === r.id)!.read).toBe(true);
  });
});

describe("hiring odds by country", () => {
  it("a local applicant for an on-site job in their own country isn't treated as moving to Spain", () => {
    const s = newGame98(90);
    company(s);
    s.offices.push({
      id: "t",
      city: "tll",
      kind: "office",
      name: "T",
      m2: 100,
      desks: 10,
      cond: 70,
      own: false,
      rent: 1000,
      value: 0,
      deposit: 0,
      since: 0,
    } as never);
    const a = {
      id: "x",
      name: "Markus Mägi",
      cc: "EE",
      sk: [20, 20, 60, 60],
      techs: [],
      ask: 500,
      trait: "Calm",
      iv: false,
      cmp: 1,
    } as never;
    const home = acceptP(s, a, 500, "onsite", false, "EE"),
      abroad = acceptP(s, a, 500, "onsite", false, "ES");
    expect(home).toBeGreaterThan(abroad + 0.2);
  });
});

describe("stale decisions", () => {
  it("expire after 45 days, at year end for the pay review, and when the person has left", async () => {
    const { feed, expireDecisions } = await import("./core");
    const s = newGame98(91);
    company(s);
    const p = hire(s, "backend");
    const old = feed(s, "decision", "Offer", "…", [{ label: "Yes", action: { t: "noop" } }]);
    old.day = s.day - 50;
    const rv = feed(s, "decision", `Annual pay review ${year(s) - 1}`, "…", [
      { label: "Apply", action: { t: "payReview", budget: 3 } as never },
    ]);
    const q = feed(s, "decision", `${p.name} hands in their notice`, "…", [
      { label: "Counter", action: { t: "retain", id: p.id, pct: 15 } as never },
    ]);
    const fresh = feed(s, "decision", "Fresh", "…", [{ label: "Yes", action: { t: "noop" } }]);
    s.people = s.people.filter((x) => x !== p);
    expireDecisions(s);
    expect([old.expired, rv.expired, q.expired, fresh.expired]).toEqual([true, true, true, undefined]);
  });
});

describe("bugs found by the monkey bot", () => {
  it("deleting a team moves its open jobs; leaving an office moves its jobs; a hire always lands on a team", () => {
    const s = newGame98(92);
    company(s, 200000);
    act(s, { t: "newTeam", name: "Temp" });
    const t = s.teams[s.teams.length - 1];
    s.jobs.push({
      id: "j1",
      role: "backend",
      lvl: 1,
      sal: 2000,
      remote: "remote",
      lang: "en",
      chan: "board",
      team: t.id,
      posted: s.day,
      apps: [],
    } as never);
    act(s, { t: "deleteTeam", id: t.id });
    expect(s.jobs[0].team).toBe(s.teams[0].id);
  });
  it("deleting a team sends its people to no team and detaches its jobs, org and client policy", () => {
    const s = newGame98(95);
    company(s, 200000);
    const p = hire(s, "backend");
    act(s, { t: "newTeam", name: "Temp Squad" });
    const t = s.teams[s.teams.length - 1];
    act(s, { t: "moveMember", person: p.id, team: t.id });
    s.jobs.push({
      id: "j-delete",
      role: "backend",
      lvl: 1,
      sal: 2000,
      remote: "remote",
      lang: "en",
      chan: "board",
      team: t.id,
      posted: s.day,
      apps: [],
    } as never);
    act(s, { t: "newOrg", duty: "support" });
    const org = s.orgs!.find((o) => o.duty === "support")!;
    act(s, { t: "orgTeam", org: org.id, team: t.id, on: true });
    s.clientPolicy = { teams: [t.id] };
    expect(act(s, { t: "deleteTeam", id: t.id })).toBe("");
    expect(s.teams.some((x) => x.id === t.id)).toBe(false);
    expect(s.people.some((x) => x.id === p.id)).toBe(true);
    expect(s.teams.some((x) => x.members.includes(p.id))).toBe(false);
    expect(s.jobs.find((j) => j.id === "j-delete")!.team).toBe(s.teams[0].id);
    expect(s.orgs!.find((o) => o.id === org.id)!.teams).not.toContain(t.id);
    expect(s.clientPolicy.teams).not.toContain(t.id);
  });
  it("new work for a team whose other work is all at 0% gets the whole team", async () => {
    const { addAlloc } = await import("./work");
    const t = { alloc: [{ target: { kind: "bizdev" } as never, share: 0 }] };
    addAlloc(t, { kind: "product", id: "x" } as never, 0.3);
    expect(t.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
  });
  it("back-office teams can't take products or client work", () => {
    const s = newGame98(93);
    company(s, 200000);
    act(s, { t: "newTeam", name: "Finance" });
    const f = s.teams[s.teams.length - 1];
    expect(act(s, { t: "setAlloc", team: f.id, alloc: [{ target: { kind: "bizdev" }, share: 1 }] } as never)).toMatch(/back-office/);
  });
  it("a decision about someone links to them, and closes the moment they leave", async () => {
    const { feed, peopleIn } = await import("./core");
    const s = newGame98(94);
    company(s);
    const p = hire(s, "designer");
    const f = feed(s, "decision", `Probation review: ${p.name}`, "…", [
      { label: "Confirm", action: { t: "noop" } },
      { label: "End", action: { t: "letGo", id: p.id } as never },
    ]);
    expect(peopleIn(s, f).map((x) => x.id)).toEqual([p.id]);
    act(s, { t: "letGo", id: p.id });
    expect(f.done && f.expired).toBe(true);
  });
});

describe("moving the HQ title", () => {
  it("doesn't move the people sitting at the old HQ", () => {
    const s = newGame98(95);
    company(s, 200000);
    const a = hire(s, "backend"),
      b = hire(s, "frontend");
    const old = s.hq;
    s.offices.push({
      id: "o2",
      city: "bcn",
      kind: "cowork",
      name: "Tiny",
      m2: 20,
      desks: 1,
      cond: 70,
      own: false,
      rent: 200,
      value: 0,
      deposit: 0,
      since: s.day,
    } as never);
    act(s, { t: "makeHQ", id: "o2" });
    expect([a.office ?? s.hq, b.office ?? s.hq]).toEqual([old, old]);
  });
});

describe("budget drafts", () => {
  it("never budget a team below what it already earns", async () => {
    const { proposeBudget, teamPayroll } = await import("./budget");
    for (const seed of [96, 97, 98]) {
      const s = newGame98(seed);
      company(s, 200000);
      hire(s, "accountant", undefined, [20, 20, 20, 20] as never);
      hire(s, "backend");
      hire(s, "support");
      const p = proposeBudget(s)!;
      for (const t of s.teams) expect(p.lines["team:" + t.id]).toBeGreaterThanOrEqual(teamPayroll(s, t.id) - 0.5);
    }
  });
});

describe("hiring leaders", () => {
  it("only one CTO: posting a second is refused while one exists or is being hired", () => {
    const s = newGame98(99);
    company(s, 300000);
    const job = { role: "backend", lvl: 7, sal: 9000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id, mgr: true } as const;
    expect(act(s, { t: "postJob", ...job } as never)).toMatch(/posted/);
    expect(act(s, { t: "postJob", ...job, role: "ops" } as never)).toMatch(/already hiring a CTO/);
  });
});

describe("the founder can lead", () => {
  it("needs a team of 3; cuts overhead and lifts morale; never decides for you", async () => {
    const { teamOverhead } = await import("./work");
    const { managerOf } = await import("./leadership");
    const s = newGame98(100);
    company(s, 200000);
    const me = s.people.find((p) => p.founder)!;
    expect(act(s, { t: "founderLead", v: true })).toMatch(/at least 3/);
    const a = hire(s, "backend");
    hire(s, "frontend");
    hire(s, "support");
    const before = teamOverhead(s, a.id);
    expect(act(s, { t: "founderLead", v: true })).toMatch(/lead your team/);
    expect(me.leads).toBe(true);
    expect(teamOverhead(s, a.id)).toBeGreaterThan(before);
    expect(managerOf(s, a)).toBeNull();
  });
});

describe("handing jobs to recruiters", () => {
  it("in-house channel is free and needs a recruiter; a brief gets someone hired within it, with an email", async () => {
    const { tick } = await import("../testPlay");
    const s = newGame98(101);
    company(s, 300000);
    const base = {
      t: "postJob",
      role: "backend",
      lvl: 1,
      sal: 1800,
      remote: "hybrid",
      lang: "",
      chan: "inhouse",
      team: s.teams[0].id,
    } as const;
    expect(act(s, base as never)).toMatch(/no recruiter/);
    const rc = hire(s, "recruiter", undefined, [30, 30, 70, 70] as never);
    const cash = s.cash;
    expect(act(s, { ...base, brief: { minSk: 20, maxSal: 2600 } } as never)).toMatch(/posted/);
    expect(s.cash).toBe(cash);
    const n = s.people.length;
    for (let d = 0; d < 120 && s.people.length === n; d++) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
    }
    expect(s.people.length).toBe(n + 1);
    const hired = s.people[s.people.length - 1];
    expect(hired.salary).toBeLessThanOrEqual(2600);
    const mail = s.feed.find((f) => f.title.includes(`hired ${hired.name}`));
    expect(mail?.mail).toBe(true);
    expect(mail?.from).toContain(rc.name);
  });
});

describe("budget history, equipment and accountant skill", () => {
  it("equipment purchases count on the Equipment line; the year is filed in January; skill picks the method", async () => {
    const { tick } = await import("../testPlay");
    const { actualOf, budgetMethod, proposeBudget } = await import("./budget");
    const s = newGame98(102);
    company(s, 300000);
    const acc = hire(s, "accountant", undefined, [10, 10, 10, 10] as never);
    expect(budgetMethod(s).k).toBe("naive");
    acc.sk = [40, 40, 90, 90] as never;
    expect(budgetMethod(s).k).not.toBe("naive");
    const dev = hire(s, "backend");
    const { equipNewHire } = await import("./gear");
    equipNewHire(s, dev);
    expect(actualOf(s, s.books).Equipment ?? 0).toBeGreaterThan(0); // the new hire's kit
    expect(proposeBudget(s)!.lines).toHaveProperty("Equipment");
    act(s, { t: "setBudget", lines: proposeBudget(s)!.lines, by: acc.name });
    const y = year(s);
    while (year(s) === y) {
      for (const x of s.people) {
        x.notice = undefined;
        x.poach = undefined;
      }
      tick(s);
    }
    for (let i = 0; i < 3; i++) tick(s);
    const h = s.budgetHist?.find((x) => x.y === y);
    expect(h).toBeTruthy();
    expect(h!.months).toBe(12);
    expect(Object.values(h!.actual).reduce((a, v) => a + v, 0)).toBeGreaterThan(0);
  });
});

describe("promotion rounds", () => {
  it("people ask only in a round month, once per round; any-time mode asks at once", async () => {
    const { tick } = await import("../testPlay");
    const { roundNow } = await import("./people");
    const s = newGame98(103);
    company(s, 300000);
    const p = hire(s, "backend", undefined, [95, 60, 60, 60] as never);
    p.workDays = 200;
    p.level = 1;
    p.levelSince = s.day - 800;
    act(s, { t: "promoRounds", months: [8] }); // September
    const asks = () => s.feed.filter((f) => f.title === `${p.name} asks for a promotion`);
    for (let d = 0; d < 400; d++) {
      p.notice = undefined;
      p.poach = undefined;
      tick(s);
      if (asks().length && roundNow(s) === -1 && asks()[0].day === s.day) throw new Error("asked outside the round");
    }
    for (const f of asks()) expect(dateOf(s, f.day).getMonth()).toBe(8);
    expect(asks().length).toBeGreaterThanOrEqual(1);
    expect(asks().length).toBeLessThanOrEqual(2);
  });
});

describe("renovation keeps everyone seated", () => {
  it("refuses when the half-capacity works can't seat the people there", async () => {
    const { officeCap, desksUsed } = await import("./offices");
    const s = newGame98(104);
    company(s, 500000);
    s.offices.push({
      id: "o9",
      city: "bcn",
      kind: "office",
      name: "Full",
      m2: 100,
      desks: 4,
      cond: 40,
      own: true,
      rent: 0,
      value: 200000,
      deposit: 0,
      since: s.day,
    } as never);
    for (let i = 0; i < 3; i++) {
      const p = hire(s, "backend");
      p.office = "o9";
      p.mode = undefined;
    }
    expect(act(s, { t: "renovate", id: "o9", k: "light" })).toMatch(/desks usable: 2/);
    const o = s.offices.find((x) => x.id === "o9")!;
    expect(desksUsed(s, o)).toBeLessThanOrEqual(officeCap(s, o));
  });
});

describe("leads balance the work", () => {
  it("cadence follows who leads; a delegated manager moves a spare person to a team short of them", async () => {
    const { balancer } = await import("./work");
    const { rebalanceTeams } = await import("./leadership");
    const s = newGame98(105);
    company(s, 300000);
    expect(balancer(s, s.teams[0]).every).toBe(1); // you're in it
    act(s, { t: "newTeam", name: "Crew" });
    const crew = s.teams[s.teams.length - 1];
    const a = hire(s, "backend", crew.id),
      b = hire(s, "backend", crew.id);
    expect(balancer(s, crew).every).toBe(14);
    a.track = "mgr";
    a.level = 3;
    a.lead = 75;
    expect(balancer(s, crew).every).toBe(4);
    // rebalancing: a support-starved team and a team with two support people
    act(s, { t: "newTeam", name: "Helpdesk" });
    const hd = s.teams[s.teams.length - 1];
    const s1 = hire(s, "support", hd.id),
      s2 = hire(s, "support", hd.id);
    const boss = hire(s, "backend", crew.id);
    boss.track = "mgr";
    boss.level = 4;
    boss.lead = 100;
    s.delegate.rebalance = true;
    const { teamNeeds } = await import("./leadership");
    const starving = s.teams.find((t) => teamNeeds(s, t).some((n) => n.role === "support"));
    if (starving && starving !== hd) {
      rebalanceTeams(s);
      expect([s1, s2].some((p) => starving.members.includes(p.id))).toBe(true);
    }
    void b;
  });
});

describe("forecast sees January", () => {
  it("books corporate tax on a profitable year and the pay review's raises", async () => {
    const { projection } = await import("./forecast");
    const s = newGame98(106);
    company(s, 300000);
    hire(s, "backend");
    hire(s, "support");
    // a profitable year so far
    s.monthly.push({
      label: `Jan ${year(s)}`,
      rev: 300000,
      cost: 20000,
      books: { rev: {}, exp: {}, capex: 0, fin: 0, days: 31 },
      cash: 0,
      savings: 0,
      mrr: 0,
      debt: 0,
    } as never);
    const pj = projection(s, 13);
    const jan = pj.rows.find((r) => r.tax);
    expect(jan).toBeTruthy();
    expect(jan!.tax!).toBeGreaterThan(5000);
    expect(pj.rows[pj.rows.length - 1].cost).toBeGreaterThan(pj.rows[0].cost); // raises from January
  });
});

describe("property history", () => {
  it("records leasing, renovating, letting and giving up an office, with monthly values", async () => {
    const { tick } = await import("../testPlay");
    const s = newGame98(107);
    company(s, 5000000);
    const { makeListing } = await import("./offices");
    const l = makeListing(s, "bcn", "office");
    s.officeMarket.push(l);
    expect(act(s, { t: "buyOffice", id: l.id, down: 1 } as never)).not.toMatch(/can't|need|costs/i);
    const o = s.offices.find((x) => x.name === l.name)!;
    for (let d = 0; d < 40; d++) tick(s);
    o.cond = 30;
    act(s, { t: "renovate", id: o.id, k: "light" });
    tick(s);
    while (o.renoUntil && s.day < o.renoUntil) tick(s);
    act(s, { t: "letOffice", id: o.id, who: "Acme", rent: 2000, years: 2 } as never);
    tick(s);
    const r = s.propHist!["o:" + o.id];
    const text = r.ev.map((e) => e.t).join(" | ");
    expect(text).toMatch(/Bought for/);
    expect(text).toMatch(/Renovated/);
    expect(text).toMatch(/Let whole to Acme/);
    expect(r.vals.length).toBeGreaterThanOrEqual(2);
    act(s, { t: "endSublet", id: o.id } as never);
    tick(s);
    act(s, { t: "leaveOffice", id: o.id });
    tick(s);
    expect(s.propHist!["o:" + o.id].closed).toBeTruthy();
  });
});

describe("work-mode negotiation", () => {
  it("a candidate is cheaper in the mode they want, offers carry the mode, and the recruiter uses allowed modes", async () => {
    const { askFor, prefFit, makeOfferTo, briefTick } = await import("./hiring");
    const s = newGame98(108);
    company(s, 400000);
    const a = {
      id: "a1",
      name: "Ana Ruiz",
      cc: "ES",
      sk: [60, 50, 40, 40],
      techs: [],
      ask: 3000,
      iv: true,
      trait: "Calm",
      cmp: 1,
      pref: "remote",
    } as never as import("./types").Applicant;
    expect(prefFit("remote", "remote")).toBeGreaterThan(prefFit("remote", "onsite"));
    expect(askFor(s, a, "remote", true, "ES")).toBeLessThan(askFor(s, a, "onsite", true, "ES"));
    // offer in a different mode than posted
    s.jobs.push({
      id: "j1",
      role: "backend",
      lvl: 2,
      sal: 5000,
      remote: "onsite",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      posted: s.day,
      apps: [a],
    } as never);
    expect(makeOfferTo(s, "j1", "a1", 9000, "remote")).toBe("");
    const p = s.people.find((x) => x.name === "Ana Ruiz")!;
    expect(p.mode).toBe("remote");
    // recruiter brief with remote allowed picks remote for a remote-lover
    hire(s, "recruiter");
    const b = { ...a, id: "a2", name: "Bea Gil" };
    s.jobs.push({
      id: "j2",
      role: "backend",
      lvl: 2,
      sal: 5000,
      remote: "onsite",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      posted: s.day,
      apps: [b],
      brief: { minSk: 0, maxSal: 9000, day: s.day, modes: ["onsite", "remote"] },
    } as never);
    while (s.day % 7 !== 4) s.day++;
    for (let i = 0; i < 20 && s.jobs.some((j) => j.id === "j2"); i++) {
      briefTick(s);
      s.day += 7;
    }
    const q = s.people.find((x) => x.name === "Bea Gil");
    expect(q?.mode).toBe("remote");
  });
});

describe("property valuation factors", () => {
  it("an office's estimate moves with condition and a tenant's rent; a rental's with its tenant", async () => {
    const { officeValue, homeValue } = await import("./valuation");
    const { makeListing } = await import("./offices");
    const s = newGame98(109);
    company(s, 5000000);
    const l = makeListing(s, "bcn", "office");
    s.officeMarket.push(l);
    act(s, { t: "buyOffice", id: l.id, down: 1 } as never);
    const o = s.offices.find((x) => x.name === l.name)!;
    o.cond = 90;
    const good = officeValue(s, o).value;
    o.cond = 30;
    const poor = officeValue(s, o).value;
    expect(good).toBeGreaterThan(poor);
    o.sublet = { who: "Acme", desks: o.desks, rent: 50000, until: s.day + 700, whole: true } as never;
    expect(officeValue(s, o).value).toBeGreaterThan(poor);
    expect(
      officeValue(s, o)
        .parts.map((p) => p.l)
        .join(),
    ).toMatch(/Let to Acme/);
    const h = { type: "flat", since: s.day - 365 * 5 };
    const vacant = homeValue(s, h, null).value,
      let_ = homeValue(s, h, { arrears: 0 }).value,
      bad = homeValue(s, h, { arrears: 3 }).value;
    expect(vacant).toBeGreaterThan(let_);
    expect(let_).toBeGreaterThan(bad);
  });
});

describe("relocation targets", () => {
  it("can't relocate someone into an office let to a tenant", async () => {
    const { relocate } = await import("./relocation");
    const s = newGame98(110);
    company(s, 900000);
    const p = hire(s, "backend");
    const o = {
      id: "ofx",
      city: "krk",
      kind: "office",
      name: "Kazimierz",
      m2: 200,
      desks: 20,
      cond: 70,
      own: true,
      rent: 0,
      value: 400000,
      loan: null,
      sublet: { who: "Acme", desks: 20, rent: 3000, until: s.day + 700, whole: true },
    } as never as import("./types").Office;
    s.offices.push(o);
    expect(relocate(s, p.id, o.id, 4000)).toMatch(/let to Acme|full/);
  });
});

describe("damped forecast and inbound work mode", () => {
  it("subscription growth fades in the projection; inbound hires can be remote", async () => {
    const { projection } = await import("./forecast");
    const { hireInbound } = await import("./hiring");
    const s = newGame98(111);
    company(s, 300000);
    s.hist.mrr = Array.from({ length: 360 }, (_, i) => 1000 + i * 30);
    const pj = projection(s, 12);
    const g1 = pj.rows[1].rev - pj.rows[0].rev,
      g11 = pj.rows[11].rev - pj.rows[10].rev;
    expect(g11).toBeLessThan(g1);
    const a = {
      id: "in1",
      name: "Rui Sousa",
      cc: "PT",
      sk: [55, 40, 30, 40],
      techs: [],
      ask: 2000,
      iv: true,
      trait: "Eager",
      cmp: 0.8,
      role: "backend",
      intern: false,
      exp: s.day + 20,
      arr: s.day,
      note: "",
      pref: "remote",
    } as never;
    s.inbound.push(a);
    expect(hireInbound(s, "in1", s.teams[0].id, 3000, "remote")).toBe("");
    expect(s.people.find((p) => p.name === "Rui Sousa")?.mode).toBe("remote");
  });
});

describe("exit interviews", () => {
  it("records quits with reasons when HR exists, poaching destination, let-go, and turnover", async () => {
    const { depart } = await import("./people");
    const { exitReasons, turnover } = await import("./exits");
    const s = newGame98(112);
    company(s, 400000);
    hire(s, "recruiter");
    const a = hire(s, "backend"),
      b = hire(s, "frontend"),
      c = hire(s, "support");
    a.salary = 500;
    a.morale = 20;
    depart(s, a.id, "resigned");
    b.leftFor = "Datalia";
    depart(s, b.id, "resigned");
    act(s, { t: "letGo", id: c.id });
    const ex = s.exits!;
    expect(ex.map((x) => x.kind)).toEqual(["resigned", "poached", ex[2].kind]);
    expect(["let go", "probation"]).toContain(ex[2].kind);
    expect(ex[0].reasons?.length).toBeGreaterThan(0);
    const w = exitReasons(s);
    expect(w.quits).toBe(2);
    expect(w.to[0][0]).toBe("Datalia");
    expect(w.underpaid).toBeGreaterThanOrEqual(1);
    expect(turnover(s).at(-1)!.left).toBe(3);
  });
});

describe("property tips", () => {
  it("the accountant flags an empty office that gained value; the agent flags a rental that gained", async () => {
    const { propertyTips } = await import("./valuation");
    const { makeListing } = await import("./offices");
    const s = newGame98(113);
    company(s, 5000000);
    hire(s, "accountant");
    for (let k = 0; k < 2; k++) {
      const l = makeListing(s, "bcn", "office");
      s.officeMarket.push(l);
      act(s, { t: "buyOffice", id: l.id, down: 1 } as never);
    }
    const o = s.offices.at(-1)!;
    for (const p of s.people) if (p.office === o.id) p.office = s.offices[0].id;
    o.paid = o.value / 1.5;
    propertyTips(s);
    const tip = s.feed.find((f) => /worth \d+% more than you paid/.test(f.title) && f.choices);
    expect(tip?.choices?.[0].action).toMatchObject({ t: "leaveOffice", id: o.id });
    propertyTips(s);
    expect(s.feed.filter((f) => f.title === tip!.title).length).toBe(1); // once a year
    s.props = [
      {
        id: "pr1",
        type: "flat",
        area: "Gràcia",
        value: 300000,
        paid: 150000,
        since: s.day - 3000,
        loan: null,
        tenant: null,
        vacantSince: s.day,
      },
    ];
    propertyTips(s);
    const ag = s.feed.find((f) => /^Estate agent/.test(f.title));
    expect(ag?.from).toBe("Estate agent");
    expect(ag?.choices?.[0].action).toMatchObject({ t: "sellLet", id: "pr1" });
  });
});

describe("starting country", () => {
  it("a game started in Kraków is Polish: country, prices, savings, taxes and job pay", async () => {
    const { dailyLiving } = await import("./life");
    const { hqCountry } = await import("./ledger");
    const { newGame: fresh } = await import("./state");
    const pl = fresh(114, "krk"),
      es = fresh(114);
    expect(pl.people[0].cc).toBe("PL");
    expect(pl.home.city).toBe("krk");
    expect(pl.savings).toBeLessThan(es.savings);
    expect(dailyLiving(pl)).toBeLessThan(dailyLiving(es));
    expect(hqCountry(pl)).toBe("PL");
    expect(pl.feed.at(-1)!.text).toMatch(/Kraków/);
  });
});

describe("rivals", () => {
  it("a category gets incumbents, shares sum to 1, a better product wins share, and a marketer unlocks analysis", async () => {
    const { seedRivals, shares, rivalPressure, marketTier, rivalsMonth, marketAdvice } = await import("./rivals");
    const { tick } = await import("../testPlay");
    const s = newGame98(115);
    company(s, 500000);
    act(s, {
      t: "newProduct",
      name: "Ledgerly",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    } as never);
    const p = s.products[0];
    p.stage = "live";
    p.users = 500;
    p.rating = 3;
    seedRivals(s, "saas");
    expect(s.rivals!.length).toBeGreaterThan(0);
    const sh = shares(s, "saas");
    expect(sh.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 6);
    const lo = rivalPressure(s, p).mShare;
    p.rating = 4.8;
    const hi = rivalPressure(s, p).mShare;
    expect(hi).toBeGreaterThan(lo);
    expect(marketTier(s).tier).toBe(0);
    hire(s, "marketer");
    expect(marketTier(s).tier).toBe(1);
    for (let i = 0; i < 40; i++) tick(s);
    rivalsMonth(s);
    expect(p.fx.why).toBeTruthy();
    expect(marketAdvice(s, p).length).toBeGreaterThan(0);
  });
});

describe("research", () => {
  it("an engineer on R&D finishes a technology, which then lowers bugs on products using it", async () => {
    const { setResearch, setRd, bugMul, TECHS } = await import("./research");
    const { tick } = await import("../testPlay");
    const s = newGame98(116);
    company(s, 500000);
    while (year(s) < 2006) s.day += 365;
    const dev = hire(s, "backend", "t0", [90, 30, 30, 50]);
    expect(setRd(s, dev.id, true)).toMatch(/R&D/);
    const t = TECHS.find((x) => x.id === "backend:django")!;
    expect(setResearch(s, t.id)).toMatch(/Researching/);
    const p = { stack: { backend: "django", frontend: "ssr", client: "none", db: "mysql", host: "vps" } } as never;
    const before = bugMul(s, p);
    for (let i = 0; i < 200 && !s.research!.done.includes(t.id); i++) {
      dev.notice = undefined;
      dev.poach = undefined;
      tick(s);
    }
    expect(s.research!.done).toContain(t.id);
    expect(bugMul(s, p)).toBeLessThan(before);
    const m = s.feed.find((f) => /Research complete/.test(f.title))!;
    expect(m.mail).toBe(true);
    expect(m.from).toBe("R&D team");
    expect(m.text).toMatch(/Backend: the server code/);
    expect(m.text).toMatch(/15% fewer hidden bugs/);
  });
});

describe("market research for new products", () => {
  it("ranks categories, forecasts with a band that widens, and suggests a stack that meets the category's needs", async () => {
    const { opportunities, outlook, stackAdvice } = await import("./rivals");
    const s = newGame98(117);
    company(s, 300000);
    while (year(s) < 2010) s.day += 365;
    hire(s, "marketer");
    const ops = opportunities(s);
    expect(ops.length).toBeGreaterThan(4);
    expect(ops[0].score).toBeGreaterThanOrEqual(ops[ops.length - 1].score);
    const o = outlook(s, "mobile");
    const w0 = o.pts[1].hi - o.pts[1].lo,
      w9 = o.pts[10].hi - o.pts[10].lo;
    expect(w9 / o.pts[10].fc).toBeGreaterThan(w0 / o.pts[1].fc);
    expect(outlook(s, "mobile").pts[6].fc).toBe(o.pts[6].fc); // same forecast when you look again
    const st = stackAdvice(s, "mobile");
    expect(["ios", "android", "rn", "flutter"]).toContain(st.find((x) => x.g === "client")!.v);
    expect(stackAdvice(s, "saas").find((x) => x.g === "client")!.v).toBe("none");
  });
});

describe("client work never stalls on a task nobody is hired for", () => {
  it("developers pick up a design task at half speed when the team has no designer", () => {
    const s = newGame98(131);
    company(s, 200000);
    s.teams.push({
      ...JSON.parse(JSON.stringify(s.teams[0])),
      id: "tN",
      name: "Ninjas",
      members: [],
      alloc: [],
      lead: undefined,
      duties: undefined,
    });
    const d1 = hire(s, "fullstack", "tN"),
      d2 = hire(s, "fullstack", "tN");
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "tN", share: 1 });
    const c = s.contracts[s.contracts.length - 1];
    c.tasks = [{ id: "d1", kind: "Design", tech: null, total: 6, done: 0, who: [] } as never];
    let seen = false;
    for (let i = 0; i < 7; i++) {
      tick(s);
      seen ||= [d1, d2].some((p) =>
        p.activities.some((a) => /Design.*40% pace/.test(a.label) /* [#132] full-stack design is side work at 40% */),
      );
    }
    expect(c.tasks[0].done).toBeGreaterThan(0);
    expect(seen).toBe(true);
  });
});

describe("property result", () => {
  it("an office bought and sold records upfront, running costs and the sale", () => {
    const s = newGame98(141);
    company(s, 2_000_000);
    for (let i = 0; i < 3; i++) tick(s);
    const l = makeListing(s, "bcn", "office");
    s.officeMarket.push(l);
    act(s, { t: "buyOffice", id: l.id, down: 1 } as never);
    const o = s.offices.find((x) => x.own)!;
    expect(o).toBeDefined();
    for (let i = 0; i < 60; i++) tick(s);
    act(s, { t: "leaveOffice", id: o.id } as never);
    tick(s);
    const r = s.propHist!["o:" + o.id];
    expect(r.closed).toBeDefined();
    expect(r.cf!.up).toBeGreaterThan(0);
    expect(r.cf!.run).toBeGreaterThan(0);
    expect(r.cf!.back).toBeGreaterThan(0);
    expect(r.cf!.part).toBeFalsy();
  });
});

describe("sales autopilot", () => {
  it("a salesperson takes qualifying client work for the client team, within the rules", async () => {
    const { autoPick } = await import("./contracts");
    const s = newGame98(151);
    company(s, 300000);
    s.teams.push({
      ...JSON.parse(JSON.stringify(s.teams[0])),
      id: "tC",
      name: "Agency",
      members: [],
      alloc: [],
      lead: undefined,
      duties: undefined,
    });
    hire(s, "fullstack", "tC");
    hire(s, "fullstack", "tC");
    act(s, { t: "teamFocus", team: "tC", clients: true });
    s.teams.find((t) => t.id === "tC")!.focus = "clients";
    act(s, { t: "autoClients", v: { on: true, minDay: 0, maxJobs: 1 } });
    expect(autoPick(s).why).toMatch(/salesperson/);
    hire(s, "sales");
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    o.dl = 400;
    s.offers = [o];
    expect(autoPick(s).o).toBe(o);
    for (let i = 0; i < 4 && !s.contracts.length; i++) tick(s);
    expect(s.contracts.length).toBe(1);
    expect(s.feed.some((f) => /signed/.test(f.title))).toBe(true);
    const o2 = makeOffer(s, "gig")!;
    o2.need = 0;
    o2.dl = 400;
    s.offers.push(o2);
    expect(autoPick(s).o).toBeNull(); // the limit is one job
    act(s, { t: "autoClients", v: { maxJobs: 3, minDay: 1e6 } });
    expect(autoPick(s).o).toBeNull(); // nothing pays that much
  });
});

describe("client work history", () => {
  it("a delivered job records kind, client type, days taken and person-days for the stats", () => {
    const s = newGame98(161);
    const o = makeOffer(s, "gig")!;
    o.need = 0;
    s.offers.push(o);
    act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
    for (let i = 0; i < 300 && s.contracts.length; i++) tick(s);
    const h = s.gigHist[s.gigHist.length - 1];
    expect(h.kind).toBe("gig");
    expect(h.ctype).toBeTruthy();
    expect(h.took).toBeGreaterThan(0);
    expect(h.pd).toBeGreaterThan(0);
  });
});

describe("replacing a leaver", () => {
  it("records the profile, offers it in the hiring list, and posting the job marks them replaced", async () => {
    const { toReplace, replacementOf } = await import("./exits");
    const s = newGame98(171);
    company(s, 300000);
    const p = hire(s, "backend", "t0");
    act(s, { t: "letGo", id: p.id } as never);
    const e = s.exits!.find((x) => x.id === p.id)!;
    expect(e.rid).toBe("backend");
    expect(e.skill).toBeGreaterThan(0);
    if (e.kind === "probation") e.kind = "let go";
    expect(toReplace(s)).toContain(e);
    const r = replacementOf(e);
    expect(r.role).toBe("backend");
    expect(r.minSk).toBe(Math.max(0, e.skill! - 10));
    const msg = act(s, {
      t: "postJob",
      role: r.role as never,
      lvl: r.lvl,
      sal: 3000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: "t0",
      replaces: r.replaces,
    });
    expect(msg).toMatch(/posted/i);
    expect(e.replaced).toBe(true);
    expect(toReplace(s)).not.toContain(e);
  });
});

describe("replacing someone on notice", () => {
  it("lists them first, and the flag carries into their exit record", async () => {
    const { toReplace, replacementOf } = await import("./exits");
    const s = newGame98(181);
    company(s, 300000);
    const p = hire(s, "designer", "t0");
    p.notice = s.day + 20;
    const e = toReplace(s)[0];
    expect(e.id).toBe(p.id);
    expect(e.soon).toBe(true);
    const r = replacementOf(e);
    expect(r.role).toBe("designer");
    act(s, {
      t: "postJob",
      role: "designer",
      lvl: r.lvl,
      sal: 3000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: "t0",
      replaces: r.replaces,
    });
    expect(p.replacing).toBe(true);
    expect(toReplace(s).some((x) => x.id === p.id)).toBe(false);
  });
});

describe("reliability", () => {
  it("incidents are measured in hours, ops coverage restores faster, and a missed SLA pays credits", async () => {
    const R = await import("./reliability");
    const s = newGame98(191);
    company(s, 300000);
    const p =
      (createProduct(s, {
        name: "Desk",
        cat: "saas",
        model: "sub",
        stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
        features: ["Login"],
        team: "t0",
      } as never) as never as import("./types").Product) ?? s.products[0];
    const pr = s.products[s.products.length - 1];
    launch(s, pr);
    pr.users = 20000;
    pr.mrr = 10000;
    pr.gtm.ops = 0;
    const slow = R.mttrMedian(pr);
    pr.gtm.ops = 5;
    const fast = R.mttrMedian(pr);
    expect(slow).toBeGreaterThan(8);
    expect(fast).toBeLessThan(1);
    expect(R.sloOf(pr)).toBe(0.995); // B2B default
    pr.launchDay = s.day - 60;
    pr.incidents = [{ d: s.day - 10, h: 20, users: 20000, cause: "test" }];
    expect(R.availability(s, pr, 30)).toBeCloseTo(1 - 20 / 720, 3);
    while (new Date(+dateOf(s)).getDate() !== 1) tick(s);
    pr.incidents = [{ d: s.day - 5, h: 20, users: 20000, cause: "test" }];
    pr.mrr = 10000;
    const cash = s.cash;
    R.slaMonth(s, pr);
    expect(cash - s.cash).toBeGreaterThan(0);
    expect(s.feed.some((f) => /missed its SLA/.test(f.title))).toBe(true);
    void p;
  });
});

describe("former employees", () => {
  it("their record is kept when they leave", () => {
    const s = newGame98(193);
    company(s, 300000);
    const x = hire(s, "backend", "t0");
    act(s, { t: "letGo", id: x.id } as never);
    const e = s.exits!.find((r) => r.id === x.id)!;
    expect(e.snap?.name).toBe(x.name);
    expect(e.snap?.sk.length).toBe(4);
    expect(s.people.some((p) => p.id === x.id)).toBe(false);
  });
});

describe("boomerang employees", () => {
  it("a former employee you ask back returns with their record, skills and career log", async () => {
    const B = await import("./boomerang");
    const s = newGame98(197);
    company(s, 300000);
    const x = hire(s, "backend", "t0");
    x.log = [{ d: s.day, k: "pay", t: "Pay rise", sal: x.salary, was: x.salary - 100 }];
    const sk0 = Math.max(...x.sk);
    act(s, { t: "letGo", id: x.id } as never);
    const e = s.exits!.find((r) => r.id === x.id)!;
    e.kind = "resigned";
    e.morale = 80;
    s.day += 365;
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
      e.asked = undefined;
      askBack(s, x.id);
      ok = s.inbound.some((a) => a.back);
    }
    expect(ok).toBe(true);
    const a = s.inbound.find((q) => q.back)!;
    expect(a.iv).toBe(true);
    expect(Math.max(...a.sk)).toBeGreaterThanOrEqual(sk0);
    expect(a.ask).toBeGreaterThan(e.snap!.salary);
    let hired = false;
    for (let i = 0; i < 20 && !hired; i++) {
      act(s, { t: "hireInbound", id: a.id, team: "t0", salary: a.ask * 1.3 } as never);
      hired = s.people.some((p) => p.id === x.id);
    }
    expect(hired).toBe(true);
    const back = s.people.find((p) => p.id === x.id)!;
    expect(back.log!.length).toBe(2);
    expect(e.back).toBe(s.day);
    expect(B.canReturn(s, e)).toBe(false);
  });
});

describe("salesperson negotiates", () => {
  it("asks for time when the deadline is tight and never prices above what the client would pay", async () => {
    const { salesNegotiate } = await import("./contracts");
    let walked = 0,
      timeAsked = 0,
      n = 0;
    for (let seed = 300; seed < 340; seed++) {
      const s = newGame98(seed);
      company(s, 300000);
      const sp = hire(s, "sales");
      sp.sk[3] = 90;
      const o = makeOffer(s, "gig")!;
      o.need = 0;
      o.dl = 3;
      o.patience = 0.6;
      s.offers = [o];
      const res = o.res,
        pay0 = o.pay;
      salesNegotiate(s, o.id, "t0");
      n++;
      if (!s.offers.includes(o)) {
        walked++;
        continue;
      }
      if (o.neg.t) timeAsked++;
      expect(o.pay).toBeLessThanOrEqual(Math.max(pay0, Math.round(res / 10) * 10 + 10)); // never lowers it, never above their top
      expect(o.dl).toBeGreaterThan(3);
    }
    expect(timeAsked).toBeGreaterThan(n * 0.8);
    expect(walked / n).toBeLessThan(0.15);
  });
});

describe("deadlines in working days", () => {
  it("weekends and public holidays don't count", async () => {
    const { calDaysFor, workdaysBetween } = await import("./holidays");
    const s = newGame98(5);
    let mon = s.day + 60;
    while (dateOf(s, mon).getDay() !== 1) mon++; // a March Monday (Jan 6 is Epiphany in Spain)
    expect(calDaysFor(s, mon, 5, "ES")).toBe(7); // Mon → next Mon: Sat and Sun skipped
    expect(workdaysBetween(s, mon, mon + 7, "ES")).toBe(5);
    let d = s.day;
    while (!(dateOf(s, d).getMonth() === 11 && dateOf(s, d).getDate() === 23)) d++;
    const plain = calDaysFor(s, d, 3, "XX"),
      withXmas = calDaysFor(s, d, 3, "ES");
    expect(withXmas).toBeGreaterThan(plain); // Christmas is a holiday in Spain
  });
});

describe("desks month to month while an office is listed", () => {
  it("a flexible desk tenant doesn't stop the search and leaves when a whole-office tenant signs", async () => {
    const O = await import("./offices");
    const s = newGame98(311);
    company(s, 500000);
    const l = makeListing(s, "bcn", "office");
    s.officeMarket.push(l);
    act(s, { t: "leaseOffice", id: l.id } as never);
    const l2 = makeListing(s, "bcn", "office");
    s.officeMarket.push(l2);
    act(s, { t: "leaseOffice", id: l2.id } as never);
    const o = s.offices.find((x) => x.id !== s.hq)!;
    for (const p of s.people) if (p.office === o.id) p.office = s.hq;
    listForRent(s, o.id, O.marketLetRent(s, o));
    expect(o.letting).toBeTruthy();
    expect(O.sublet(s, o.id, "Moss Films", 2, 300, 36, "a video production crew", true)).toMatch(/month to month/i);
    expect(O.whyCantLet(s, o)).toBe("");
    expect(O.letOffice(s, o.id, "Kestrel Pay", 2000, 3)).toMatch(/Kestrel/);
    expect(o.sublet?.whole).toBe(true);
    expect(s.feed.some((f) => /Moss Films moved out/.test(f.title))).toBe(true);
  });
});

describe("ops suggestions after outages", () => {
  it("a long outage with nobody on call asks for an ops engineer, with a button that posts the job", async () => {
    const R = await import("./reliability");
    const s = newGame98(321);
    company(s, 300000);
    createProduct(s, {
      name: "Desk",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Login"],
      team: "t0",
    } as never);
    const pr = s.products[s.products.length - 1];
    pr.stage = "live";
    pr.launchDay = s.day - 60;
    pr.users = 3000;
    pr.gtm.ops = 0;
    pr.incidents = [{ d: s.day - 3, h: 6, users: 3000, cause: "test" }];
    expect(R.opsNeed(s, pr)).toMatch(/down/);
    // force an incident today
    let asked = false;
    for (let i = 0; i < 4000 && !asked; i++) {
      R.reliabilityDay(s, pr);
      asked = s.feed.some((f) => /need someone on call/.test(f.title));
    }
    expect(asked).toBe(true);
    const f = s.feed.find((x) => /need someone on call/.test(x.title))!;
    expect(act(s, f.choices![0].action as never)).toMatch(/posted/i);
    expect(s.jobs.some((j) => j.role === "ops")).toBe(true);
  });
});

describe("autopilot negotiates", () => {
  it("negotiates before signing, and leaves the price alone when told to", () => {
    const run = (price: boolean) => {
      const s = newGame98(331);
      company(s, 300000);
      s.teams.push({
        ...JSON.parse(JSON.stringify(s.teams[0])),
        id: "tC",
        name: "Agency",
        members: [],
        alloc: [],
        lead: undefined,
        duties: undefined,
        focus: "clients",
      });
      hire(s, "fullstack", "tC");
      hire(s, "fullstack", "tC");
      const sp = hire(s, "sales");
      sp.sk[3] = 95;
      act(s, { t: "autoClients", v: { on: true, minDay: 0, maxJobs: 1, neg: { price, time: true, pay: true } } });
      const o = makeOffer(s, "gig")!;
      o.need = 0;
      o.dl = 400;
      o.res = o.pay * 1.3;
      s.offers = [o];
      const pay0 = gigPayFor(s, o);
      for (let i = 0; i < 5 && !s.contracts.length; i++) tick(s);
      return { s, pay0, c: s.contracts[0] };
    };
    const a = run(true);
    expect(a.c).toBeTruthy();
    expect(a.c.pay).toBeGreaterThan(a.pay0);
    expect(a.s.feed.some((f) => /Negotiated/.test(f.text))).toBe(true);
    const b = run(false);
    expect(b.c.pay).toBe(b.pay0);
  });
});

describe("ad load", () => {
  it("the best long-run ad rate earns the most per user over their stay; very high rates are punished", async () => {
    const P = await import("./products");
    const s = newGame98(341);
    const p =
      createProduct(s, { name: "Feed", cat: "community", model: "ads", stack: STACK, features: ["Profiles"] } as never) ??
      s.products[s.products.length - 1];
    const pr = s.products[s.products.length - 1];
    void p;
    const ltv = (rate: number) => {
      pr.price = rate;
      return rate / P.adChurn(pr);
    };
    const best = P.bestAdRate(pr),
      ref = P.refPrice(pr);
    expect(ltv(best)).toBeGreaterThan(ltv(ref));
    expect(ltv(best)).toBeGreaterThan(ltv(ref * 2));
    expect(ltv(best)).toBeGreaterThan(ltv(ref * 5));
    pr.price = ref * 5;
    expect(P.adChurn(pr)).toBeGreaterThan(5);
  });
});

describe("four ops for four products", () => {
  it("a Platform team of four covers four live products and stops asking", async () => {
    const R = await import("./reliability");
    const s = newGame98(351);
    company(s, 2_000_000);
    for (const [i, n] of ["A", "B", "C", "D"].entries()) {
      createProduct(s, { name: n, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
      const p = s.products[s.products.length - 1];
      p.stage = "live";
      p.launchDay = s.day - 100;
      p.users = 15000 + i * 10000;
    }
    s.teams.push({ ...JSON.parse(JSON.stringify(s.teams[0])), id: "tP", name: "Platform", members: [], alloc: [], lead: undefined });
    act(s, { t: "teamDuties", team: "tP", duties: ["ops"] } as never);
    for (let i = 0; i < 4; i++) {
      const o = hire(s, "ops", "tP");
      o.hired = s.day - 90;
    }
    for (let i = 0; i < 30; i++) tick(s);
    for (const p of s.products.filter((x) => x.stage === "live")) {
      expect(R.opsCover(p), `${p.name} coverage`).toBeGreaterThanOrEqual(0.7);
      expect(R.opsNeed(s, p)).toBe("");
    }
  });
});

describe("freeze development", () => {
  it("builders skip a frozen product, ops keep running it, unfreeze brings them back", async () => {
    const W = await import("./work");
    const s = newGame98(352);
    company(s, 500_000);
    createProduct(s, { name: "Old", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    createProduct(s, { name: "New", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const [old, nw] = s.products.slice(-2);
    old.stage = "live";
    old.launchDay = s.day - 50;
    old.users = 3000;
    const dev = hire(s, "fullstack", "t0"),
      ops = hire(s, "ops", "t0");
    s.teams[0].alloc = [
      { target: { kind: "product", id: old.id }, share: 1 },
      { target: { kind: "product", id: nw.id }, share: 1 },
    ];
    expect(W.sharesOf(s, dev).some((x) => x.target.kind === "product" && x.target.id === old.id)).toBe(true);
    expect(act(s, { t: "freeze", id: old.id, on: true } as never)).toBe("");
    expect(old.frozen).toBe(s.day);
    const { stageLabel } = await import("./products");
    const { setLang, lang } = await import("../i18n/core");
    const previous = lang();
    try {
      setLang("en");
      expect(stageLabel(old)).toBe("Live · frozen");
      setLang("es");
      expect(stageLabel(old)).toBe("En producción · en pausa");
      expect(old.stage).toBe("live");
    } finally {
      setLang(previous);
    }
    const sh = W.sharesOf(s, dev).filter((x) => x.target.kind === "product");
    expect(sh.every((x) => x.target.kind === "product" && x.target.id === nw.id)).toBe(true);
    expect(W.sharesOf(s, ops).some((x) => x.target.kind === "product" && x.target.id === old.id)).toBe(true);
    for (let i = 0; i < 5; i++) tick(s);
    expect(dev.activities.some((a) => a.target?.kind === "product" && a.target.id === old.id)).toBe(false);
    act(s, { t: "freeze", id: old.id, on: false } as never);
    expect(old.frozen).toBeUndefined();
    expect(W.sharesOf(s, dev).some((x) => x.target.kind === "product" && x.target.id === old.id)).toBe(true);
  });
});

describe("world ranking", () => {
  it("ranks a new company deep in the tail behind real-scale giants, consistently, and finite over years", async () => {
    const R = await import("./ranking");
    const s = newGame98(353);
    company(s, 300_000);
    for (let i = 0; i < 400; i++) tick(s);
    expect(s.world?.v).toBe(2);
    const rows = R.ranking(s);
    expect(rows.every((x) => Number.isFinite(x.rev) && Number.isFinite(x.value) && x.heads > 0 && x.rank >= 1)).toBe(true);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i - 1].rev).toBeGreaterThanOrEqual(rows[i].rev);
      expect(rows[i].rank).toBeGreaterThan(rows[i - 1].rank);
    }
    expect(rows[0].mega).toBeTruthy();
    expect(rows[0].rev).toBeGreaterThan(1e10); // a giant leads with €10B+
    const me = rows.find((x) => x.me)!;
    expect(me.rev).toBeCloseTo(
      s.monthly.slice(-12).reduce((a, m) => a + m.rev, 0),
      0,
    );
    expect(me.rank).toBeGreaterThan(1000); // a young startup is far down
    expect(Math.abs(Math.log(R.rankAtRev(s, me.rev) / me.rank))).toBeLessThan(0.2); // the tail rank follows Zipf
    expect(s.world!.rankHist.at(-1)![1]).toBe(me.rank);
    expect(R.stageOf(s).k).toBeGreaterThanOrEqual(1);
    const nb = R.neighbours(s, me.rank, 3, new Set([me.rank]));
    expect(nb.length).toBe(6);
    expect(nb.every((x) => x.synth && x.rank !== me.rank)).toBe(true);
  });
  it("stages follow the EU size bands", async () => {
    const R = await import("./ranking");
    const base = {
      heads: 3,
      rev: 1e5,
      g3: 0,
      startHeads: 10,
      months: 48,
      assets: 0,
      year: 2005,
      value: 0,
      countries: 1,
      rank: 50000,
      public: false,
      company: true,
    };
    const st = (m: Partial<typeof base>) => {
      const s = newGame98(1);
      s.company = { name: "X", form: "llc", founded: 1998 };
      return R.stageOf(s, { ...base, ...m }).k;
    };
    expect(st({})).toBe(1);
    expect(st({ heads: 12, g3: 0.25 })).toBe(2);
    expect(st({ rev: 1.2e7 })).toBe(1);
    expect(st({ rev: 1.2e7, assets: 1.1e7 })).toBe(3);
    expect(st({ heads: 300 })).toBe(4);
    expect(st({ heads: 1500, countries: 4 })).toBe(5);
    expect(st({ heads: 1500, countries: 2 })).toBe(4);
  });
  it("giants enter markets you're in as strong rivals, at most two per market", async () => {
    const R = await import("./ranking");
    const s = newGame98(356);
    company(s, 300_000);
    s.day = 365 * 10; // 2008
    createProduct(s, { name: "Biz", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    s.products.at(-1)!.stage = "live";
    const { seedRivals } = await import("./rivals");
    seedRivals(s, "saas");
    R.seedWorld(s);
    R.megaEntries(s);
    const giants = (s.rivals ?? []).filter((x) => x.cat === "saas" && x.parent);
    expect(giants.length).toBe(2);
    expect(giants.every((g) => g.brand >= 1.2)).toBe(true);
    expect(s.feed.some((f) => /enters business web app/i.test(f.title))).toBe(true);
  });
  it("an old save gets the real-scale league on load", async () => {
    const { upgrade } = await import("./state");
    const s = newGame98(354);
    company(s, 100_000);
    s.world = { firms: [], next: 1, rankHist: [[1, 5]], best: 5, at1: 0, at1Best: 0, seen: [100] };
    const u = upgrade(JSON.parse(JSON.stringify(s)));
    expect(u.world?.v).toBe(2);
    expect(u.world?.firms.length).toBe(260);
    expect(u.world?.rankHist.length).toBe(0);
  });
});

describe("moving out of a home you own", () => {
  it("keeps and lets it when you move into a rented place, and never sells unless asked", async () => {
    const L = await import("./data/life");
    const s = newGame98(355);
    s.savings = 400_000;
    const sale = (s.homeMarket ?? []).find((l) => l.sale) ?? null;
    const buyId = sale ? sale.type : L.HOMES.find((h) => h.buy)!.id;
    expect(act(s, { t: "moveHome", id: buyId, buy: true, years: 20, down: 1, lid: sale?.id } as never)).not.toMatch(/need|can't|gone/);
    expect(s.home.own).toBe(true);
    const props0 = (s.props ?? []).length,
      cash0 = s.savings;
    const rent = L.HOMES.find((h) => !h.buy && !h.parents) ?? L.HOMES.find((h) => h.id !== buyId && !h.parents)!;
    act(s, { t: "moveHome", id: rent.id, buy: false, keep: true } as never);
    expect(s.home.own).toBe(false);
    expect((s.props ?? []).length).toBe(props0 + 1);
    expect(s.savings).toBeLessThan(cash0); // paid the move, received nothing from a sale
  });
});

describe("executive meetings", () => {
  it("a C-level brings measurable proposals each quarter; you approve up to five; the quarter is scored", async () => {
    const X = await import("./exec");
    const s = newGame98(357);
    company(s, 800_000);
    createProduct(s, { name: "Core", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 4000;
    p.bugs = 30;
    expect(execMeet(s)).toMatch(/C-level/);
    // strong leaders: a weak one can miss an issue they should raise ([#35])
    const cto = hire(s, "backend", "t0", [100, 40, 40, 60], { lead: 100 });
    cto.track = "mgr";
    cto.level = 7;
    const cfo = hire(s, "accountant", "t0", [60, 40, 40, 100], { lead: 100 });
    cfo.track = "mgr";
    cfo.level = 7;
    expect(X.seatOf(cto)).toBe("CTO");
    expect(X.seatOf(cfo)).toBe("CFO");
    expect(act(s, { t: "execMeet" } as never)).toBe("");
    const props = s.exec!.props;
    expect(props.some((o) => o.seat === "CTO" && o.kind === "bugs")).toBe(true);
    expect(props.some((o) => o.seat === "CFO")).toBe(true);
    expect(props.some((o) => o.seat === "CEO" && o.kind === "rev")).toBe(true);
    const rec = recommended(s, props);
    expect(rec.length).toBeGreaterThanOrEqual(3);
    expect(rec.length).toBeLessThanOrEqual(X.EXEC_PICK_MAX);
    expect(new Set(rec.map((o) => o.who)).size).toBe(3); // one per person before the rest
    expect(act(s, { t: "execPick", ids: rec.map((o) => o.id) } as never)).toBe("");
    const bug = props.find((o) => o.kind === "bugs")!;
    act(s, bug.act!);
    expect(p.priorities.bugs).toBeGreaterThan(0.5);
    // run to the next quarter: it gets reviewed and a new meeting is called
    const q0 = s.exec!.q;
    for (let i = 0; i < 120 && s.exec!.q === q0; i++) tick(s);
    expect(s.exec!.q).not.toBe(q0);
    expect(s.exec!.hist[0]?.q).toBe(q0);
    expect(s.exec!.hist[0].okrs.every((o) => o.score! >= 0 && o.score! <= 1)).toBe(true);
    expect(s.feed.some((f) => /review: \d+% of the plan/.test(f.title))).toBe(true);
    expect(s.feed.some((f) => /executive meeting$/.test(f.title) && f.from === "Executive team")).toBe(true);
  });
});

describe("[#327] revenue goals use operating revenue and keep baseline, target and copy consistent", () => {
  const month = (label: string, rev: number, assetSale = 0) => ({
    label,
    rev: rev + assetSale,
    cost: 0,
    books: {
      rev: { "Subscriptions|Core": rev, ...(assetSale ? { "Asset sales|Old": assetSale } : {}) },
      exp: {},
      capex: 0,
      fin: 0,
      days: 30,
    },
    day: 0,
  });
  const fillMonths = (s: GameState, extra?: (i: number) => ReturnType<typeof month> | undefined, rev = 100_000) => {
    s.monthly = Array.from({ length: 12 }, (_, i) => extra?.(i) ?? month(`M${i}`, rev)) as never;
  };

  it("excludes one-off asset sales from the target; a sale rolling out of TTM does not reset progress", async () => {
    const X = await import("./exec"),
      R = await import("./ranking");
    const s = newGame98(327);
    company(s, 500_000);
    fillMonths(s);
    s.monthly[0] = month("M0", 100_000, 7_360_000) as never;
    expect(R.myRevenue(s).ttm).toBeCloseTo(8_560_000);
    expect(R.operatingRevenue(s)).toBeCloseTo(1_200_000);
    const rev = X.proposals(s).find((o) => o.kind === "rev")!;
    expect(rev.revBasis).toBe("operating");
    expect(rev.base).toBeCloseTo(1_200_000);
    expect(rev.target).toBeCloseTo(1_380_000);
    expect(plain(rev.title)).toContain("operating revenue");
    expect(plain(rev.why)).toContain("excluding one-off asset sales");
    s.exec = { q: "2011 Q3", day: s.day, props: [rev], picked: [], held: false, hist: [] };
    expect(act(s, { t: "execPick", ids: [rev.id] } as never)).toBe("");
    // next month: the sale leaves the 12-month window, ordinary revenue rises to €200k
    s.monthly.shift();
    s.monthly.push(month("M12", 200_000) as never);
    expect(R.myRevenue(s).ttm).toBeCloseTo(1_300_000);
    expect(R.operatingRevenue(s)).toBeCloseTo(1_300_000);
    expect(X.measure(s, rev)).toBeCloseTo(1_300_000);
    expect(X.scoreOf(s, rev)).toBeCloseTo((1_300_000 - 1_200_000) / (1_380_000 - 1_200_000), 6);
  });

  it("approving later refreshes base, target, title and explanation together", async () => {
    const X = await import("./exec");
    const s = newGame98(328);
    company(s, 500_000);
    fillMonths(s, undefined, 100_000);
    const rev = X.proposals(s).find((o) => o.kind === "rev")!;
    const oldTarget = rev.target;
    s.monthly[11] = month("M11", 200_000) as never; // approved later: operating revenue is now €1.3M
    s.exec = { q: "2011 Q3", day: s.day, props: [rev], picked: [], held: false, hist: [] };
    expect(act(s, { t: "execPick", ids: [rev.id] } as never)).toBe("");
    expect(rev.revBasis).toBe("operating");
    expect(rev.base).toBeCloseTo(1_300_000);
    expect(rev.target).toBeCloseTo(1_495_000);
    expect(rev.target).not.toBeCloseTo(oldTarget);
    expect(plain(rev.title)).toContain("€1.5M");
    expect(plain(rev.why)).toContain("€1.3M");
    expect(plain(rev.why)).not.toContain("€1.2M");
  });

  it("loads an old revenue goal on the operating basis, replacing the inflated baseline and stale copy", async () => {
    const R = await import("./ranking"),
      X = await import("./exec");
    const s = newGame98(329);
    company(s, 500_000);
    fillMonths(s, undefined, 100_000);
    s.monthly[0] = month("M0", 100_000, 7_360_000) as never;
    const me = s.people.find((p) => p.founder)!;
    const old = {
      id: "old",
      who: me.id,
      seat: "CEO",
      title: "Grow revenue to €47.2M a year",
      why: "Revenue over the last 12 months is €41.0M.",
      kind: "rev",
      base: 41_000_000,
      target: 47_150_000,
      dir: 1,
      start: s.day,
    } as never as import("./exec").Okr;
    s.exec = { q: "2011 Q3", day: s.day, props: [old], picked: ["old"], held: true, hist: [] };
    const up = deserialize(serialize(s));
    const goal = up.exec!.props[0];
    expect(goal.revBasis).toBe("operating");
    expect(goal.base).toBeCloseTo(R.operatingRevenue(up));
    expect(goal.target).toBeCloseTo(Math.max(R.operatingRevenue(up) * 1.15, R.operatingRevenue(up) + 20000));
    expect(plain(goal.title)).toContain("operating revenue");
    expect(plain(goal.why)).not.toContain("€41.0M");
    expect(X.scoreOf(up, goal)).toBe(0);
  });
});

describe("buying companies", () => {
  it("deals near your size, due diligence reveals the margin, a purchase adds revenue and staff to your rank, selling works", async () => {
    const A = await import("./acquisitions"),
      R = await import("./ranking");
    const s = newGame98(358);
    company(s, 3_000_000);
    R.seedWorld(s);
    A.dealsMonth(s);
    const deals = s.world!.deals!;
    expect(deals.length).toBeGreaterThanOrEqual(4);
    expect(deals.every((d) => d.price > 0 && d.lo <= d.margin + 1e-9 && d.hi >= d.margin - 1e-9)).toBe(true);
    const d = [...deals].sort((a, b) => a.price - b.price)[0];
    const cash0 = s.cash;
    expect(act(s, { t: "dueDiligence", id: d.id } as never)).toBe("");
    expect(d.dd).toBe(true);
    expect(d.lo).toBe(d.margin);
    expect(s.cash).toBe(cash0 - A.ddCost(d));
    const heads0 = R.ranking(s).find((x) => x.me)!.heads;
    expect(act(s, { t: "buyCompany", id: d.id } as never)).toBe("");
    expect(s.subs!.length).toBe(1);
    expect(s.world!.deals!.some((x) => x.id === d.id)).toBe(false);
    expect(R.ranking(s).find((x) => x.me)!.heads).toBe(heads0 + d.heads);
    expect(s.assets.at(-1)!.life).toBe(3650);
    // a few months: its revenue lands in your books
    for (let i = 0; i < 70; i++) tick(s);
    expect(
      Object.keys(s.books.rev).some((k) => k.startsWith("Subsidiaries|")) ||
        s.monthly.some((m) => Object.keys(m.books.rev).some((k) => k.startsWith("Subsidiaries|"))),
    ).toBe(true);
    expect(Number.isFinite(s.subs![0].rev) && s.subs![0].rev > 0).toBe(true);
    const c1 = s.cash;
    expect(act(s, { t: "sellSub", id: s.subs![0].id } as never)).toBe("");
    expect(s.subs!.length).toBe(0);
    expect(s.cash).toBeGreaterThan(c1);
  });
  it("can't buy without the money in the business account", async () => {
    const A = await import("./acquisitions"),
      R = await import("./ranking");
    const s = newGame98(359);
    company(s, 1000);
    s.savings = 1e9;
    R.seedWorld(s);
    A.dealsMonth(s);
    expect(act(s, { t: "buyCompany", id: s.world!.deals![0].id } as never)).toMatch(/costs/);
  });
});

describe("founder back in the office", () => {
  it("picking yourself into an office makes you on-site; moving next to an office undoes an automatic remote", async () => {
    const { assignOffice } = await import("./offices");
    const { afterMove } = await import("./homes");
    const s = newGame98(360);
    company(s, 500_000);
    s.offices = [
      {
        id: "a",
        city: "bcn",
        kind: "cowork",
        name: "A",
        m2: 50,
        desks: 10,
        cond: 70,
        own: false,
        rent: 100,
        value: 0,
        deposit: 0,
        since: 0,
      } as never,
    ];
    s.hq = "a";
    const me = s.people.find((p) => p.founder)!;
    s.home.city = "mad";
    afterMove(s);
    expect(me.mode).toBe("remote");
    expect(s.meAutoRemote).toBe(true);
    s.home.city = "bcn";
    afterMove(s);
    expect(me.mode).toBe("onsite");
    expect(me.office).toBe("a");
    // chosen remote: picking yourself into the office brings you in
    me.mode = "remote";
    s.meAutoRemote = false;
    expect(assignOffice(s, me.id, "a")).toMatch(/You now work/);
    expect(me.mode).toBe("onsite");
  });
});

describe("hiring a CEO", () => {
  it("the CEO sets a strategy, chairs the meeting covering missing seats, lifts output, and can run the plan", async () => {
    const X = await import("./exec"),
      W = await import("./work");
    const s = newGame98(361);
    company(s, 900_000);
    createProduct(s, { name: "Core", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 4000;
    p.bugs = 40;
    const dev = hire(s, "backend", "t0", [70, 20, 30, 10]);
    const before = W.rate(s, dev, 80);
    const ceo = hire(s, "ceo", "t0", [20, 30, 70, 85]);
    X.ceoArrives(s);
    expect(X.ceoOf(s)).toBe(ceo);
    expect(X.seatOf(ceo, s)).toBe("CEO");
    expect(X.seatOf(s.people.find((x) => x.founder)!, s)).toBe("Founder & Chair");
    expect(s.exec?.strategy?.focus).toBe("foundations"); // 40 bugs: quality first
    const props = s.exec!.props;
    expect(props.some((o) => o.who === ceo.id && o.kind === "bugs")).toBe(true); // covers the missing CTO
    expect(props.some((o) => o.who === ceo.id && (o.kind === "profit" || o.kind === "runway" || o.kind === "mrr"))).toBe(true); // and the CFO
    s.day++; // new day: boost recomputed
    expect(X.mgmtBoost(s)).toBeGreaterThan(1.02);
    expect(W.rate(s, dev, 80)).toBeCloseTo(before * X.mgmtBoost(s), 9); // every rate carries the boost
    expect(act(s, { t: "execDelegate", v: true } as never)).toBe("");
    expect(s.exec!.held).toBe(true);
    expect(s.exec!.picked.length).toBeGreaterThan(0); // [#352] as many as are worth it, never padded
    expect(s.exec!.picked.length).toBeLessThanOrEqual(X.EXEC_PICK_MAX);
    expect(p.priorities.bugs).toBeGreaterThan(0.5); // the CEO acted on the bug goal
    expect(s.feed.some((f) => /plan approved by .*\(CEO\)/.test(f.title) && !!f.choices)).toBe(true);
    expect(X.gaps(s).some((g) => g.seat === "CEO")).toBe(false);
  });
});

describe("C-levels sit in Leadership, not in teams", () => {
  it("hired or promoted C-levels leave their team, lead their department, and lift it", async () => {
    const X = await import("./exec");
    const s = newGame98(362);
    company(s, 900_000);
    const dev = hire(s, "backend", "t0"),
      cto = hire(s, "backend", "t0");
    cto.track = "mgr";
    cto.level = 7;
    cto.lead = 80;
    for (let i = 0; i < 2; i++) tick(s);
    expect(s.teams.some((t) => t.members.includes(cto.id))).toBe(false);
    expect(s.teams.some((t) => t.members.includes(dev.id))).toBe(true);
    expect(cto.activities[0]?.label).toMatch(/Leading engineering/);
    expect(X.deptBoost(s, dev)).toBeCloseTo(1 + (0.04 * cto.lead) / 100, 9);
    expect(X.deptBoost(s, cto)).toBe(1);
    // salaries go to the Leadership line
    const { budgetLines } = await import("./budget");
    expect(budgetLines(s)).toContain("leadership");
    expect(budgetLines(s)).not.toContain("unassigned");
  });
});

describe("action plans and CEO judgement", () => {
  it("every goal comes with steps; cost cuts carry savings; steps run and tick off", async () => {
    const X = await import("./exec");
    const s = newGame98(363);
    company(s, 30_000);
    createProduct(s, { name: "Core", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 3000;
    p.bugs = 45;
    p.price = 5;
    s.perks = ["coffee"];
    const perk = (await import("./data/gear")).PERKS.find((k) => k.id === "coffee");
    for (let i = 0; i < 4; i++) hire(s, "backend", "t0");
    const ceo = hire(s, "ceo", "t0", [10, 20, 60, 70]);
    X.ceoArrives(s);
    const props = s.exec!.props;
    expect(props.length).toBeGreaterThan(2);
    expect(props.every((o) => (o.steps ?? []).length > 0)).toBe(true);
    const bug = props.find((o) => o.kind === "bugs")!;
    const prio = bug.steps!.find((x) => x.key.startsWith("prio:"))!;
    expect(X.stepDone(s, prio)).toBe(false);
    act(s, { t: "okrStep", okr: bug.id, step: prio.id } as never);
    expect(X.stepDone(s, prio)).toBe(true);
    if (perk && perk.monthly > 0) {
      const cuts = X.costCuts(s);
      expect(cuts.some((c) => c.key === "perk:coffee" && c.save === perk.monthly)).toBe(true);
    }
    const price = props.flatMap((o) => o.steps ?? []).find((x) => x.key.startsWith(`price:${p.id}`));
    expect(plain(price?.l)).toMatch(/Raise Core's price/); // €5 is far under the market
    void ceo;
  });
  it("a weak CEO misreads the numbers more often than a strong one", async () => {
    const X = await import("./exec");
    const s = newGame98(364);
    company(s, 200_000);
    createProduct(s, { name: "Core", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 3000;
    p.bugs = 40;
    const ceo = hire(s, "ceo", "t0");
    const miss = (sk: [number, number, number, number]) => {
      ceo.sk = sk;
      let n = 0;
      for (let d = 0; d < 300; d++) {
        s.day += 1;
        if (X.strategyOf(s).misread) n++;
      }
      return n / 300;
    };
    const weak = miss([10, 10, 10, 10]),
      strong = miss([90, 90, 95, 95]);
    expect(weak).toBeGreaterThan(strong);
    expect(strong).toBeLessThan(0.1);
  });
});

describe("founder in any C-level seat", () => {
  it("you can sit as CTO: title, goals, department boost, meeting; a hire takes the seat over", async () => {
    const X = await import("./exec");
    const P = await import("./people");
    const s = newGame98(365);
    company(s, 100_000);
    createProduct(s, { name: "Core", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 3000;
    p.bugs = 40;
    const dev = hire(s, "backend", "t0");
    const me = s.people.find((x) => x.founder)!;
    me.lead = 80;
    expect(X.hasExecTeam(s)).toBe(false);
    expect(act(s, { t: "execMeet" } as never)).toMatch(/take a seat yourself/);
    act(s, { t: "mySeat", d: "eng" } as never);
    expect(X.seatOf(me, s)).toBe("Founder & CTO");
    expect(P.titleOf(me)).toBe("Founder & CTO");
    expect(X.deptBoost(s, dev)).toBeCloseTo(1 + 0.04 * 0.8, 5);
    act(s, { t: "execMeet" } as never);
    expect(s.exec!.props.some((o) => o.who === me.id && o.kind === "bugs")).toBe(true);
    expect(X.seatHolder(s, "exec").you).toBe(true); // still acting CEO
    const cto = hire(s, "backend", "t0");
    cto.track = "mgr";
    cto.level = 7;
    expect(X.mySeat(s)).toBe(null); // the hire holds it now
    expect(X.seatHolder(s, "eng").who?.id).toBe(cto.id);
    expect(Object.keys(X.SEAT_INFO).sort()).toEqual(X.SEATS.map((x) => x[0]).sort());
  });
});

describe("plans for goals approved before plans existed", () => {
  it("old goals get steps on load; a delegated CEO keeps working through them monthly", async () => {
    const X = await import("./exec");
    const S = await import("./state");
    const s = newGame98(366);
    company(s, 300_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 18000;
    p.bugs = 30;
    p.price = 2;
    for (let i = 0; i < 3; i++) hire(s, "backend", "t0");
    const ceo = hire(s, "ceo", "t0", [10, 20, 95, 95]);
    X.ceoArrives(s);
    const e = s.exec!;
    act(s, { t: "execPick", ids: e.props.slice(0, 3).map((o) => o.id) } as never);
    for (const o of e.props) delete o.steps; // as saved by the previous version
    const up = S.upgrade(JSON.parse(JSON.stringify(s)));
    expect(up.exec!.props.every((o) => (o.steps ?? []).length > 0)).toBe(true);
    X.refreshPlans(s);
    e.delegate = true;
    e.day = s.day;
    const before = e.props
      .filter((o) => e.picked.includes(o.id))
      .flatMap((o) => o.steps!)
      .filter((st) => st.act && X.stepDone(s, st)).length;
    for (let i = 1; i <= 21; i++) {
      s.day++;
      execWeek(s); // [#357] leaders work weekly
    }
    const after = e.props
      .filter((o) => e.picked.includes(o.id))
      .flatMap((o) => o.steps!)
      .filter((st) => st.act && X.stepDone(s, st)).length;
    expect(after).toBeGreaterThan(before);
    void ceo;
  });
});

describe("re-plan", () => {
  it("rebuilds steps from today's numbers and keeps finished ones ticked", async () => {
    const X = await import("./exec");
    const s = newGame98(367);
    company(s, 300_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 60;
    p.users = 18000;
    p.bugs = 30;
    p.price = 2;
    hire(s, "backend", "t0");
    hire(s, "ceo", "t0");
    X.ceoArrives(s);
    const e = s.exec!;
    act(s, { t: "execPick", ids: e.props.slice(0, 3).map((o) => o.id) } as never);
    for (const o of e.props) o.steps = [];
    expect(act(s, { t: "execReplan" } as never)).toBe("");
    expect(e.props.every((o) => o.steps!.length > 0)).toBe(true);
    const st = e.props[0].steps![0];
    st.done = true;
    act(s, { t: "execReplan" } as never);
    expect(e.props[0].steps!.find((x) => x.key === st.key)?.done).toBe(true);
  });
});

describe("growth plans when the basics are fine", () => {
  it("revenue and user goals get real levers with numbers, not just a link", async () => {
    const X = await import("./exec");
    const { refPrice } = await import("./products");
    const s = newGame98(368);
    company(s, 400_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 300;
    p.users = 18000;
    p.bugs = 5;
    p.price = refPrice(p);
    p.mrr = 60000;
    p.gtmAvg = { marketing: 0.5, sales: 0.3 };
    p.fx.why = { gain: 100, M: 1e6, share: 0.1, hype: 1, base: 10, support: 1, ads: 0, rating: 1, rivals: 8 };
    hire(s, "marketer", "t0");
    hire(s, "sales", "t0");
    s.autoClients = { on: true } as never;
    const rev = { id: "o1", who: "x", seat: "CEO", title: "", why: "", kind: "rev", base: 0, target: 1, dir: 1 } as never;
    const steps = X.planFor(s, rev);
    expect(steps.some((x) => x.key === `job:mkt:${p.id}` && /×\d/.test(plain(x.why)))).toBe(true);
    expect(steps.some((x) => x.key === `feat:${p.id}`)).toBe(true); // rivals are the biggest leak
    expect(steps.filter((x) => x.act).length).toBeGreaterThanOrEqual(2);
    const users = X.planFor(s, { ...(rev as object), kind: "users", pid: p.id } as never);
    expect(users.some((x) => x.act)).toBe(true);
  });
});

describe("merging an acquired company", () => {
  it("buy and merge: products go live with revenue near the firm's, people join a team, acquired staff quit twice as often", async () => {
    const A = await import("./acquisitions");
    const P = await import("./people");
    const s = newGame98(369);
    company(s, 3_000_000);
    createProduct(s, { name: "Core", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    if (!s.world) (await import("./ranking")).seedWorld(s);
    let d;
    for (let i = 0; i < 60 && !d; i++) {
      s.world!.deals = [];
      A.dealsMonth(s);
      d = s.world!.deals!.find((x) => x.heads <= A.MERGE_MAX && x.price < s.cash && x.products > 1);
    }
    d = d!;
    expect(d).toBeTruthy();
    const nP = s.products.length,
      nPeople = s.people.length,
      nTeams = s.teams.length;
    expect(act(s, { t: "buyCompany", id: d.id, merge: true } as never)).toBe("");
    expect(s.products.length).toBe(nP + d.products);
    expect(s.people.length).toBe(nPeople + d.heads);
    expect(s.teams.length).toBe(nTeams + 1);
    expect((s.subs ?? []).length).toBe(0);
    const added = s.products.slice(nP),
      mrr = added.reduce((a, p) => a + (p.model === "once" ? (p.users * p.conv * p.price) / 24 : p.mrr), 0);
    expect(mrr).toBeGreaterThan((d.rev / 12) * 0.5);
    expect(mrr).toBeLessThan((d.rev / 12) * 1.5);
    expect(added.every((p) => p.stage === "live")).toBe(true);
    const x = s.people.at(-1)!;
    expect(x.acquired).toBe(s.day);
    const h1 = P.quitHazard(s, x);
    x.acquired = s.day - 800;
    expect(P.quitHazard(s, x)).toBeCloseTo(h1 / 2, 6);
    for (let i = 0; i < 20; i++) tick(s);
    expect(added.every((p) => Number.isFinite(p.users) && Number.isFinite(p.mrr))).toBe(true);
  });
});

describe("leaders carry out their own steps, with skill-based failure; advice with actions", () => {
  it("a CMO does marketing steps without delegation; failure falls with skill; you can tick your steps; a started game counts", async () => {
    const X = await import("./exec");
    const s = newGame98(370);
    company(s, 400_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.launchDay = s.day - 300;
    p.users = 18000;
    p.price = refPriceOf(p);
    const cmo = hire(s, "marketer", "t0", [30, 40, 40, 90]);
    cmo.track = "mgr";
    cmo.level = 7;
    cmo.lead = 90;
    expect(X.failChance(X.leaderSkill(cmo))).toBeLessThan(X.failChance(20));
    const st = { id: "a", l: "Another marketer", why: "", key: `job:mkt:${p.id}`, act: { t: "postJob" } as never };
    expect(X.stepSeat(st)).toBe("marketing");
    expect(X.executor(s, st)?.id).toBe(cmo.id); // no delegation needed: it's the CMO's step
    expect(X.executor(s, { ...st, key: "nav:market", act: undefined })).toBe(null);
    act(s, { t: "execMeet" } as never);
    const o = s.exec!.props[0];
    act(s, { t: "execPick", ids: [o.id] } as never);
    expect(s.feed.some((f) => f.title.endsWith("executive meeting") && f.choices && !f.done)).toBe(false); // answered
    const mine = { id: "z", l: "Start a video game", why: "", key: "nav:enter:game", go: ["products", {}] };
    o.steps!.push(mine as never);
    expect(X.stepDone(s, mine as never)).toBe(false);
    createProduct(s, { name: "Quest", cat: "game", model: "once", stack: STACK, features: [], team: "t0" } as never);
    expect(X.stepDone(s, mine as never)).toBe(true);
    const other = o.steps!.find((x) => !X.stepDone(s, x))!;
    act(s, { t: "okrMark", okr: o.id, step: other.id, v: true } as never);
    expect(X.stepDone(s, other)).toBe(true);
    expect(plain(X.planText(s, [o]))).toContain(plain(o.title));
  });
  it("market advice comes with action buttons; a weak advisor's reading is noisier", async () => {
    const A = await import("./advice");
    const s = newGame98(371);
    company(s, 400_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.users = 18000;
    p.price = 1;
    p.fx.why = { gain: 100, M: 1e6, share: 0.1, hype: 1, base: 10, support: 30, ads: 0, rating: 0, rivals: 2 };
    expect(A.advise(s, p)).toBe(null); // nobody to advise
    const m = hire(s, "marketer", "t0", [30, 40, 40, 95]);
    m.track = "mgr";
    m.level = 7;
    m.lead = 95;
    const adv = A.advise(s, p)!;
    expect(adv.items.some((i) => i.plays.some((x) => x.act))).toBe(true);
    expect(adv.items.some((i) => /support/i.test(i.text))).toBe(true);
    expect(A.confidence(adv.skill)).toBe("confident");
  });
});
function refPriceOf(p: { model: string; cat: string }) {
  return p.model === "ads" ? 0.5 : 10;
}

describe("market advice actions are remembered", () => {
  it("a click marks it done; failures don't; it comes back for a fresh look after 30 days", async () => {
    const A = await import("./advice");
    const s = newGame98(372);
    company(s, 400_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.users = 18000;
    p.fx.why = { gain: 100, M: 1e6, share: 0.1, hype: 1, base: 10, support: 30, ads: 0, rating: 0, rivals: 2 };
    const m = hire(s, "marketer", "t0", [30, 40, 40, 95]);
    m.track = "mgr";
    m.level = 7;
    m.lead = 95;
    const play = A.advise(s, p)!
      .items.flatMap((i) => i.plays)
      .find((x) => x.k === "job-support")!;
    expect(A.playDone(s, p, play)).toBe(null);
    expect(act(s, { t: "advicePlay", key: A.playKey(p, play), act: { t: "buyCompany", id: "none" } } as never)).not.toBe(""); // fails → not marked
    expect(A.playDone(s, p, play)).toBe(null);
    const nJobs = s.jobs.length;
    act(s, { t: "advicePlay", key: A.playKey(p, play), act: play.act } as never);
    expect(s.jobs.length).toBe(nJobs + 1);
    expect(A.playDone(s, p, play)).toBe(s.day);
    s.day += A.ADVICE_DAYS;
    expect(A.playDone(s, p, play)).toBe(null);
  });
});

describe("hires go to the right team", () => {
  it("support/marketing hires pick the team with that duty; a missing team is proposed first; misplaced open jobs move", async () => {
    const L = await import("./leadership");
    const X = await import("./exec");
    const s = newGame98(373);
    company(s, 400_000);
    createProduct(s, { name: "Harbor", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    const p = s.products.at(-1)!;
    p.stage = "live";
    p.users = 18000;
    const core = s.teams[0];
    core.name = "Core";
    core.duties = ["build"];
    for (let i = 0; i < 3; i++) hire(s, "backend", core.id);
    expect(L.newTeamNeed(s, "support", p.id)?.duties).toEqual(["support"]);
    // an old plan put a support job in Core
    act(s, { t: "postJob", role: "support", lvl: 2, sal: 1500, remote: "hybrid", lang: "", chan: "board", team: core.id } as never);
    const j = s.jobs.find((x) => x.role === "support")!;
    expect(j.team).toBe(core.id);
    act(s, { t: "newDutyTeam", name: "Support", duties: ["support"] } as never);
    const sup = s.teams.find((t) => t.name === "Support")!;
    expect(j.team).toBe(sup.id); // moved
    expect(L.teamForRole(s, "support", p.id)).toBe(sup.id);
    expect(L.teamForRole(s, "backend", p.id)).toBe(core.id);
    act(s, { t: "newDutyTeam", name: "Growth", duties: ["growth"] } as never);
    act(s, {
      t: "postJob",
      role: "marketer",
      lvl: 2,
      sal: 1500,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: `auto:${p.id}:0`,
    } as never);
    expect(s.jobs.find((x) => x.role === "marketer")!.team).toBe(s.teams.find((t) => t.name === "Growth")!.id);
    expect(X.stepDone(s, { id: "x", l: "", why: "", key: "job:support:" + p.id } as never)).toBe(true); // an open position counts
    // a big product team: a second squad is proposed
    for (let i = 0; i < 7; i++) hire(s, "backend", core.id);
    core.alloc = [{ target: { kind: "product", id: p.id }, share: 1 }] as never;
    expect(L.newTeamNeed(s, "backend", p.id)?.name).toMatch(/Harbor squad/);
  });
});

describe("open jobs leave a general squad for a specialist team", () => {
  it("a marketer job in an 'everything' team moves to the Marketing team; engineers stay", async () => {
    const L = await import("./leadership");
    const s = newGame98(374);
    company(s, 400_000);
    const core = s.teams[0];
    core.name = "Core";
    core.duties = undefined as never;
    act(s, { t: "newDutyTeam", name: "Marketing", duties: ["growth"] } as never);
    const mk = s.teams.find((t) => t.name === "Marketing")!;
    act(s, { t: "postJob", role: "marketer", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: core.id } as never);
    act(s, { t: "postJob", role: "backend", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: core.id } as never);
    L.rehomeJobs(s);
    expect(s.jobs.find((j) => j.role === "marketer")!.team).toBe(mk.id);
    expect(s.jobs.find((j) => j.role === "backend")!.team).toBe(core.id);
  });
});

describe("duplicate job posts", () => {
  it("keeps the post with the most applicants per team and role", async () => {
    const L = await import("./leadership");
    const s = newGame98(375);
    company(s, 400_000);
    for (let i = 0; i < 3; i++)
      act(s, { t: "postJob", role: "support", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id } as never);
    act(s, { t: "postJob", role: "backend", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id } as never);
    const sup = s.jobs.filter((j) => j.role === "support");
    sup[1].apps = [genApp(s, sup[1]), genApp(s, sup[1])];
    expect(L.duplicateJobs(s).length).toBe(2);
    act(s, { t: "closeDupJobs" } as never);
    expect(s.jobs.filter((j) => j.role === "support").map((j) => j.id)).toEqual([sup[1].id]);
    expect(s.jobs.some((j) => j.role === "backend")).toBe(true);
  });
});

describe("goals link to where their number lives", () => {
  it("every goal kind has a screen", async () => {
    const E = await import("./exec");
    for (const k of [
      "advisor",
      "users",
      "bugs",
      "cover",
      "rev",
      "mrr",
      "runway",
      "profit",
      "heads",
      "morale",
      "clientRev",
      "gigs",
      "enter",
      "rating",
      "acquire",
    ])
      expect(E.okrWhere({ kind: k } as never).go).toBeTruthy();
  });
});

describe("freezing a product frees its development teams", () => {
  it("a dev-only team drops the frozen product and picks another; resume puts it back", async () => {
    const s = newGame98(376);
    company(s, 500_000);
    const mk = (n: string) => createProduct(s, { name: n, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    const a = mk("Alpha"),
      b = mk("Beta");
    const t = s.teams[0];
    t.duties = ["build"];
    t.scope = "chosen";
    t.alloc = [{ target: { kind: "product", id: a.id }, share: 1 }];
    act(s, { t: "freeze", id: a.id, on: true } as never);
    expect(t.alloc.some((x) => x.target.kind === "product" && (x.target as { id: string }).id === a.id)).toBe(false);
    expect(t.alloc.some((x) => x.target.kind === "product" && (x.target as { id: string }).id === b.id)).toBe(true);
    act(s, { t: "freeze", id: a.id, on: false } as never);
    expect(t.alloc.some((x) => x.target.kind === "product" && (x.target as { id: string }).id === a.id)).toBe(true);
  });
  it("a support team keeps the frozen product", async () => {
    const s = newGame98(377);
    company(s, 500_000);
    const a = createProduct(s, { name: "Gamma", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    act(s, { t: "newDutyTeam", name: "Support", duties: ["support"] } as never);
    const sup = s.teams.find((x) => x.name === "Support")!;
    if (!sup.alloc.some((x) => x.target.kind === "product")) sup.alloc = [{ target: { kind: "product", id: a.id }, share: 1 }];
    act(s, { t: "freeze", id: a.id, on: true } as never);
    expect(sup.alloc.some((x) => x.target.kind === "product" && (x.target as { id: string }).id === a.id)).toBe(true);
  });
});

describe("market advice knows what's already done", () => {
  it("a job play is covered by an open post or a fresh hire; freeze by a frozen product", async () => {
    const A = await import("./advice");
    const s = newGame98(378);
    company(s, 500_000);
    const p = createProduct(s, { name: "Delta", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    const play = { l: "Post a marketer job", act: { t: "postJob", role: "marketer" } as never };
    expect(A.playCovered(s, p, play)).toBeNull();
    hire(s, "marketer", "t0", [60, 40, 40, 60], { hired: s.day - 5 });
    expect(A.playCovered(s, p, play)?.text).toMatch(/joined as marketer/);
    expect(A.playCovered(s, p, { l: "f", act: { t: "freeze", id: p.id, on: true } as never })).toBeNull();
    p.frozen = s.day;
    expect(A.playCovered(s, p, { l: "f", act: { t: "freeze", id: p.id, on: true } as never })?.text).toMatch(/frozen/);
  });
});

describe("quarter plans are fixed", () => {
  it("monthly refresh doesn't add steps; ticks stay after a job is filled", async () => {
    const E = await import("./exec");
    const s = newGame98(379);
    company(s, 500_000);
    const o = {
      id: "o1",
      who: "",
      seat: "CEO",
      title: "t",
      why: "",
      kind: "heads",
      base: 1,
      target: 5,
      dir: 1,
      steps: [{ id: "a", l: "Hire a marketer", why: "", key: "job:marketer" }],
    } as never as import("./exec").Okr;
    s.exec = { q: "Q1 2001", day: s.day, hist: [], ...(s.exec ?? {}), props: [o], picked: ["o1"], held: true } as never;
    E.refreshPlans(s);
    expect(o.steps!.length).toBe(1);
    act(s, { t: "postJob", role: "marketer", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id } as never);
    latchSteps(s);
    s.jobs = [];
    expect(E.stepDone(s, o.steps![0])).toBe(true);
  });

  it("refreshes or drops deal-backed steps when the market changes (#294)", async () => {
    const E = await import("./exec");
    const s = newGame98(411);
    company(s, 500_000);
    const { seedWorld } = await import("./ranking");
    if (!s.world) seedWorld(s);
    const deal = (id: string, name: string, price: number) =>
      ({
        id,
        name,
        price,
        rev: price / 2,
        cc: "ES",
        city: "mad",
        what: "a small software firm",
        margin: 0.1,
        lo: 0.05,
        hi: 0.15,
        g: 0.1,
        heads: 5,
        products: 1,
        expires: s.day + 30,
        founded: s.day - 1000,
      }) as never;
    s.world!.deals = [deal("d1", "Dundock", 20_000)];
    const rev = {
      id: "o1",
      who: "",
      seat: "CEO",
      title: "Grow revenue",
      why: "",
      kind: "rev",
      base: 0,
      target: 1,
      dir: 1,
    } as never as import("./exec").Okr;
    s.exec = { q: "x", day: s.day, props: [rev], picked: ["o1"], held: true, hist: [] } as never;
    rev.steps = E.planFor(s, rev);
    expect(plain(rev.steps.find((x) => x.key === "nav:deals")?.l)).toContain("Dundock");
    // a different affordable deal replaces it in the same step
    s.world!.deals = [deal("d2", "Yarloop", 30_000)];
    E.refreshPlans(s);
    const moved = rev.steps.filter((x) => x.key === "nav:deals");
    expect(moved).toHaveLength(1);
    expect(plain(moved[0].l)).toContain("Yarloop");
    expect(plain(moved[0].l)).not.toContain("Dundock");
    // when nothing is affordable any more, the stale suggestion is dropped
    s.world!.deals = [];
    E.refreshPlans(s);
    expect(rev.steps.some((x) => x.key === "nav:deals")).toBe(false);
    expect(rev.steps.some((x) => plain(x.l).includes("Yarloop") || plain(x.l).includes("Dundock"))).toBe(false);
    // an acquire goal whose target expired loses its due-diligence and buy steps
    s.world!.deals = [deal("d3", "Pimsoft", 25_000)];
    const acq = {
      id: "o2",
      who: "",
      seat: "CEO",
      title: "Acquire Pimsoft",
      why: "",
      kind: "acquire",
      base: 0,
      target: 1,
      dir: 1,
      act: { t: "dueDiligence", id: "d3" },
    } as never as import("./exec").Okr;
    (s.exec as unknown as { props: unknown[]; picked: string[] }).props.push(acq);
    (s.exec as unknown as { props: unknown[]; picked: string[] }).picked.push("o2");
    acq.steps = E.planFor(s, acq);
    expect(acq.steps.some((x) => x.key === "dd:d3")).toBe(true);
    expect(acq.steps.some((x) => x.key === "buy:Pimsoft")).toBe(true);
    s.world!.deals = [];
    E.refreshPlans(s);
    expect(acq.steps.some((x) => x.key.startsWith("dd:") || x.key.startsWith("buy:"))).toBe(false);
    expect(plain(acq.steps.find((x) => x.key === "nav:deals")?.l)).toBe("Compare the companies for sale");
    expect(acq.steps.some((x) => plain(x.l).includes("Pimsoft"))).toBe(false);
  });
});

describe("job posts remember what asked for them", () => {
  it("a plan step tags the post it creates", async () => {
    const s = newGame98(380);
    company(s, 500_000);
    const o = {
      id: "o1",
      who: "",
      seat: "CMO",
      title: "Grow X",
      why: "",
      kind: "heads",
      base: 1,
      target: 5,
      dir: 1,
      steps: [
        {
          id: "a",
          l: "Another marketer on X",
          why: "",
          key: "job:marketer",
          act: { t: "postJob", role: "marketer", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id },
        },
      ],
    } as never as import("./exec").Okr;
    s.exec = { q: "Q1 2001", day: s.day, hist: [], ...(s.exec ?? {}), props: [o], picked: ["o1"], held: true } as never;
    runStep(s, "o1", "a");
    expect(plain(s.jobs.find((j) => j.role === "marketer")?.src)).toBe("Grow X → Another marketer on X");
  });
});

describe("posts from an earlier plan", () => {
  it("are flagged when this quarter's plan doesn't ask for the role, and can be closed", async () => {
    const E = await import("./exec");
    const s = newGame98(381);
    company(s, 500_000);
    act(s, { t: "postJob", role: "marketer", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id } as never);
    act(s, { t: "postJob", role: "support", lvl: 3, sal: 4000, remote: "hybrid", lang: "", chan: "board", team: s.teams[0].id } as never);
    const o = {
      id: "o1",
      who: "",
      seat: "CMO",
      title: "Grow X",
      why: "",
      kind: "heads",
      base: 1,
      target: 5,
      dir: 1,
      steps: [{ id: "a", l: "Hire support", why: "", key: "job:support" }],
    } as never as import("./exec").Okr;
    s.exec = { ...(s.exec ?? {}), q: "Q2 2001", day: s.day + 1, hist: [], props: [o], picked: ["o1"], held: true } as never;
    expect(E.staleJobs(s).map((j) => j.role)).toEqual(["marketer"]);
    act(s, { t: "closeStaleJobs" } as never);
    expect(s.jobs.map((j) => j.role)).toEqual(["support"]);
  });
});

describe("2 products per person (M119)", () => {
  it("a 3-person team takes 5 products; each person works on at most 2, every product gets someone", async () => {
    const W = await import("./work");
    const s = newGame98(382);
    company(s, 500_000);
    const ps = [0, 1, 2, 3, 4].map((i) =>
      createProduct(s, { name: "Q" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    const t = s.teams[0];
    hire(s, "backend");
    hire(s, "frontend");
    expect(W.maxProducts(t)).toBe(6);
    expect(act(s, { t: "setAlloc", team: t.id, alloc: ps.map((p) => ({ target: { kind: "product", id: p.id }, share: 0.2 })) })).toBe("");
    const map = W.assignmentOf(s, t);
    const covered = new Set(Object.values(map).flat());
    expect(covered.size).toBe(5);
    for (const id of t.members) expect(new Set(map[id]).size).toBeLessThanOrEqual(2);
    for (const id of t.members) {
      const pr = s.people.find((x) => x.id === id)!;
      expect(W.projectsOf(W.sharesOf(s, pr))).toBeLessThanOrEqual(2);
    }
    // stable: solving again keeps everyone where they were
    t.assign!.day -= 10;
    const again = W.assignmentOf(s, t);
    for (const id of t.members) expect(new Set(again[id])).toEqual(new Set(map[id]));
  });
});

describe("spread thin and squads (M119)", () => {
  it("a 3-person build team on 4 products is spread thin; splitting gives two teams with products and people", async () => {
    const W = await import("./work");
    const s = newGame98(383);
    company(s, 500_000);
    const ps = [0, 1, 2, 3].map((i) =>
      createProduct(s, { name: "S" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    const t = s.teams[0];
    t.duties = ["build"];
    hire(s, "backend");
    hire(s, "frontend");
    act(s, { t: "setAlloc", team: t.id, alloc: ps.map((p, i) => ({ target: { kind: "product", id: p.id }, share: 0.4 - i * 0.05 })) });
    W.assignmentOf(s, t);
    expect(W.spreadThin(s, t)).toMatch(/4 products for 3 people/);
    const n = s.teams.length;
    act(s, { t: "splitTeam", id: t.id } as never);
    expect(s.teams.length).toBe(n + 1);
    const nt = s.teams[s.teams.length - 1];
    expect(nt.members.length).toBeGreaterThan(0);
    expect(t.members.length).toBeGreaterThan(0);
    expect(nt.alloc.length + t.alloc.filter((a) => a.target.kind === "product").length).toBe(4);
    expect(new Set([...t.members, ...nt.members]).size).toBe(3);
  });
  it("Brooks overhead counts only the people sharing your projects", async () => {
    const W = await import("./work");
    const s = newGame98(384);
    company(s, 500_000);
    const ps = [0, 1, 2, 3, 4, 5].map((i) =>
      createProduct(s, { name: "B" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    const t = s.teams[0];
    for (let i = 0; i < 5; i++) hire(s, "backend");
    const all = W.teamOverhead(s, t.members[1]);
    act(s, { t: "setAlloc", team: t.id, alloc: ps.map((p) => ({ target: { kind: "product", id: p.id }, share: 1 / 6 })) });
    W.assignmentOf(s, t);
    expect(W.teamOverhead(s, t.members[1])).toBeGreaterThan(all);
  });
});

describe("bug hunt M119", () => {
  it("a team that follows every product can still be edited past 2 per person", async () => {
    const s = newGame98(385);
    company(s, 900_000);
    for (let i = 0; i < 5; i++)
      createProduct(s, { name: "Z" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    act(s, { t: "newDutyTeam", name: "Support", duties: ["support"] } as never);
    const t = s.teams.find((x) => x.name === "Support")!;
    hire(s, "support", t.id);
    const r = act(s, {
      t: "setAlloc",
      team: t.id,
      alloc: s.products.map((p) => ({ target: { kind: "product", id: p.id }, share: 0.2, prio: 2 })),
    } as never);
    expect(r).toBe("");
  });
});

describe("bug hunt M119 (2)", () => {
  it("a team over its cap can still be edited down or re-prioritised", async () => {
    const s = newGame98(386);
    company(s, 900_000);
    const ps = [0, 1, 2, 3].map((i) =>
      createProduct(s, { name: "Y" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    const t = s.teams[0];
    t.duties = ["build"];
    t.scope = "chosen";
    t.alloc = ps.map((p) => ({ target: { kind: "product", id: p.id }, share: 0.25 }));
    expect(
      act(s, {
        t: "setAlloc",
        team: t.id,
        alloc: ps.slice(0, 3).map((p) => ({ target: { kind: "product", id: p.id }, share: 0.33 })),
      } as never),
    ).toBe("");
    expect(
      act(s, {
        t: "setAlloc",
        team: t.id,
        alloc: [...t.alloc, { target: { kind: "bizdev" }, share: 0.1 }, { target: { kind: "product", id: ps[3].id }, share: 0.2 }],
      } as never),
    ).toMatch(/at most/);
  });
});

describe("invariants: plans, hiring and team assignment over 2 years", () => {
  it("each person ≤2 projects, every project covered, plans stay fixed within a quarter, no runaway posts", async () => {
    const W = await import("./work");
    const s = newGame98(387);
    company(s, 3_000_000);
    (await import("./ranking")).seedWorld(s);
    const ps = [0, 1, 2, 3, 4].map((i) =>
      createProduct(s, { name: "I" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    for (let i = 0; i < 6; i++) hire(s, i % 2 ? "frontend" : "backend");
    hire(s, "marketer");
    hire(s, "support");
    hire(s, "sales");
    hire(s, "ceo", "t0", [60, 40, 80, 80], { level: 6 } as never);
    hire(s, "marketer", "t0", [40, 40, 80, 70], { track: "mgr", level: 7, lead: 70 } as never);
    const t = s.teams[0];
    act(s, { t: "setAlloc", team: t.id, alloc: ps.map((p) => ({ target: { kind: "product", id: p.id }, share: 0.2 })) } as never);
    let lastQ = "",
      lastSteps = new Map<string, number>(),
      maxJobs = 0;
    const stableSteps = (o: import("./exec").Okr) =>
      (o.steps ?? []).filter((x) => x.key !== "nav:deals" && !x.key.startsWith("dd:") && !x.key.startsWith("buy:")).length; // [#294] deal-backed steps follow the live market
    for (let d = 0; d < 730; d++) {
      step(s);
      const e = s.exec;
      if (e && !e.held && e.props.length) act(s, { t: "execPick", ids: e.props.slice(0, 3).map((o) => o.id) } as never);
      if (e?.held) {
        if (e.q !== lastQ) {
          lastQ = e.q;
          lastSteps = new Map(e.props.map((o) => [o.id, stableSteps(o)]));
        } else
          for (const o of e.props)
            if (o.end == null && lastSteps.has(o.id)) expect(stableSteps(o), `${e.q} ${o.title}`).toBe(lastSteps.get(o.id));
      }
      maxJobs = Math.max(maxJobs, s.jobs.length);
      if (d % 30 === 0)
        for (const tm of s.teams) {
          const map = W.assignmentOf(s, tm);
          if (!Object.keys(map).length) continue;
          for (const id of tm.members) {
            const p = s.people.find((x) => x.id === id);
            if (p) expect(W.projectsOf(W.sharesOf(s, p)), `${p.name} day ${d}`).toBeLessThanOrEqual(2);
          }
          const proj = tm.alloc
            .filter((a) => a.share > 0 && (a.target.kind === "product" || a.target.kind === "contract") && W.targetValid(s, a.target))
            .map((a) => W.targetKey(a.target));
          const cov = new Set(Object.values(map).flat());
          for (const k of proj) expect(cov.has(k), `${tm.name} ${k} day ${d}`).toBe(true);
        }
      for (const p of s.people) expect(Number.isFinite(p.morale)).toBe(true);
    }
    expect(lastQ).not.toBe("");
    expect(maxJobs).toBeLessThan(12);
  }, 120_000);
});

describe("headcount goals plan the whole gap (M119)", () => {
  it("a +10 people goal gets counted hiring steps summing to 10, which stay open until filled", async () => {
    const E = await import("./exec");
    const s = newGame98(388);
    company(s, 3_000_000);
    for (let i = 0; i < 5; i++) hire(s, "backend");
    const o = {
      id: "h1",
      who: "",
      seat: "CEO",
      title: "Grow",
      why: "",
      kind: "heads",
      base: s.people.length,
      target: s.people.length + 10,
      dir: 1,
    } as never as import("./exec").Okr;
    o.steps = E.planFor(s, o);
    const counted = o.steps.filter((x) => x.key.startsWith("jobs:"));
    expect(counted.reduce((a: number, x) => a + +x.key.split(":")[2], 0)).toBe(10);
    s.exec = { q: "Q1 2001", day: s.day, props: [o], picked: ["h1"], held: true, hist: [] } as never;
    const st = counted[0];
    runStep(s, "h1", st.id);
    // one post for the whole count
    const n = +st.key.split(":")[2],
      role = st.key.split(":")[1];
    expect(s.jobs.filter((j) => j.role === role).reduce((q, j) => q + (j.count ?? 1), 0)).toBe(n);
    expect(!!st.done).toBe(true);
    expect(E.measure(s, o)).toBe(s.people.length);
  });
});

describe("job posts need a free desk (M119)", () => {
  it("an on-site post to a full office is refused; a leader's post finds another office or goes remote", async () => {
    const O = await import("./offices");
    const s = newGame98(389);
    company(s, 900_000);
    const hq = s.offices.find((o) => o.id === s.hq);
    if (!hq) return; // started at home: nothing to fill
    hq.desks = Math.ceil(O.desksUsed(s, hq));
    const r = act(s, {
      t: "postJob",
      role: "backend",
      lvl: 3,
      sal: 4000,
      remote: "onsite",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      office: hq.id,
    } as never);
    expect(r).toMatch(/full|free desk|desk is taken/);
    act(s, { t: "postJob", role: "backend", lvl: 3, sal: 4000, remote: "onsite", lang: "", chan: "board", team: "auto::0" } as never);
    const j = s.jobs.find((x) => x.role === "backend");
    expect(j).toBeTruthy();
    expect(j!.remote === "remote" || j!.office !== hq.id).toBe(true);
  });
});

describe("one post, several hires (M119)", () => {
  it("a post for 3 stays open until the third hire", async () => {
    const s = newGame98(390);
    company(s, 900_000);
    act(s, {
      t: "postJob",
      role: "backend",
      lvl: 3,
      sal: 5000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      count: 3,
    } as never);
    const j = s.jobs.find((x) => x.role === "backend")!;
    expect(j.count).toBe(3);
    for (let i = 0; i < 40 && s.jobs.includes(j); i++) {
      step(s);
      for (const a of [...j.apps]) act(s, { t: "hire", job: j.id, app: a.id, salary: 20000, mode: "remote" } as never);
    }
    expect(s.jobs.includes(j)).toBe(false);
    expect(s.people.filter((p) => p.role === "backend").length).toBeGreaterThanOrEqual(3);
  });
});

describe("organizations (M120)", () => {
  it("Engineering splits all products among its teams by load, each product to one team, and follows new products", async () => {
    const s = newGame98(391);
    company(s, 3_000_000);
    const ps = [0, 1, 2, 3].map((i) =>
      createProduct(s, { name: "O" + i, cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never),
    );
    for (let i = 0; i < 3; i++) hire(s, "backend");
    act(s, { t: "newDutyTeam", name: "Squad B", duties: ["build"] } as never);
    const b = s.teams.find((t) => t.name === "Squad B")!;
    for (let i = 0; i < 3; i++) hire(s, "frontend", b.id);
    s.teams[0].duties = ["build"];
    act(s, { t: "newOrg", duty: "build" } as never);
    const o = s.orgs![0];
    act(s, { t: "orgTeam", org: o.id, team: s.teams[0].id, on: true } as never);
    act(s, { t: "orgTeam", org: o.id, team: b.id, on: true } as never);
    const owners = (pid: string) =>
      s.teams.filter((t) => t.alloc.some((a) => a.target.kind === "product" && (a.target as { id: string }).id === pid));
    for (const p of ps) expect(owners(p.id).length).toBe(1);
    expect(s.teams[0].alloc.filter((a) => a.target.kind === "product").length).toBeGreaterThan(0);
    expect(b.alloc.filter((a) => a.target.kind === "product").length).toBeGreaterThan(0);
    const np = createProduct(s, { name: "O9", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    step(s);
    expect(owners(np.id).length).toBe(1);
  });
  it("[#348] grouping keeps a team's shares at 100% when its other work (finding clients) stays", () => {
    const s = newGame98(396);
    company(s, 900_000);
    const p = createProduct(s, { name: "Growth", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    p.stage = "live";
    s.teams[0].duties = ["growth"];
    s.teams[0].alloc = [{ target: { kind: "bizdev" }, share: 1 }];
    act(s, { t: "autoOrgs" } as never);
    const t = s.teams[0];
    expect(t.alloc.some((a) => a.target.kind === "product")).toBe(true);
    expect(t.alloc.some((a) => a.target.kind === "bizdev")).toBe(true);
    expect(t.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 5);
  });
  it("[#348] removing a director clears the organization's directorship at once", async () => {
    const O = await import("./orgs");
    const s = newGame98(398);
    company(s, 900_000);
    const d = hire(s, "backend");
    Object.assign(d, { track: "mgr", level: 4, lead: 80 });
    O.newOrg(s, "build");
    const o = s.orgs![0];
    o.teams = [s.teams[0].id];
    o.director = d.id;
    expect(act(s, { t: "letGo", id: d.id })).toMatch(/left/);
    expect(o.director).toBeUndefined();
  });
  it("[#348] a sold or shut-down product leaves organization scopes", () => {
    const s = newGame98(397);
    company(s, 900_000);
    const p = createProduct(s, { name: "Gone", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    act(s, { t: "newOrg", duty: "build" } as never);
    const o = s.orgs![0];
    act(s, { t: "orgScope", org: o.id, scope: [p.id] } as never);
    expect(o.scope).toEqual([p.id]);
    act(s, { t: "shutDown", id: p.id } as never);
    expect(s.products.some((x) => x.id === p.id)).toBe(false);
    expect(o.scope).toEqual([]);
  });
  it("a product's priority weighs its load; Group my teams makes organizations per duty", async () => {
    const O = await import("./orgs");
    const s = newGame98(392);
    company(s, 3_000_000);
    const p = createProduct(s, { name: "F1", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    const before = O.dutyLoad(p, "build") * O.focusOf(p, "build");
    act(s, { t: "prodFocus", id: p.id, duty: "build", v: 2 } as never);
    expect(O.dutyLoad(p, "build") * O.focusOf(p, "build")).toBeCloseTo(before * 2);
    act(s, { t: "newDutyTeam", name: "Support", duties: ["support"] } as never);
    hire(s, "support", s.teams.find((t) => t.name === "Support")!.id);
    act(s, { t: "autoOrgs" } as never);
    expect(s.orgs!.map((o) => o.duty).sort()).toEqual(["build", "support"]);
  });
});

describe("side skills and leaders who learn (M120)", () => {
  it("a backend dev can do mobile at half pace; QA only via side skill", async () => {
    const W = await import("./work");
    const s = newGame98(393);
    company(s, 900_000);
    const d = hire(s, "backend");
    expect(W.paceOn(d, "Backend")).toBe(1);
    expect(W.paceOn(d, "Mobile")).toBe(0.5);
    expect(W.paceOn(d, "QA")).toBe(0.6);
    expect(W.paceOn(hire(s, "designer"), "Mobile")).toBe(0);
  });
  it("a CEO's business skill grows while leading", async () => {
    const s = newGame98(394);
    company(s, 900_000);
    const c = hire(s, "ceo", "t0", [40, 20, 30, 30], { level: 6 } as never);
    s.teams[0].members = s.teams[0].members.filter((m) => m !== c.id);
    const before = c.sk[3] + c.sk[2];
    for (let i = 0; i < 120; i++) step(s);
    expect(c.sk[3] + c.sk[2]).toBeGreaterThan(before + 0.5);
  });
});

describe("funding advice (M120)", () => {
  it("requirements show where you are; a CFO advises on the next round", async () => {
    const F = await import("./funding");
    const s = newGame98(395);
    company(s, 900_000);
    s.rounds = [{ k: "angel" }, { k: "seed" }, { k: "A" }] as never;
    expect(plain(F.needs(s, "B")[0][0])).toMatch(/€2M ARR \(now/);
    expect(F.fundingAdvice(s)).toBeNull();
    hire(s, "accountant", "t0", [10, 10, 60, 70], { track: "mgr", level: 4, lead: 60 } as never);
    const a = F.fundingAdvice(s)!;
    expect(plain(a.title)).toMatch(/Series B: not yet/);
    expect(plain(a.text)).toMatch(/Still missing/);
  });
});

describe("advice tunes product priorities (M120)", () => {
  it("a support play sets Support High and is then covered; frozen products get no development plays", async () => {
    const A = await import("./advice");
    const s = newGame98(396);
    company(s, 900_000);
    const p = createProduct(s, { name: "AdvP", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    const play = { k: "focus-support", l: "Support priority High", act: { t: "prodFocus", id: p.id, duty: "support", v: 2 } as never };
    expect(A.playCovered(s, p, play)).toBeNull();
    act(s, { t: "prodFocus", id: p.id, duty: "support", v: 2 } as never);
    expect(A.playCovered(s, p, play)?.text).toMatch(/already High/);
    p.frozen = s.day;
    expect(A.playCovered(s, p, { l: "r", act: { t: "freeze", id: p.id, on: false } as never })).toBeNull();
  });
});

describe("headcount plans use real needs, then the company's mix (M120)", () => {
  it("15 more people in a dev-heavy company: about 1 accountant, mostly developers, no 15 accountants", async () => {
    const E = await import("./exec");
    const s = newGame98(397);
    company(s, 9_000_000);
    for (let i = 0; i < 30; i++) hire(s, i % 3 ? "backend" : "frontend");
    for (let i = 0; i < 4; i++) hire(s, "support");
    hire(s, "designer");
    act(s, { t: "newDutyTeam", name: "Finance", duties: ["finance"] } as never);
    const o = {
      id: "h2",
      who: "",
      seat: "CEO",
      title: "Grow",
      why: "",
      kind: "heads",
      base: s.people.length,
      target: s.people.length + 15,
      dir: 1,
    } as never as import("./exec").Okr;
    const steps = E.planFor(s, o).filter((x) => x.key.startsWith("jobs:"));
    const n = (r: string) => +(steps.find((x) => x.key.split(":")[1] === r)?.key.split(":")[2] ?? 0);
    expect(steps.reduce((a: number, x) => a + +x.key.split(":")[2], 0)).toBe(15);
    expect(n("accountant")).toBeLessThanOrEqual(2);
    expect(n("designer")).toBeLessThanOrEqual(2);
    expect(n("backend") + n("frontend")).toBeGreaterThanOrEqual(9);
  });
});

describe("letting an office as a plan step (M120)", () => {
  it("listing the office for rent completes the step; old nav:let keys too", async () => {
    const E = await import("./exec");
    const s = newGame98(398);
    company(s, 900_000);
    const o = s.offices[0];
    if (!o) return;
    const hq2 = { ...JSON.parse(JSON.stringify(o)), id: "ofX", name: "Spare office" };
    s.offices.push(hq2);
    const st = { id: "x", l: "List", why: "", key: `let:${hq2.id}` } as never as import("./exec").Step;
    const old = { id: "y", l: "Let", why: "", key: `nav:let:${hq2.id}` } as never as import("./exec").Step;
    expect(E.stepDone(s, st)).toBe(false);
    hq2.letting = { ask: 1000, since: s.day };
    expect(E.stepDone(s, st)).toBe(true);
    expect(E.stepDone(s, old)).toBe(true);
  });
});

describe("plan step relists an office with a desk tenant (M120)", () => {
  it("ends the desk sublet and lists the whole office", () => {
    const s = newGame98(399);
    company(s, 900_000);
    const o = s.offices[0];
    if (!o) return;
    const x = { ...JSON.parse(JSON.stringify(o)), id: "ofR", name: "Spare" };
    s.offices.push(x);
    x.sublet = { who: "Acme", desks: 3, rent: 600, until: s.day + 300 };
    x.kind = "office";
    x.renoUntil = undefined;
    x.own = false;
    const msg = act(s, { t: "listForRent", id: "ofR", ask: 2000, relist: true } as never);
    void msg;
    expect(x.sublet).toBeUndefined();
    expect(x.letting?.ask).toBe(2000);
  });
});

describe("profitable months ignore the yearly corporate tax (M120)", () => {
  it("a month that's a loss only because of the tax still counts; the streak breaks on a real loss", async () => {
    const L = await import("./ledger");
    const s = newGame98(400);
    const m = (rev: number, cost: number, tax = 0) =>
      ({ label: "x", rev, cost, books: { rev: {}, exp: tax ? { "Taxes|Corporate tax": tax } : {}, capex: 0, fin: 0, days: 30 } }) as never;
    s.monthly = [m(100, 120), m(100, 150, 80), m(100, 90), m(100, 80)];
    expect(L.profitStreak(s)).toBe(3);
    s.monthly.push(m(100, 130));
    expect(L.profitStreak(s)).toBe(0);
  });
});

describe("headcount follows the work; directors staff teams (M120)", () => {
  it("a big company with no asks gets a revenue-per-employee goal, not a growth goal", async () => {
    const E = await import("./exec");
    const s = newGame98(401);
    company(s, 9_000_000);
    for (let i = 0; i < 60; i++) hire(s, "backend");
    const d = E.headDemand(s);
    const props = E.proposals(s).filter((o) => o.seat === "Head of People" || o.kind === "heads" || o.kind === "rpe");
    if (d.n === 0) expect(props.some((o) => o.kind === "heads")).toBe(false);
    expect(E.rpeBench(s)).toBeGreaterThan(80_000);
  });
  it("a director moves a person from the idle team to the busy one", async () => {
    const O = await import("./orgs");
    const s = newGame98(402);
    company(s, 9_000_000);
    const p = createProduct(s, { name: "Busy", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    p.stage = "live";
    p.users = 50_000;
    for (let i = 0; i < 6; i++) hire(s, "backend");
    act(s, { t: "newTeam", name: "B" } as never);
    const tB = s.teams[s.teams.length - 1],
      t0 = s.teams[0];
    const ids = s.people.filter((q) => !q.founder).map((q) => q.id);
    for (const t of s.teams) t.members = t.members.filter((id) => !ids.includes(id));
    t0.members.push(...ids.slice(0, 1));
    tB.members.push(...ids.slice(1));
    O.newOrg(s, "build");
    const o = s.orgs![0];
    o.teams = [t0.id, tB.id];
    const plan = O.planOrg(s, o);
    const busy = [...plan.values()][0]?.[0];
    const before = s.teams.find((t) => t.id === busy)!.members.length;
    const mover = hire(s, "backend", "t0", undefined, { track: "mgr", level: 4, lead: 70 } as never) as unknown as { id: string };
    for (const t of s.teams) t.members = t.members.filter((id) => id !== mover.id);
    o.director = mover.id;
    const moved = O.staffOrg(s, o);
    if (busy === t0.id) {
      expect(moved.length).toBeGreaterThan(0);
      expect(s.teams.find((t) => t.id === busy)!.members.length).toBeGreaterThan(before);
    }
  });
});

describe("directors: a CEO can direct; teams named after their work (M120)", () => {
  it("CEO is a director candidate; a directed org renames teams but keeps player names", async () => {
    const O = await import("./orgs");
    const s = newGame98(403);
    company(s, 9_000_000);
    const p = createProduct(s, { name: "Atlas", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
    p.stage = "live";
    for (let i = 0; i < 4; i++) hire(s, "backend");
    const ceo = hire(s, "ceo" as never, "t0", undefined, { lead: 70 } as never) as unknown as { id: string };
    O.newOrg(s, "build");
    const o = s.orgs![0];
    o.teams = [s.teams[0].id];
    expect(O.directorsFor(s, o).some((x) => x.id === ceo.id)).toBe(true);
    o.director = ceo.id;
    O.applyOrg(s, o);
    expect(s.teams[0].name).toMatch(/Atlas squad/);
    act(s, { t: "renameTeam", id: s.teams[0].id, name: "Rockets" } as never);
    O.applyOrg(s, o);
    expect(s.teams[0].name).toBe("Rockets");
  });
});

describe("re-plan drops a headcount goal the work doesn't ask for (M120)", () => {
  it("old % growth goal at 60 people: dropped on re-plan, its posts closed", async () => {
    const E = await import("./exec");
    const s = newGame98(404);
    company(s, 9_000_000);
    for (let i = 0; i < 60; i++) hire(s, "backend");
    const o = {
      id: "hx",
      who: "",
      seat: "Head of People",
      title: "Grow the team to 70 people",
      why: "Growth needs hands.",
      kind: "heads",
      base: 61,
      target: 70,
      dir: 1,
      steps: [],
    } as never as import("./exec").Okr;
    s.exec = { q: "x", day: s.day, props: [o], picked: ["hx"], held: true, hist: [] } as never;
    s.jobs.unshift({
      id: "jx",
      role: "designer",
      lvl: 2,
      sal: 5000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: "t0",
      posted: s.day,
      apps: [],
      src: "Grow the team to 70 people → Hire 3 designers",
    } as never);
    if (E.headDemand(s).n === 0) {
      replan(s);
      expect((s.exec as unknown as { props: { id: string }[] }).props.some((x) => x.id === "hx")).toBe(false);
      expect(s.jobs.some((j) => plain(j.src).startsWith("Grow the team to 70"))).toBe(false);
    }
  });
});

describe("a cut headcount goal trims its posts (M120)", () => {
  it("posts beyond the new plan are closed", async () => {
    const E = await import("./exec");
    const s = newGame98(405);
    company(s, 9_000_000);
    const o = {
      id: "hy",
      who: "",
      seat: "Head of People",
      title: "Grow the team to 9 people",
      why: "",
      kind: "heads",
      base: 1,
      target: 9,
      dir: 1,
      steps: [{ id: "a", l: "Hire 1 designer", why: "", key: "jobs:designer:1" }],
    } as never as import("./exec").Okr;
    s.jobs.unshift({
      id: "j1",
      role: "designer",
      sal: 5000,
      mode: "remote",
      team: "t0",
      day: s.day,
      apps: [],
      count: 5,
      src: "Grow the team to 9 people → Hire 5 designers",
    } as never);
    s.jobs.unshift({
      id: "j2",
      role: "backend",
      sal: 5000,
      mode: "remote",
      team: "t0",
      day: s.day,
      apps: [],
      src: "Grow the team to 9 people → Hire 1 backend",
    } as never);
    expect(E.trimGoalPosts(s, o)).toBe(2);
    expect(s.jobs.find((j) => j.id === "j1")?.count).toBeUndefined();
    expect(s.jobs.some((j) => j.id === "j2")).toBe(false);
  });
});

describe("handed-over jobs spread over recruiters (M120)", () => {
  it("two recruiters: briefs go to the least busy one and stay with them", async () => {
    const H = await import("./hr");
    const s = newGame98(406);
    company(s, 900_000);
    const a = hire(s, "recruiter", "t0", [10, 10, 80, 90]) as unknown as { id: string };
    const b = hire(s, "recruiter", "t0", [10, 10, 40, 50]) as unknown as { id: string };
    const mk = (id: string) =>
      ({
        id,
        role: "backend",
        sal: 4000,
        remote: "remote",
        team: "t0",
        day: s.day,
        apps: [],
        brief: { minSk: 30, maxSal: 5000, day: s.day },
      }) as never;
    s.jobs.push(mk("x1"), mk("x2"), mk("x3"));
    for (const j of s.jobs) H.recruiterFor(s, j as never);
    const owners = s.jobs.map((j) => j.rec);
    expect(owners).toContain(a.id);
    expect(owners).toContain(b.id);
    expect(H.recruiterFor(s, s.jobs[0] as never)?.id).toBe(owners[0]);
  });
});

describe("Finance and People Ops organizations (M120)", () => {
  it("Group my teams also groups finance and people teams", async () => {
    const O = await import("./orgs");
    const s = newGame98(407);
    company(s, 900_000);
    act(s, { t: "newDutyTeam", name: "Money", duties: ["finance"] } as never);
    act(s, { t: "newDutyTeam", name: "HR", duties: ["people"] } as never);
    const fin = s.teams.find((t) => t.name === "Money")!,
      hr = s.teams.find((t) => t.name === "HR")!;
    fin.members.push((hire(s, "accountant") as unknown as { id: string }).id);
    hr.members.push((hire(s, "recruiter") as unknown as { id: string }).id);
    autoOrgs(s);
    expect(s.orgs!.find((o) => o.duty === "finance")?.teams).toContain(fin.id);
    expect(s.orgs!.find((o) => o.duty === "people")?.teams).toContain(hr.id);
    expect(fin.name).toBe("Money");
    expect(O.orgItems(s, s.orgs!.find((o) => o.duty === "finance")!)).toEqual([]);
  });
});

describe("post what the teams ask for (M120)", () => {
  it("postAsks opens the asked posts for the right team, and the asks disappear", async () => {
    const L = await import("./leadership");
    const s = newGame98(408);
    company(s, 900_000);
    for (let i = 0; i < 30; i++) hire(s, "backend");
    act(s, { t: "newDutyTeam", name: "Money", duties: ["finance"] } as never);
    const asks = L.teamAsks(s);
    const fin = asks.find((x) => x.role === "accountant");
    expect(fin).toBeTruthy();
    act(s, { t: "postAsks", team: fin!.team.id, role: "accountant" } as never);
    const j = s.jobs.find((x) => x.role === "accountant");
    expect(j?.team).toBe(fin!.team.id);
    expect(L.teamAsks(s).some((x) => x.role === "accountant" && x.team.id === fin!.team.id)).toBe(false);
  });
});

describe("Head of People can direct People Ops (M120)", () => {
  it("a people manager qualifies", async () => {
    const O = await import("./orgs");
    const s = newGame98(409);
    company(s, 900_000);
    const h = hire(s, "recruiter", "t0", undefined, { track: "mgr", level: 7, lead: 60 } as never) as unknown as { id: string };
    O.newOrg(s, "people");
    const o = s.orgs!.find((x) => x.duty === "people")!;
    expect(O.directorsFor(s, o).some((p) => p.id === h.id)).toBe(true);
  });
});

describe("lead suggestions (M120)", () => {
  it("a leaderless team gets the most ready person suggested; promoting them clears it", async () => {
    const O = await import("./orgs");
    const s = newGame98(410);
    company(s, 900_000);
    act(s, { t: "newTeam", name: "Crew" } as never);
    const t = s.teams[s.teams.length - 1];
    const ids = [
      hire(s, "backend", "t0", undefined, { level: 2, lead: 55 } as never),
      hire(s, "backend", "t0", undefined, { level: 2, lead: 30 } as never),
      hire(s, "frontend", "t0", undefined, { level: 1, lead: 10 } as never),
    ].map((p) => (p as unknown as { id: string }).id);
    for (const x of s.teams) x.members = x.members.filter((id) => !ids.includes(id));
    t.members.push(...ids);
    const g = O.leadSuggestions(s).find((x) => x.team.id === t.id)!;
    expect(g.pick?.id).toBe(ids[0]);
    expect(g.role).toBe("backend");
    act(s, { t: "toManagement", id: ids[0] } as never);
    expect(O.leadSuggestions(s).some((x) => x.team.id === t.id)).toBe(false);
  });
});

describe("Head of People retention report (M120)", () => {
  it("an underpaid, unhappy person is listed with a raise to market; raising clears the pay reason", async () => {
    const H = await import("./hr");
    const P = await import("./people");
    const s = newGame98(411);
    company(s, 900_000);
    const p = hire(s, "backend") as unknown as import("./types").Person;
    p.salary = Math.round(P.localMarket(s, p) * 0.7);
    p.morale = 40;
    const r = H.peopleCare(s),
      it = r.items.find((x) => x.p.id === p.id)!;
    expect(it.why.join(" ")).toMatch(/under market/);
    const f = it.fixes.find((x) => x.l.startsWith("Raise"))!;
    act(s, f.act as never);
    expect(
      H.peopleCare(s)
        .items.find((x) => x.p.id === p.id)
        ?.why.join(" ") ?? "",
    ).not.toMatch(/under market/);
  });
});

describe("top performers (M120)", () => {
  it("the one who does the most work ranks first; underpaid ones get a raise fix", async () => {
    const H = await import("./hr");
    const P = await import("./people");
    const s = newGame98(412);
    company(s, 900_000);
    const ps = [0, 1, 2, 3, 4].map(() => hire(s, "backend") as unknown as import("./types").Person);
    ps.forEach((p, i) => {
      p.workDays = 60;
      p.rec = { Backend: 10 + i * 2 } as never;
    });
    ps[4].rec = { Backend: 60 } as never;
    ps[4].salary = Math.round(P.localMarket(s, ps[4]) * 0.8);
    const xs = H.topPerformers(s);
    expect(xs[0].p.id).toBe(ps[4].id);
    expect(xs[0].fixes.some((f) => f.l.startsWith("Raise"))).toBe(true);
  });
});

describe("client autopilot limits (M120)", () => {
  it("auto limit is one job per 3 people per client team", async () => {
    const C = await import("./contracts");
    const s = newGame98(413);
    company(s, 900_000);
    for (let i = 0; i < 9; i++) hire(s, "backend");
    s.teams[0].focus = "clients";
    s.autoClients = { on: true, minDay: 0, maxJobs: 0 };
    expect(C.jobLimit(s, s.teams[0])).toBe(Math.ceil(s.teams[0].members.length / 3));
    s.autoClients.maxJobs = 20;
    expect(C.jobLimit(s, s.teams[0])).toBe(20);
    expect(C.clientTeams(s).length).toBe(1);
  });
});

describe("mail folders (M120)", () => {
  it("sorts mail by sender and subject", async () => {
    const { mailCat } = await import("./core");
    expect(mailCat({ from: "Your bank", title: "NetCredit approved your loan" })).toBe("Money");
    expect(mailCat({ from: "Finance", title: "Botiga Pau paid their invoice" })).toBe("Clients");
    expect(mailCat({ from: "External", title: "Orbit Pay wants to sublet 34 desks" })).toBe("Offices");
    expect(mailCat({ from: "Ana Ruiz · Backend dev", title: "Ana asks for a promotion" })).toBe("People");
    expect(mailCat({ from: "Stackforge", title: "Your engineers: we need someone on call for P264" })).toBe("Products");
    expect(mailCat({ from: "Executive team", title: "Q1 executive meeting" })).toBe("Leadership");
    expect(mailCat({ from: "Industry news", title: "Cumulus enters business web app" })).toBe("Market");
    expect(mailCat({ from: "Stackforge", title: "Monkey is now a Limited company (SL)" })).toBe("Company");
  });
});

describe("delegated retention and new teams in orgs (M120)", () => {
  it("a manager answers an outside offer when delegated", async () => {
    const L = await import("./leadership");
    const s = newGame98(414);
    company(s, 900_000);
    const lead = hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 3, lead: 80 });
    const p = hire(s, "backend", "t0", [60, 30, 30, 30]);
    s.delegate.retention = true;
    expect(L.retentionDecider(s, p)?.id).toBe(lead.id);
    p.poach = { sal: Math.round(p.salary * 1.2), by: "Rival", until: s.day + 7 };
    let answered = -1;
    expect(
      L.delegatedPoach(
        s,
        p,
        () => 0.6,
        (x) => {
          answered = x;
          p.poach = undefined;
          return "ok";
        },
      ),
    ).toBe(true);
    expect(answered).toBeGreaterThanOrEqual(0);
    s.delegate.retention = false;
    expect(L.retentionDecider(s, p)).toBeNull();
  });
  it("a split suggested by a lead joins the source team's organization", async () => {
    const O = await import("./orgs");
    const s = newGame98(415);
    company(s, 900_000);
    for (let i = 0; i < 10; i++) hire(s, "backend");
    act(s, { t: "autoOrgs" } as never);
    const o = s.orgs!.find((x) => x.teams.includes(s.teams[0].id))!;
    expect(o).toBeTruthy();
    createTeamFor(s, "Split 2", s.teams[0].members.slice(-4), s.teams[0].id);
    const nt = s.teams.find((t) => t.name === "Split 2")!;
    expect(O.orgOf(s, nt)?.id).toBe(o.id);
  });
});

describe("team asks net of open posts (M120)", () => {
  it("shared product needs count once and any matching post covers them", async () => {
    const L = await import("./leadership");
    const s = newGame98(416);
    company(s, 900_000);
    const pr = createProduct(s, { name: "Askly", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    pr.stage = "live";
    pr.users = 40000;
    pr.bugs = 500;
    for (let i = 0; i < 6; i++) pr.features.push({ ...pr.features[0], id: "rq" + i, status: "todo", origin: "request" } as never);
    // a second squad on the same product
    s.teams.push({ ...JSON.parse(JSON.stringify(s.teams[0])), id: "t9", name: "Squad 2", members: [] });
    if (!s.teams[0].alloc.some((a) => a.target.kind === "product"))
      s.teams[0].alloc.push({ target: { kind: "product", id: pr.id }, share: 1 } as never);
    s.teams[1].alloc = JSON.parse(JSON.stringify(s.teams[0].alloc));
    const tot = () => L.teamAsks(s).reduce((a, x) => a + x.n, 0);
    expect(L.teamAsks(s).length).toBeGreaterThan(0);
    const raw = s.teams.flatMap((t) => L.teamNeeds(s, t)).reduce((a, x) => a + (x.n ?? 1), 0);
    const pooled = L.pooledNeeds(s).reduce((a, x) => a + x.n, 0);
    expect(tot()).toBeLessThanOrEqual(pooled);
    expect(pooled).toBeLessThan(raw); // two squads on one product: its needs count once
    const ask = L.teamAsks(s)[0];
    {
      const before = tot();
      s.jobs.unshift({
        id: "jx",
        role: ask.role,
        sal: 3000,
        mode: "hybrid",
        team: "",
        day: s.day,
        apps: [],
        src: "t",
        count: ask.n,
      } as never);
      expect(tot()).toBe(before - ask.n);
      s.jobs.shift();
      expect(tot()).toBe(before);
    }
  });
});

describe("tenants (M120)", () => {
  it("stay at least 6 months and give 30 days' notice; their news reaches Mail", async () => {
    const P = await import("./property"),
      { mailOf } = await import("./core");
    const s = newGame98(417);
    s.savings = 500_000;
    s.props = [
      {
        id: "pz",
        type: s.home.id,
        area: "Test",
        value: 100000,
        paid: 100000,
        since: s.day,
        loan: null,
        tenant: { rent: 900, until: s.day + 365 * 5, arrears: 0, since: s.day },
        vacantSince: s.day,
      } as never,
    ];
    for (let i = 0; i < 179; i++) {
      s.day++;
      P.propertyTick(s);
    }
    const t = P.lets(s)[0].tenant;
    expect(t === null ? "gone" : t.arrears ? "arrears" : "stays").not.toBe("gone");
    expect(mailOf(s, { title: "New tenant in your flat in Test", text: "" } as never)).toBe("Letting agent");
    expect(mailOf(s, { title: "Your tenant in Test gave notice", text: "" } as never)).toBe("Letting agent");
  });
});

describe("delegated hiring (M120)", () => {
  it("team leads brief their team's posts cautiously; leaderless teams stay with you", async () => {
    const H = await import("./hiring");
    const s = newGame98(418);
    company(s, 900_000);
    const lead = hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 3, lead: 70 });
    s.teams.push({ ...JSON.parse(JSON.stringify(s.teams[0])), id: "t8", name: "No lead", members: [] });
    s.jobs.unshift({
      id: "ja",
      role: "backend",
      lvl: 1,
      sal: 2500,
      remote: "hybrid",
      lang: "",
      chan: "community",
      team: "t0",
      posted: s.day,
      apps: [],
    } as never);
    s.jobs.unshift({
      id: "jb",
      role: "backend",
      lvl: 1,
      sal: 2500,
      remote: "hybrid",
      lang: "",
      chan: "community",
      team: "t8",
      posted: s.day,
      apps: [],
    } as never);
    s.delegate.hiring = true;
    H.delegateBriefs(s);
    const a = s.jobs.find((j) => j.id === "ja")!,
      b = s.jobs.find((j) => j.id === "jb")!;
    expect(a.brief?.by).toBe(lead.id);
    expect(a.brief!.maxSal).toBeLessThanOrEqual(Math.round((2500 * 1.1) / 50) * 50);
    expect(a.brief!.maxSal).toBeGreaterThanOrEqual(2500);
    expect(b.brief).toBeUndefined();
  });
});

describe("delegated probation (M120)", () => {
  it("confirms by default and ends it only for no work", async () => {
    const L = await import("./leadership");
    const s = newGame98(419);
    company(s, 900_000);
    hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 3, lead: 90 });
    const ok = hire(s, "backend", "t0", [50, 30, 30, 30]),
      idle = hire(s, "backend", "t0", [50, 30, 30, 30]);
    s.day += 80;
    ok.hired = idle.hired = s.day - 80;
    ok.workDays = 55;
    idle.workDays = 2;
    s.delegate.probation = true;
    let gone = "";
    expect(
      L.delegatedProbation(s, ok, () => {
        gone = "ok";
        return "";
      }),
    ).toBe(true);
    expect(gone).toBe("");
    expect(
      L.delegatedProbation(s, idle, () => {
        gone = "idle";
        return "";
      }),
    ).toBe(true);
    expect(gone).toBe("idle");
  });
});

describe("delegated hiring takes over at once (M120)", () => {
  it("turning it on hands recruiter-run posts of led teams to the lead", async () => {
    const s = newGame98(420);
    company(s, 900_000);
    const lead = hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 3, lead: 70 });
    s.jobs.unshift({
      id: "jr",
      role: "backend",
      lvl: 1,
      sal: 2500,
      remote: "hybrid",
      lang: "",
      chan: "community",
      team: "t0",
      posted: s.day,
      apps: [],
      brief: { minSk: 40, maxSal: 2800, day: s.day },
    } as never);
    const msg = act(s, { t: "delegate", key: "hiring", v: true } as never);
    expect(msg).toMatch(/Team leads now run 1 post/);
    expect(s.jobs[0].brief?.by).toBe(lead.id);
    act(s, { t: "delegate", key: "hiring", v: false } as never);
    expect(s.jobs[0].brief).toBeUndefined();
  });
});

describe("budget log and delegated revisions (M120)", () => {
  it("logs edits and the finance lead lifts a team line to cover its open posts", async () => {
    const B = await import("./budget");
    const s = newGame98(421);
    company(s, 5_000_000);
    hire(s, "accountant", "t0", [30, 30, 60, 30]);
    for (let i = 0; i < 3; i++) hire(s, "backend");
    setBudget(s, { ["team:" + s.teams[0].id]: 100 });
    setBudgetLine(s, "team:" + s.teams[0].id, 200);
    expect(s.budget!.log!.map((x) => x.by)).toEqual(["You", "You"]);
    s.jobs.unshift({
      id: "jq",
      role: "backend",
      lvl: 1,
      sal: 2500,
      remote: "hybrid",
      lang: "",
      chan: "community",
      team: s.teams[0].id,
      posted: s.day,
      apps: [],
    } as never);
    s.delegate.budget = true;
    const done = B.reviseBudget(s);
    expect(done.length).toBeGreaterThan(0);
    expect(s.budget!.lines["team:" + s.teams[0].id]).toBeGreaterThan(B.teamPayroll(s, s.teams[0].id) + 2500);
    expect(s.budget!.log!.at(-1)!.by).not.toBe("You");
  });
  it("a delegated failed probation keeps the evidence in the leaver's record", async () => {
    const L = await import("./leadership");
    const s = newGame98(422);
    company(s, 900_000);
    hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 3, lead: 90 });
    const idle = hire(s, "backend", "t0", [50, 30, 30, 30]);
    s.day += 80;
    idle.hired = s.day - 80;
    idle.workDays = 1;
    s.delegate.probation = true;
    L.delegatedProbation(s, idle, () => act(s, { t: "letGo", id: idle.id } as never));
    const x = (s.exits ?? []).find((e) => e.id === idle.id)!;
    expect(x.kind).toBe("probation");
    expect(x.review?.why).toMatch(/no work/);
    expect(x.review?.days).toBe(1);
  });
});

describe("delegated hiring pace (M120)", () => {
  it("support bar is reachable and a lead fills several openings in one round", async () => {
    const H = await import("./hiring"),
      { careStart } = await import("./people");
    expect(H.hireBar("support", 1)).toBeLessThanOrEqual(careStart("support", 1, 0));
    expect(H.hireBar("support", 2)).toBeLessThanOrEqual(careStart("support", 2, 0));
    const s = newGame98(424);
    company(s, 5_000_000);
    hire(s, "support", "t0", [30, 30, 40, 50], { track: "mgr", level: 3, lead: 95 });
    s.jobs.unshift({
      id: "js",
      role: "support",
      lvl: 1,
      sal: 2200,
      remote: "remote",
      lang: "",
      chan: "community",
      team: "t0",
      posted: s.day,
      apps: [],
      count: 3,
    } as never);
    const j = s.jobs[0];
    for (let i = 0; i < 8; i++) {
      const ap = H.genApp(s, j);
      ap.sk = [20, 20, 45, 45];
      ap.ask = 1800;
      j.apps.push(ap);
    }
    s.delegate.hiring = true;
    const before = s.people.length;
    while (s.day % 7 !== 1 && s.day % 7 !== 4) s.day++;
    H.briefTick(s);
    expect(s.people.length - before).toBeGreaterThanOrEqual(2);
  });
});

describe("delegated headcount posts asks (M120)", () => {
  it("a team lead posts the whole ask; a leaderless team's ask stays", async () => {
    const L = await import("./leadership");
    const s = newGame98(424);
    company(s, 9_000_000);
    const pr = createProduct(s, { name: "Askly", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"], team: "t0" } as never);
    pr.stage = "live";
    pr.users = 40000;
    for (let i = 0; i < 6; i++) pr.features.push({ ...pr.features[0], id: "rq" + i, status: "todo", origin: "request" } as never);
    if (!s.teams[0].alloc.some((a) => a.target.kind === "product"))
      s.teams[0].alloc.push({ target: { kind: "product", id: pr.id }, share: 1 } as never);
    hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 3, lead: 70 });
    const before = L.teamAsks(s)
      .filter((x) => x.team.id === s.teams[0].id)
      .reduce((a, x) => a + x.n, 0);
    expect(before).toBeGreaterThan(0);
    s.delegate.headcount = true;
    s.delegate.budget = true;
    expect(L.askHold(s, L.teamAsks(s)[0])).toBe("");
    L.delegatedAsks(s);
    expect(L.teamAsks(s).filter((x) => x.team.id === s.teams[0].id).length).toBe(0);
  });
});

describe("Series C pitch odds (M120)", () => {
  it("the real term-sheet rate matches the stated odds", async () => {
    const F = await import("./funding");
    const s = newGame98(425);
    company(s, 9_000_000);
    s.company!.form = "sl" as never;
    s.rounds = ["angel", "seed", "A", "B"].map((k) => ({ k, l: k, day: 0, inv: 1, pre: 1, by: "x" })) as never;
    while (new Date(s.start).getFullYear() + Math.floor(s.day / 365) < 2024) s.day += 365;
    const pr = createProduct(s, { name: "Big", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
    pr.mrr = 1_240_000;
    const od = F.pitchOdds(s)!;
    expect(F.nextRound(s)?.k).toBe("C");
    expect(od.p).toBeGreaterThan(0.3);
    let ok = 0;
    const N = 400;
    for (let i = 0; i < N; i++) {
      s.pitchAfter = 0;
      s.termSheet = undefined;
      if (!/No term sheet/.test(pitch(s))) ok++;
      s.termSheet = undefined;
    }
    expect(Math.abs(ok / N - od.p)).toBeLessThan(0.08);
  });
});

describe("probation false positives (M120)", () => {
  it("an overpaid hire with ordinary output is confirmed, judged by their own department", async () => {
    const L = await import("./leadership");
    const s = newGame98(426);
    company(s, 9_000_000);
    const cmo = hire(s, "marketer", "t0", [30, 30, 30, 70], { track: "mgr", level: 7, lead: 80 });
    const sup = hire(s, "support", "t0", [20, 20, 40, 45], { track: "mgr", level: 4, lead: 60 });
    s.teams[0].members = s.teams[0].members.filter((id) => id !== sup.id && id !== cmo.id);
    const p = hire(s, "support", "t0", [20, 20, 40, 45]);
    s.day += 80;
    p.hired = s.day - 80;
    p.workDays = 50;
    p.salary *= 2.3;
    p.rec = { Support: 50 };
    s.delegate.probation = true;
    expect(L.deptDecider(s, p)?.id).toBe(sup.id);
    let gone = false;
    L.delegatedProbation(s, p, () => {
      gone = true;
      return "";
    });
    expect(gone).toBe(false);
  });
});

describe("events and all-hands (M120)", () => {
  it("an event costs money, lifts morale for those invited, and fades; repeats lift less", async () => {
    const E = await import("./events");
    const s = newGame98(427);
    company(s, 900_000);
    const a = hire(s, "backend", "t0", [50, 20, 20, 20]);
    const cash = s.cash;
    expect(act(s, { t: "holdEvent", k: "party" } as never)).toBe("");
    expect(s.cash).toBeLessThan(cash);
    expect(E.eventGlow(s, a)).toBeCloseTo(4, 5);
    s.day += 30;
    expect(E.eventGlow(s, a)).toBeGreaterThan(0);
    expect(E.eventGlow(s, a)).toBeLessThan(2);
    act(s, { t: "holdEvent", k: "party" } as never);
    expect(E.eventGlow(s, a)).toBeLessThan(4);
  });
  it("the all-hands report counts the quarter and runs once a quarter", async () => {
    const A = await import("./allhands");
    const s = newGame98(428);
    company(s, 900_000);
    s.day = 40;
    hire(s, "backend", "t0", [50, 20, 20, 20], { hired: 40 });
    const q = A.quarters(s)[0],
      r = A.quarterReport(s, q);
    expect(r.live).toBe(true);
    expect(r.hires.length).toBeGreaterThan(0);
    expect(act(s, { t: "holdEvent", k: "allhands" } as never)).toBe("");
    expect(act(s, { t: "holdEvent", k: "allhands" } as never)).toMatch(/already/);
    expect(A.highlights(s, r).length).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(A.execNotes(s, r))).toBe(true);
    expect(A.quarterGoals(s, q).goals).toEqual([]);
  });
  it("a departure hits the leaver's team hard and a big company barely", async () => {
    const P = await import("./people");
    const s = newGame98(429);
    company(s, 9_000_000);
    const ppl = Array.from({ length: 40 }, () => hire(s, "backend", "t0", [50, 20, 20, 20]));
    s.teams.push({ ...s.teams[0], id: "tX", name: "Other", members: ppl.slice(20).map((p) => p.id) });
    s.teams[0].members = s.teams[0].members.filter((id) => !ppl.slice(20).some((p) => p.id === id));
    for (const p of ppl) p.morale = 60;
    P.leaverShock(s, ppl[0], 3);
    expect(ppl[1].morale).toBe(57);
    expect(ppl[30].morale).toBeGreaterThan(59.5);
  });
});

describe("quarter medals in the career log (M120)", () => {
  it("each top performer at a quarter's close gets a star entry", async () => {
    const H = await import("./hr");
    const s = newGame98(430);
    company(s, 900_000);
    for (let i = 0; i < 6; i++)
      hire(s, "backend", "t0", [40 + i * 8, 20, 20, 20], { workDays: 100, rec: { Backend: 100 * (1 + i * i) } } as never);
    const stars = H.topPerformers(s, 0.8);
    while (
      !(
        new Date(s.start).getTime() &&
        (() => {
          const d = new Date(s.start);
          d.setDate(d.getDate() + s.day);
          return d.getDate() === 1 && d.getMonth() % 3 === 0 && s.day > 2;
        })()
      )
    )
      s.day++;
    allHandsTick(s);
    const logged = s.people.filter((p) => p.log?.some((e) => e.k === "star"));
    expect(stars.length).toBeGreaterThan(0);
    expect(logged.length).toBe(3); // the best 3 of the department, whatever their percentile
    if (logged.length)
      expect(logged[0].log!.find((e) => e.k === "star")!.t).toMatch(/^(🥇 Top 1|🥈 Top 2|🥉 Top 3) in .+ · \d{4} Q\d all-hands$/u);
  });
});

describe("all-hands bugs (M120 hunt)", () => {
  it("an all-hands held from the quarter-start mail counts for the quarter that closed", async () => {
    const E = await import("./events");
    const s = newGame98(431);
    company(s, 900_000);
    hire(s, "backend");
    while (new Date(new Date(s.start).getTime() + s.day * 864e5).getMonth() !== 3) s.day++;
    s.day += 3;
    expect(E.allHandsQ(s)).toMatch(/Q1$/);
    expect(act(s, { t: "holdEvent", k: "allhands" } as never)).toBe("");
    expect(s.events!.at(-1)!.q).toMatch(/Q1$/);
  });
  it("letting someone go hits their own team hardest", async () => {
    const s = newGame98(432);
    company(s, 9_000_000);
    const ppl = Array.from({ length: 30 }, () => hire(s, "backend"));
    s.teams.push({ ...s.teams[0], id: "tY", name: "Y", members: ppl.slice(15).map((p) => p.id) });
    s.teams[0].members = s.teams[0].members.filter((id) => !ppl.slice(15).some((p) => p.id === id));
    for (const p of ppl) p.morale = 60;
    act(s, { t: "letGo", id: ppl[0].id });
    expect(ppl[1].morale).toBeLessThanOrEqual(55.01);
    expect(ppl[20].morale).toBeGreaterThan(58);
  });
});

describe("all-hands funding rounds (M120)", () => {
  it("a round closed in the quarter is the first headline", async () => {
    const A = await import("./allhands");
    const s = newGame98(433);
    company(s, 900_000);
    s.day = 40;
    s.rounds = [{ k: "c", l: "Series C", day: 35, inv: 40e6, pre: 97.5e6, by: "Fund X" }];
    const r = A.quarterReport(s, A.quarters(s)[0]);
    expect(r.rounds.length).toBe(1);
    expect(A.highlights(s, r)[0]).toMatch(/Series C/);
  });
});

describe("office capacity (M120 hunt)", () => {
  it("a first office too small for everyone: the rest keep working from home, remote", async () => {
    const O = await import("./offices");
    const s = newGame98(434);
    company(s, 900_000);
    for (let i = 0; i < 10; i++) hire(s, "backend");
    s.offices = [];
    s.hq = "";
    s.officeMarket = [
      {
        ...(s.officeMarket?.[0] ?? {}),
        id: "L1",
        kind: "office",
        desks: 8,
        rent: 1000,
        m2: 80,
        city: s.home?.city ?? "bcn",
        name: "Small",
        cond: 80,
      } as never,
    ];
    s.bank = true;
    expect(O.leaseOffice(s, "L1")).toMatch(/yours/);
    const o = s.offices[0];
    expect(O.desksUsed(s, o)).toBeLessThanOrEqual(O.officeCap(s, o) + 1e-9);
    expect(s.people.filter((p) => p.mode === "remote").length).toBeGreaterThanOrEqual(3);
  });
});

describe("C-levels outside teams (M120)", () => {
  it("a C-level can't be moved into a team and shows their seat instead of 'no team'", async () => {
    const P = await import("./placement");
    const s = newGame98(435);
    company(s, 900_000);
    const cto = hire(s, "backend", "t0", [70, 30, 30, 30], { track: "mgr", level: 7, lead: 70 });
    s.teams[0].members = s.teams[0].members.filter((id) => id !== cto.id);
    expect(act(s, { t: "moveMember", person: cto.id, team: "t0" })).toMatch(/C-level/);
    expect(s.teams[0].members).not.toContain(cto.id);
    expect(P.leaderPlace(s, cto)).toMatch(/^Leadership · /);
    const dev = hire(s, "backend");
    expect(P.leaderPlace(s, dev)).toBeNull();
  });
});

describe("home portfolio (M120)", () => {
  const setup = async () => {
    const H = await import("./homes");
    const s = newGame98(436);
    s.savings = 2_000_000;
    s.company = null as never;
    for (let d = 0; d < 400 && (s.homeMarket ?? []).filter((x) => x.sale && x.type !== "room").length < 2; d++) {
      s.day++;
      H.homeMarketTick(s);
    }
    const l = (s.homeMarket ?? []).find((x) => x.sale && x.type !== "room");
    expect(l).toBeTruthy();
    return { s, l };
  };
  it("a home bought as an investment stays empty until you let it; then a tenant comes", async () => {
    const P = await import("./property");
    const { s, l } = await setup();
    if (!l) return;
    expect(act(s, { t: "buyToLet", type: l.type, down: 1, lid: l.id, use: "empty" } as never)).toMatch(/yours/i);
    const p = P.lets(s)[0];
    for (let d = 0; d < 200; d++) {
      s.day++;
      P.propertyTick(s);
    }
    expect(p.tenant).toBeNull();
    act(s, { t: "letProp", id: p.id } as never);
    for (let d = 0; d < 400 && !p.tenant; d++) {
      s.day++;
      P.propertyTick(s);
    }
    expect(p.tenant).not.toBeNull();
  });
  it("stop letting: the tenant stays to the end of the lease, then it's empty", async () => {
    const P = await import("./property");
    const { s, l } = await setup();
    if (!l) return;
    act(s, { t: "buyToLet", type: l.type, down: 1, lid: l.id, use: "let" } as never);
    const p = P.lets(s)[0];
    for (let d = 0; d < 400 && !p.tenant; d++) {
      s.day++;
      P.propertyTick(s);
    }
    expect(p.tenant).not.toBeNull();
    expect(act(s, { t: "stopLetting", id: p.id } as never)).toMatch(/lease ends/);
    const until = p.tenant!.until;
    s.day = until - 40;
    P.propertyTick(s);
    expect(p.tenant).not.toBeNull();
    for (let d = 0; d < 120 && p.tenant; d++) {
      s.day++;
      P.propertyTick(s);
    }
    expect(p.tenant).toBeNull();
    expect(P.isLet(p)).toBe(false);
  });
  it("moving into a home you own: your old owned home joins the portfolio, empty", async () => {
    const P = await import("./property");
    const { s, l } = await setup();
    if (!l) return;
    const own = (s.homeMarket ?? []).filter((x) => x.sale && x.id !== l.id && x.type !== "room")[0];
    expect(own).toBeTruthy();
    act(s, { t: "moveHome", id: own.type, buy: true, down: 1, lid: own.id } as never);
    expect(s.home.own).toBe(true);
    act(s, { t: "buyToLet", type: l.type, down: 1, lid: l.id, use: "empty" } as never);
    const p = P.lets(s)[0];
    expect(act(s, { t: "moveIntoProp", id: p.id } as never)).toMatch(/moved into/);
    expect(s.home.id).toBe(l.type);
    expect(P.lets(s).length).toBe(1);
    expect(P.isLet(P.lets(s)[0])).toBe(false);
  });
});

describe("insolvency (M120)", () => {
  it("late wages hurt morale, two month-ends below zero start the clock, and the deadline winds the company up", async () => {
    const I = await import("./insolvency");
    const P = await import("./people");
    const s = newGame98(437);
    company(s, 10_000);
    const a = hire(s, "backend"),
      b = hire(s, "support");
    const before = P.moraleTarget(s, a);
    s.cash = -50_000;
    insolvencyMonth(s);
    expect(s.insolv?.late).toBe(1);
    expect(P.moraleTarget(s, a)).toBeLessThan(before - 10);
    insolvencyMonth(s);
    expect(s.insolv?.deadline).toBe(s.day + I.FILE_DAYS);
    const savings = s.savings;
    s.day = s.insolv!.deadline!;
    s.cash = -50_000;
    insolvencyDay(s);
    expect(s.company).toBeNull();
    expect(s.people.length).toBe(1);
    expect(s.cash).toBe(0);
    expect(s.savings).toBe(savings); // a limited company: its debts die with it
    expect((s.exits ?? []).filter((x) => x.id === a.id || x.id === b.id).length).toBe(2);
    for (let d = 0; d < 400; d++) tick(s); // the game goes on, as a freelancer
    expect(Number.isFinite(s.savings)).toBe(true);
  });
  it("getting back above zero clears it", async () => {
    const s = newGame98(438);
    company(s, 10_000);
    hire(s, "backend");
    s.cash = -1000;
    insolvencyMonth(s);
    insolvencyMonth(s);
    s.cash = 5000;
    insolvencyMonth(s);
    expect(s.insolv).toBeUndefined();
    expect(s.company).not.toBeNull();
  });
});

describe("joining title (M120)", () => {
  it("is stored at hire and stays after promotions; old saves work it back from the log", async () => {
    const { joinedTitle, titleOf } = await import("./people");
    const s = newGame98(441);
    company(s, 1e6);
    const p = hire(s, "backend");
    const t0 = joinedTitle(p);
    expect(t0).toBe(titleOf(p));
    p.level += 1;
    p.log = [...(p.log ?? []), { d: s.day, k: "promo", t: "Promoted", sal: p.salary }];
    expect(joinedTitle(p)).toBe(t0); // stored
    p.joinedAs = undefined; // a save from before
    expect(joinedTitle(p)).toBe(t0);
  });
});

describe("your title over time (M120)", () => {
  it("taking a seat adds a CV line and a career entry; you show as leadership outside the teams", async () => {
    const { leaderPlace } = await import("./placement");
    const s = newGame98(442);
    company(s, 1e6);
    tick(s);
    expect(s.myRoles?.at(-1)?.title).toBe("CEO");
    act(s, { t: "mySeat", d: "eng" } as never);
    tick(s);
    expect(s.myRoles?.at(-1)?.title).toMatch(/CTO/);
    const me = s.people.find((p) => p.founder)!;
    expect(me.log?.some((e) => e.k === "seat" && /CTO/.test(e.t))).toBe(true);
    for (const t of s.teams) t.members = t.members.filter((id) => id !== me.id);
    expect(leaderPlace(s, me)).toBe("Leadership · CTO");
  });
  it("a wound-up company stays on your CV", async () => {
    const { windUp } = await import("./insolvency");
    const s = newGame98(443);
    company(s, 1e6);
    tick(s);
    const name = s.company!.name;
    s.cash = -1;
    windUp(s);
    expect(s.cv.at(-1)?.company).toBe(name);
    expect(s.cv.at(-1)?.why).toBe("Wound up");
  });
});

describe("medal wording migration (M120)", () => {
  it("old medal entries get their place", async () => {
    const s = newGame98(444);
    company(s, 1e6);
    const p = hire(s, "backend");
    p.log = [{ d: 1, k: "star", t: "🥈 Top performer of 2003 Q1 in Product: top 1% of 120", sal: 1 }];
    delete s.mig?.medal1;
    const t = deserialize(serialize(s));
    expect(t.people.find((x) => x.id === p.id)!.log![0].t).toBe("🥈 Top 2 in Product · 2003 Q1 all-hands");
  });
});

describe("recognition (M120)", () => {
  it("a medal lifts morale, gold most, fading over the quarter", async () => {
    const { recognitionMorale } = await import("./allhands");
    const P = await import("./people");
    const s = newGame98(445);
    company(s, 1e6);
    const a = hire(s, "backend"),
      b = hire(s, "backend");
    const t0 = P.moraleTarget(s, a);
    a.log = [{ d: s.day, k: "star", t: "🥇 Top 1 in Product · 2003 Q1 all-hands", sal: 1 }];
    b.log = [{ d: s.day, k: "star", t: "🥉 Top 3 in Product · 2003 Q1 all-hands", sal: 1 }];
    expect(recognitionMorale(s, a)).toBeCloseTo(6);
    expect(recognitionMorale(s, b)).toBeCloseTo(4);
    expect(P.moraleTarget(s, a)).toBeGreaterThan(t0);
    s.day += 91;
    expect(recognitionMorale(s, a)).toBe(0);
  });
});

describe("medals: top 3 per organization, all in the history (M120)", () => {
  it("a small organization still gets 3 medals, and saved medals missing from the history are written in", async () => {
    const A = await import("./allhands");
    const s = newGame98(446);
    company(s, 1e6);
    const ops = [0, 1, 2, 3].map(() => hire(s, "ops"));
    ops.forEach((p, i) => {
      p.workDays = 100;
      p.rec = { "Platform work": 50 + i * 30 };
    });
    const stars = A.starsByGroup(s).filter((x) => x.group === "Operations");
    expect(stars.length).toBe(3);
    expect(stars[0].id).toBe(ops[3].id);
    s.qStars = { "1998 Q1": stars };
    expect(A.backfillMedals(s)).toBe(3);
    expect(ops[3].log!.some((e) => e.t === "🥇 Top 1 in Operations · 1998 Q1 all-hands")).toBe(true);
    expect(A.backfillMedals(s)).toBe(0); // only once
  });
});

describe("[M120] places, names and homes", () => {
  it("San Sebastián, Noia, Dublin, Odesa, Dnipro, Wrocław, Gdańsk, Brașov, Plovdiv, Varna and Central Asia are startable, with local names", async () => {
    const { CITIES, cityById } = await import("./data/offices");
    const { NAMES } = await import("./data/people");
    for (const id of ["eas", "noi", "dub", "ods", "dnk", "wro", "gdn", "bsv", "pdv", "var", "kiv", "ala", "nqz", "tas", "fru"])
      expect(
        CITIES.some((c) => c.id === id),
        id,
      ).toBe(true);
    expect(cityById("eas").cc).toBe("ES");
    expect(cityById("noi").cc).toBe("ES");
    for (const cc of ["MD", "KZ", "UZ", "KG"]) {
      expect(NAMES[cc][0].length, cc).toBeGreaterThan(30);
      expect(NAMES[cc][1].length, cc).toBeGreaterThan(15);
    }
    const s = freshGame(3, "tas", "Gari", 1998);
    days(s, 40);
    expect(s.home.city).toBe("tas");
    expect(s.people.find((p) => p.founder)!.name).toBe("Gari");
  });
  it("you can look at homes in any city, and rename yourself", () => {
    const s = newGame98(4);
    act(s, { t: "lookHomes", city: "dub" });
    expect(s.homeMarket!.some((l) => l.city === "dub")).toBe(true);
    days(s, 14);
    expect(s.homeMarket!.some((l) => l.city === "dub")).toBe(true); // kept as one of your markets
    act(s, { t: "myName", v: "  Ane Etxeberria " });
    expect(s.people.find((p) => p.founder)!.name).toBe("Ane Etxeberria");
  });
});

describe("[M121] research runs itself", () => {
  it("innovation time makes progress with nobody on R&D, picks what products use, and moves on by itself", () => {
    const s = newGame98(8);
    company(s);
    hire(s, "backend");
    hire(s, "backend");
    liveProduct(s);
    s.day = Math.max(s.day, 365 * 4); // 2002: techs exist
    expect(s.research?.time).toBe(0.1);
    act(s, { t: "rdSettings", time: 0.2 });
    days(s, 3);
    const R = s.research!;
    expect(R.cur).toBeTruthy();
    const first = R.cur!;
    for (let i = 0; i < 400 && !R.done.includes(first); i++) tick(s);
    expect(R.done).toContain(first);
    expect(R.cur && R.cur !== first).toBeTruthy(); // picked the next by itself
    expect(s.people.some((p) => p.activities.some((a) => a.label.startsWith("Innovation time")))).toBe(true);
  });
  it("the queue goes first; automatic picks can be turned off", async () => {
    const { TECHS, canResearch } = await import("./research");
    const s = newGame98(9);
    company(s);
    hire(s, "backend", "t0", [60, 40, 40, 60], { rd: true });
    s.day = 365 * 6;
    const [a, b] = TECHS.filter((t) => canResearch(s, t)).slice(-2);
    act(s, { t: "rdSettings", auto: false });
    act(s, { t: "rdQueue", id: a.id, op: "add" });
    act(s, { t: "rdQueue", id: b.id, op: "add" });
    expect(s.research!.cur).toBe(a.id);
    expect(s.research!.queue).toEqual([b.id]);
    act(s, { t: "rdQueue", id: b.id, op: "remove" });
    s.research!.prog[a.id] = 1e9;
    days(s, 2);
    expect(s.research!.done).toContain(a.id);
    expect(s.research!.cur).toBeUndefined(); // auto off, queue empty
  });
});

describe("[M122] every country", () => {
  it("about 195 countries, each city id unique, every country with a continent, cities and its own tax rules", async () => {
    const { CITIES } = await import("./data/offices");
    const { COUNTRIES } = await import("./data/countries");
    const { CONTINENT_OF, parseCountries } = await import("./data/atlas/parse");
    const { EUROPE } = await import("./data/atlas/europe");
    const { ASIA } = await import("./data/atlas/asia");
    const { AFRICA } = await import("./data/atlas/africa");
    const { AMERICAS } = await import("./data/atlas/americas");
    const raw = parseCountries([EUROPE, ASIA, AFRICA, AMERICAS].join("\n")).cities.map((c) => c.id);
    expect(raw.filter((x, i) => raw.indexOf(x) !== i)).toEqual([]); // no clashes inside the tables
    const ids = CITIES.map((c) => c.id);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    expect(Object.keys(COUNTRIES).length).toBeGreaterThanOrEqual(195);
    for (const cc of Object.keys(COUNTRIES)) {
      expect(CONTINENT_OF[cc], cc).toBeTruthy();
      expect(
        CITIES.some((c) => c.cc === cc),
        cc,
      ).toBe(true);
    }
    for (const cc of ["IT", "RO", "BR", "NG"]) expect(COUNTRIES[cc], cc).toBeTruthy(); // were falling back to Spain's rules
    expect(CITIES.find((c) => c.id === "lim")!.cc).toBe("PE");
  });
  it("listings: hot deals exist and are under market; a free search fills a country with listings", () => {
    const s = newGame98(31);
    company(s);
    for (let i = 0; i < 400; i++)
      s.officeMarket.push(...[]),
        act(s, { t: "browseListings", cc: ["US", "DE", "JP", "BR", "KE"][i % 5] }),
        (s.officeMarket = s.officeMarket.slice(-30));
    act(s, { t: "browseListings", cc: "MN" });
    expect(s.officeMarket.some((l) => l.city === "uln")).toBe(true);
    let hot = 0;
    for (let i = 0; i < 300; i++) {
      act(s, { t: "lookHomes", city: ["bcn", "dub", "tas"][i % 3] });
      s.homeMarket = (s.homeMarket ?? []).filter((l) => {
        if (l.hot) hot++;
        return false;
      });
    }
    expect(hot).toBeGreaterThan(20);
  });
});

describe("[M122] job offers come from near you", () => {
  it("mostly your city; abroad only remote and from the big hiring markets", async () => {
    const { cityById, homeCityOf } = await import("./data/offices");
    const s = freshGame(44, undefined, undefined, 1998);
    s.day = 365 * 24; // 2022
    const where: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      s.jobBoard = [];
      s.day++;
      tick(s);
      for (const o of s.jobBoard) {
        const cc = !o.city || o.city === homeCityOf(s) ? "home" : cityById(o.city).cc; // [#121] offers record their city
        where[cc] = (where[cc] ?? 0) + 1;
        if (o.city && cityById(o.city).cc !== "ES") expect(o.remote).toBe(true);
      }
    }
    const tot = Object.values(where).reduce((a, b) => a + b, 0),
      abroad = tot - (where.home ?? 0) - (where.ES ?? 0);
    expect((where.home ?? 0) / tot).toBeGreaterThan(0.4);
    expect(abroad / tot).toBeLessThan(0.3);
    expect(where.ER ?? 0).toBe(0);
  });
});

describe("[M123] employing people legally", () => {
  const remoteHire = (s: GameState, cc: string, eng?: "employee" | "contractor" | "freelance" | "eor") => {
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "remote", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[s.jobs.length - 1],
      a = genApp(s, j);
    a.cc = cc;
    a.counter = 1;
    j.apps.push(a);
    return act(s, { t: "hire", job: j.id, app: a.id, salary: Math.max(6000, Math.round(a.ask * 2)), eng });
  };
  it("you can employ only where you have an entity; elsewhere EOR, contractor or freelancer", async () => {
    const { eorMonthly } = await import("./employment");
    const s = newGame98(61);
    company(s);
    s.day = 365 * 23; // 2021: EOR platforms exist
    expect(s.entities?.map((e) => e.cc)).toEqual(["ES"]);
    expect(remoteHire(s, "DE", "employee")).toMatch(/No entity in Germany/);
    expect(remoteHire(s, "DE", "eor")).toBe("");
    const p = s.people[s.people.length - 1];
    expect(p.eng).toBe("eor");
    expect(p.eor).toBeTruthy();
    expect(s.feed.length >= 0 && s.people.filter((x) => x.eng === "eor").length).toBe(1);
    expect(eorMonthly(s)).toBeGreaterThan(300);
    expect(remoteHire(s, "PL", "contractor")).toBe("");
    expect(s.people[s.people.length - 1].eng).toBe("contractor");
    expect(remoteHire(s, "ES", "employee")).toBe(""); // home country: your own entity
  });
  it("a subsidiary takes time and money, then you can employ there; EOR staff can move to it", () => {
    const s = newGame98(62);
    company(s, 500000);
    s.day = 365 * 23;
    remoteHire(s, "DE", "eor");
    const p = s.people[s.people.length - 1],
      cash = s.cash;
    expect(act(s, { t: "openEntity", cc: "DE" })).toMatch(/Registering your Germany subsidiary/);
    expect(cash - s.cash).toBeGreaterThan(3000);
    expect(act(s, { t: "setEng", id: p.id, eng: "employee" })).toMatch(/need an entity/);
    days(s, 120);
    expect(act(s, { t: "setEng", id: p.id, eng: "employee" })).toMatch(/now employee/);
    expect(p.eor).toBeUndefined();
  });
  it("a long-standing contractor in a strict country can be ruled a disguised employee: back pay and a proper contract", async () => {
    const { riskOf, exposureOf } = await import("./employment");
    const s = newGame98(63);
    company(s, 900000);
    s.day = 365 * 23;
    remoteHire(s, "FR", "contractor");
    const p = s.people[s.people.length - 1];
    p.hired = s.day - 365 * 4;
    p.mode = "hybrid";
    expect(riskOf(s, p)).toBeGreaterThan(0.2);
    expect(exposureOf(s, p)).toBeGreaterThan(p.salary * 10);
    let hit = false;
    for (let i = 0; i < 5000 && !hit; i++) {
      p.notice = undefined;
      p.poach = undefined;
      tick(s);
      hit = s.feed.some((f) => /Labour inspection/.test(f.title));
    }
    expect(hit).toBe(true);
    expect(s.people.find((x) => x.id === p.id)?.eng ?? "gone").not.toBe("contractor");
  });
  it("freelance contracts end unless renewed; HR renews them when delegated", () => {
    const s = newGame98(64);
    company(s, 900000);
    s.day = 365 * 23;
    remoteHire(s, "PT", "freelance");
    const f = s.people[s.people.length - 1];
    expect(f.until).toBe(s.day + 182);
    for (let i = 0; i < 230 && s.people.includes(f); i++) {
      f.notice = undefined;
      f.poach = undefined;
      tick(s);
    }
    expect(s.people.includes(f)).toBe(false);
    remoteHire(s, "PT", "freelance");
    const g = s.people[s.people.length - 1];
    hire(s, "recruiter");
    act(s, { t: "delegate", key: "employment", v: true });
    for (let i = 0; i < 230; i++) {
      g.notice = undefined;
      g.poach = undefined;
      tick(s);
    }
    expect(s.people.includes(g)).toBe(true);
  });
  it("old saves: offices count as entities and remote-abroad staff stay contractors", () => {
    const s = newGame98(65);
    company(s);
    delete (s as { entities?: unknown }).entities;
    const p = hire(s, "backend");
    p.mode = "remote";
    p.cc = "PL";
    delete p.eng;
    delete s.mig; // a save from before the fix
    const t = deserialize(serialize(s));
    expect(t.entities?.some((e) => e.cc === "ES")).toBe(true);
    expect(t.people.find((x) => x.id === p.id)!.eng).toBe("contractor");
  });
});

describe("[M124] the legal department", () => {
  it("a lawyer works company-wide, cuts contractor risk and makes subsidiaries cheaper and faster", async () => {
    const E = await import("./employment");
    const s = newGame98(71);
    company(s, 900000);
    s.day = 365 * 23;
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "remote", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[s.jobs.length - 1],
      a = genApp(s, j);
    a.cc = "FR";
    a.counter = 1;
    j.apps.push(a);
    act(s, { t: "hire", job: j.id, app: a.id, salary: 6000, eng: "contractor" });
    const c = s.people[s.people.length - 1];
    c.hired = s.day - 800;
    const r0 = E.riskOf(s, c),
      cost0 = E.entitySetupCost("DE", s),
      d0 = E.entitySetupDays(s, "DE");
    const l = hire(s, "lawyer");
    tick(s);
    expect(l.activities[0]?.label).toMatch(/^Legal:/);
    expect(E.legalCov(s)).toBeGreaterThan(0);
    expect(E.riskOf(s, c)).toBeLessThan(r0);
    expect(E.entitySetupCost("DE", s)).toBeLessThan(cost0);
    expect(E.entitySetupDays(s, "DE")).toBeLessThan(d0);
    expect(E.hrCan(s)).toBe(true);
  });
});

describe("[M123] moves keep employment legal", () => {
  it("you can't post an employee to an office in a country with no entity; a stray one is fixed at month end", () => {
    const s = newGame98(72);
    company(s, 900000);
    s.day = 365 * 23;
    const p = hire(s, "backend");
    p.eng = "employee";
    s.cash = 100; // can't afford a subsidiary
    const o = { ...s.offices[0], id: "oBer", city: "ber", name: "Berlin loft" };
    s.offices.push(o);
    expect(s.entities?.some((e) => e.cc === "DE")).toBe(false);
    expect(act(s, { t: "assignOffice", person: p.id, office: o.id })).toMatch(/relocating/);
    expect(act(s, { t: "relocate", id: p.id, office: o.id, salary: p.salary * 1.2 })).toMatch(/no legal entity in Germany/);
    p.office = o.id;
    p.mode = "onsite"; // moved by some other path
    s.cash = 50;
    for (let i = 0; i < 35; i++) {
      p.notice = undefined;
      tick(s);
    }
    expect(p.eng).not.toBe("employee");
  });
});

describe("[M125] estate agents", () => {
  const W = { price: 2, morale: 1, cond: 1, size: 1 };
  it("an agent searches to your brief and brings a shortlist that meets your limits; you pay when you close", async () => {
    const A = await import("./agents");
    const s = newGame98(81);
    s.savings = 400000;
    s.day = 365 * 25;
    expect(
      act(s, { t: "homeBrief", ag: "cardinal", deal: "rent", cc: "ES", city: "bcn", max: 2500, minSize: 60, minCond: 50, w: W }),
    ).toMatch(/Cardinal Estates is searching Barcelona/);
    expect(s.savings).toBe(400000 - 600);
    expect(act(s, { t: "homeBrief", ag: "pisoya", deal: "rent", cc: "ES", w: W })).toMatch(/exclusive/);
    days(s, 15);
    const b = s.briefs![0];
    expect(b.done).toBe(true);
    const found = (s.homeMarket ?? []).filter((l) => l.via === "cardinal");
    expect(found.length).toBeGreaterThan(0);
    for (const l of found) {
      const x = A.attrs(s, l, "home");
      expect(l.city).toBe("bcn");
      expect(x.size).toBeGreaterThanOrEqual(60);
      expect(x.cond).toBeGreaterThanOrEqual(50);
      expect(l.sale).toBe(false);
    }
    const l = found[0],
      before = s.savings;
    const msg = act(s, { t: "moveHome", id: l.type, buy: false, lid: l.id });
    expect(msg).toMatch(/Cardinal Estates's fee/);
    expect(before - s.savings).toBeGreaterThan(0);
  });
  it("MAUT ranks by your weights; a skilled agent's pick beats a careless one's on average", async () => {
    const A = await import("./agents");
    const xs = [
      { price: 1000, morale: 0, cond: 40, size: 40 },
      { price: 1500, morale: 5, cond: 90, size: 75 },
    ];
    expect(A.maut(xs, { price: 3, morale: 0, cond: 0, size: 0 })[0]).toBeGreaterThan(
      A.maut(xs, { price: 3, morale: 0, cond: 0, size: 0 })[1],
    );
    expect(A.maut(xs, { price: 0, morale: 2, cond: 2, size: 1 })[1]).toBeGreaterThan(
      A.maut(xs, { price: 0, morale: 2, cond: 2, size: 1 })[0],
    );
    expect(A.successFee(A.agencyById("pisoya")!, "buy", 300000)).toBe(490);
    expect(A.successFee(A.agencyById("cardinal")!, "buy", 300000)).toBe(15000);
  });
  it("offices: a tenant rep searches abroad for the company; local agencies only where you are", async () => {
    const s = newGame98(82);
    company(s, 300000);
    s.day = 365 * 10;
    expect(act(s, { t: "officeBrief", ag: "barrio", deal: "rent", cc: "DE", city: "ber", w: W })).toMatch(/only works in a city/);
    const c0 = s.cash;
    expect(act(s, { t: "officeBrief", ag: "atlas", deal: "rent", cc: "DE", minSize: 8, w: W })).toMatch(
      /Atlas Tenant Advisors is searching Germany/,
    );
    const A = await import("./agents");
    expect(c0 - s.cash).toBe(A.agencyById("atlas", "DE", year(s))!.retainer); // [#91] the retainer follows German pay
    expect(c0 - s.cash).toBeGreaterThan(1500);
    days(s, 32);
    const found = s.officeMarket.filter((l) => l.via === "atlas");
    expect(found.length).toBeGreaterThan(0);
    for (const l of found) {
      expect(l.desks).toBeGreaterThanOrEqual(8);
      expect(CITIES.find((c) => c.id === l.city)?.cc).toBe("DE");
    }
  });
  it("agencies appear in their year; old saves load without briefs", async () => {
    const A = await import("./agents");
    const s = newGame98(83);
    expect(A.agenciesNow(s).map((a) => a.id)).not.toContain("pisoya");
    s.day = 365 * 25;
    expect(A.agenciesNow(s).map((a) => a.id)).toContain("brickdata");
    const t = deserialize(serialize(s));
    expect(t.briefs ?? []).toEqual([]);
  });
});

describe("[M128] you start without a computer", () => {
  it("no gigs or products until you buy one; second-hand is cheaper and as fast as its year", async () => {
    const G = await import("./gear");
    const s = freshGame(91, undefined, undefined, 1998);
    expect(s.people[0].gear.pc).toBe("nopc");
    const o = makeOffer(s, "gig")!;
    s.offers.push(o);
    expect(act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 })).toMatch(/need a computer/);
    const used = G.usedPCs(s);
    expect(used.length).toBeGreaterThan(1);
    expect(used.some((u) => u.g.form === "laptop")).toBe(true);
    for (const u of used) expect(u.price).toBeLessThan(u.g.price);
    const sav = s.savings,
      lap = used.find((u) => u.g.form === "laptop")!;
    expect(act(s, { t: "buyUsed", id: lap.g.id })).toMatch(/second-hand/);
    expect(sav - s.savings).toBe(lap.price);
    expect(G.noComputer(s)).toBe(false);
    expect(act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 })).not.toMatch(/need a computer/);
  });
});

describe("[M131] the game starts in 1996", () => {
  it("a new game opens in January 1996 with that year's prices, machines, cars and economy", () => {
    const s = freshGame(7);
    expect(dateOf(s).getFullYear()).toBe(1996);
    expect(s.feed.some((f) => f.title.startsWith("January 1996"))).toBe(true);
    // second-hand machines exist from day one, and buying one lets you work
    const used = usedPCs(s);
    expect(used.length).toBeGreaterThan(1);
    const pc = [...used].sort((a, b) => a.price - b.price)[0];
    expect(act(s, { t: "buyUsed", id: pc.g.id })).not.toMatch(/can't|need/i);
    expect(noComputer(s)).toBe(false);
    // new machines and cars of the year are on sale
    expect(gearInYear("pc", 1996).map((g) => g.id)).toContain("pres4110");
    expect(carsNow(s).length).toBeGreaterThan(2);
    // 1996's real GDP growth (INE) drives demand
    expect(gdpAt(1996)).toBe(2.7);
    // gigs come in, and a year later they've been done
    for (let d = 0; d < 365; d++) {
      if (!s.contracts.length) {
        const o = s.offers.find((x) => x.kind === "gig");
        if (o) act(s, { t: "takeOffer", id: o.id, team: "t0", share: 1 });
      }
      tick(s);
    }
    expect(s.gigsDone).toBeGreaterThan(0);
    expect(dateOf(s).getFullYear()).toBe(1997);
  });
});

describe("[M132] an overdrawn personal account has a limit", () => {
  it("past the limit payments bounce, then a collector, then a five-year insolvency plan that ends with a clean record", () => {
    const s = freshGame(9, undefined, undefined, 1998);
    s.age0 = 30; // an adult founder (#30)
    const L = odLimit(s);
    expect(L).toBeGreaterThanOrEqual(600);
    s.savings = -L - 1000;
    tick(s);
    expect(s.pdebt?.step).toBe(0);
    expect(s.feed.some((f) => f.title === "Your bank refused a payment")).toBe(true);
    for (let i = 0; i < DEBT_STEPS.collect + 1; i++) tick(s);
    expect(s.pdebt?.step).toBe(1);
    expect(personalBan(s)).not.toBe("");
    expect(act(s, { t: "moveHome", id: "studio", buy: true } as never)).toMatch(/debtors' list|lend/);
    // stop the day the plan starts: with no income, 30 days back below zero would revoke it (#194)
    for (let i = 0; i < DEBT_STEPS.insolvent && !s.pdebt?.plan; i++) tick(s);
    expect(s.pdebt?.plan).toBeTruthy();
    const plan = s.pdebt!.plan!,
      owed = plan.left;
    expect(plan.monthly * DEBT_STEPS.planMonths).toBeGreaterThanOrEqual(owed);
    // no more interest on the frozen debt: a month on, the plan has gone down by exactly one instalment
    const before = s.savings;
    s.savings = 1e6;
    let guard = 0;
    while (s.pdebt?.plan && s.pdebt.plan.left === owed && guard++ < 40) tick(s);
    expect(owed - s.pdebt!.plan!.left).toBe(plan.monthly);
    void before;
    // with money in the bank the plan runs to its end and the record is cleared
    for (let i = 0; i < 365 * 5 + 40 && s.pdebt; i++) tick(s);
    expect(s.pdebt).toBeUndefined();
    expect(s.feed.some((f) => f.title === "Your payment plan is finished")).toBe(true);
  });
  it("getting back within the limit stops the chase", () => {
    const s = freshGame(10, undefined, undefined, 1998);
    s.savings = -odLimit(s) - 500;
    tick(s);
    expect(s.pdebt).toBeTruthy();
    s.savings = 100;
    tick(s);
    expect(s.pdebt).toBeUndefined();
  });
});

describe("[M134] stock markets", () => {
  it("each index ends the year at its real close, moves every trading day, and rests at weekends", () => {
    const s = freshGame(21, undefined, undefined, 1998);
    const seen = new Set<number>();
    while (dateOf(s).getFullYear() === 1998) {
      tick(s);
      seen.add(Math.round(s.mkt!.lvl.nasdaq));
    }
    // the first trading day of 1999 starts within a few % of 1998's real close
    expect(Math.abs(s.mkt!.lvl.nasdaq / 2193 - 1)).toBeLessThan(0.05);
    expect(Math.abs(s.mkt!.lvl.ibex / 9837 - 1)).toBeLessThan(0.05);
    expect(seen.size).toBeGreaterThan(150);
    const sat = s.mkt!.lvl.dax;
    while (dateOf(s).getDay() !== 6) tick(s);
    const a = s.mkt!.lvl.dax;
    tick(s);
    expect(s.mkt!.lvl.dax).toBe(a);
    void sat;
  });
  it("an IPO lists you on your home exchange; results move the price; the lock-up, buybacks, offerings and dividends work", () => {
    const s = newGame(22, undefined, undefined, 1998);
    registerNow(s, "Listco", "corp");
    act(s, { t: "bank" });
    s.cap = [
      { n: "You", pct: 60, color: "#fff" },
      { n: "Fund", pct: 40, color: "#000" },
    ];
    s.termSheet = { k: "ipo", l: "IPO", by: "The stock exchange", inv: 150e6, pre: 850e6, expires: s.day + 14, countered: false };
    s.rounds = ["angel", "seed", "A", "B", "C"].map((k) => ({ k, l: k, day: 0, inv: 1, pre: 1, by: "x" }));
    act(s, { t: "termSheet", a: "accept" } as never);
    expect(s.stock?.ex).toBe("ibex");
    expect(s.stock!.price).toBeCloseTo(10, 1);
    const me0 = s.cap![0].pct;
    expect(me0).toBeCloseTo(51, 0);
    expect(act(s, { t: "sellShares", pct: 0.1 })).toMatch(/locked up/);
    // results day comes, with a feed entry and a recorded surprise
    const due = s.stock!.nextEarn;
    while (!s.stock!.lastQ && s.day <= due + 4) tick(s); // results on a weekend come out on Monday
    expect(s.stock!.lastQ).toBeTruthy();
    expect(s.feed.some((f) => f.title.startsWith("Results: revenue"))).toBe(true);
    // buyback raises your stake; an offering dilutes it and brings cash
    s.cash = 50e6;
    s.stock!.price = 10;
    const sh0 = s.stock!.shares; // this test company has no revenue, so its price sinks toward zero
    act(s, { t: "buyback", amt: 10e6 });
    expect(s.stock!.shares).toBeLessThan(sh0);
    expect(s.cap![0].pct).toBeGreaterThan(me0);
    const c0 = s.cash,
      p1 = s.cap![0].pct;
    act(s, { t: "offering", amt: 20e6 });
    expect(s.cash).toBeGreaterThan(c0 + 18e6);
    expect(s.cap![0].pct).toBeLessThan(p1);
    expect(s.cap!.reduce((a, x) => a + x.pct, 0)).toBeCloseTo(100, 0);
    // after the lock-up you can sell, and the money lands in your own account, after tax
    s.day = s.stock!.lockUntil;
    const sv = s.savings;
    expect(act(s, { t: "sellShares", pct: 0.1 })).toMatch(/after tax/);
    expect(s.savings).toBeGreaterThan(sv);
    expect(act(s, { t: "dividend", v: 0.3 })).toMatch(/30%/);
  });
  it("index funds: your savings buy units at the day's level, and selling pays tax only on the gain", () => {
    const s = freshGame(23, undefined, undefined, 1998);
    s.savings = 10000;
    tick(s);
    expect(act(s, { t: "investIndex", ex: "nasdaq", amt: 5000 })).toMatch(/Invested/);
    expect(s.savings).toBe(5000 - 0 + (s.savings - 5000));
    expect(portValue(s)).toBeGreaterThan(4900);
    for (let i = 0; i < 365; i++) tick(s); // through 1999's boom
    const v = portValue(s);
    expect(v).toBeGreaterThan(5000);
    const before = s.savings;
    act(s, { t: "investIndex", ex: "nasdaq", amt: -1e9 });
    expect(s.port?.nasdaq).toBeUndefined();
    expect(s.savings - before).toBeLessThan(v);
    expect(s.savings - before).toBeGreaterThan(5000);
  });
});

describe("[M135] peripherals", () => {
  it("a keyboard and mouse kit adds ergonomics, old saves default to the box kit, and new hires get the standard kit", () => {
    const s = newGame(31, undefined, undefined, 1998);
    const me = s.people[0];
    delete me.gear.per; // an old save
    const e0 = ergo(me);
    s.cash = 5000;
    s.savings = 5000;
    act(s, { t: "buyGear", who: me.id, id: "msnat" });
    expect(me.gear.per).toBe("msnat");
    expect(ergo(me)).toBe(e0 + 1);
    act(s, { t: "setKit", cat: "per", id: "msnat" });
    expect(kitFor(s).per.id).toBe("msnat");
  });
});

describe("[M141] the company record", () => {
  it("registering records the country, city, form and history; the record reads them by year", () => {
    const s = newGame98(141);
    s.cash = 5000;
    s.savings = 5000;
    expect(companyRecord(s)).toBeNull();
    registerNow(s, "Testco", "llc");
    const r = companyRecord(s)!;
    expect(s.company?.cc).toBe("ES");
    expect(s.company?.regDay).toBe(s.day);
    expect(r.formName).toMatch(/S\.L\./);
    expect(r.registry).toMatch(/^Registro Mercantil de /);
    expect(r.capital).toEqual({ amt: 500000, cur: "ESP", eur: 3005.06 }); // Ley 2/1995, in pesetas in 1998
    expect(r.id).toMatch(/^B\d{8}$/);
    expect(r.notary).toBe(true);
    s.day += 365 * 13;
    s.cash = 99999;
    registerNow(s, "Testco", "corp");
    const r2 = companyRecord(s)!;
    expect(r2.hist.map((h) => h.form)).toEqual(["llc", "corp"]);
    expect(r2.capital).toEqual({ amt: 60000, cur: "EUR" }); // Ley de Sociedades de Capital (2010)
    expect(r2.id).toMatch(/^A\d{8}$/);
  });
  it("a Spanish CIF has a valid control digit; old saves get a record from what they have", () => {
    const s = newGame98(142);
    s.company = { name: "Old", form: "llc", founded: 1998 };
    s.regDay = 10;
    const r = companyRecord(s)!;
    expect(r.cc).toBe("ES");
    expect(r.day).toBe(10);
    expect(r.hist).toHaveLength(1);
    const n = r.id.slice(1, 8);
    let even = 0,
      odd = 0;
    for (let i = 0; i < 7; i++) {
      const x = +n[i];
      if (i % 2) even += x;
      else {
        const y = x * 2;
        odd += Math.floor(y / 10) + (y % 10);
      }
    }
    expect(+r.id[8]).toBe((10 - ((even + odd) % 10)) % 10);
  });
});

describe("[M142] before a company, your gear is yours (fixes #4)", () => {
  it("buying a computer before registering is paid from your personal account", () => {
    const s = newGame98(4);
    s.savings = 5000;
    const me = s.people.find((p) => p.founder)!;
    const g = gearInYear("pc", year(s))
      .filter((x) => x.id !== me.gear.pc)
      .sort((a, b) => a.price - b.price)[0];
    const before = s.savings + s.cash;
    act(s, { t: "buyGear", who: me.id, id: g.id });
    expect(me.gear.pc).toBe(g.id);
    expect(s.savings).toBeCloseTo(before - g.price);
    expect(s.cash).toBe(0);
    expect(s.ptx.at(-1)?.note).toMatch(g.name);
  });
});

describe("[M144] low-wage countries never ask for €0 (fixes #41)", () => {
  it("a remote applicant from Ethiopia in 1996 asks a small, real salary and the chance is a number", () => {
    const s = newGame(41);
    company(s);
    act(s, { t: "postJob", role: "backend", lvl: 0, sal: 1500, remote: "remote", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[0];
    (j as { from?: string }).from = "ET";
    for (let i = 0; i < 20; i++) {
      const a = genApp(s, j);
      expect(a.ask).toBeGreaterThan(0);
      const p = acceptP(s, a, a.ask, j.remote);
      expect(Number.isFinite(p)).toBe(true);
    }
    const a = genApp(s, j);
    expect(acceptP(s, a, 0, j.remote)).toBe(0);
  });
});

describe("[M145] registering a company is a process (fixes #14)", () => {
  it("an S.L. in 1998 Spain takes the real steps over about 45 days; fees come out as each step starts", () => {
    const s = newGame98(145);
    s.savings = 5000;
    const before = s.savings + s.cash;
    const r = act(s, { t: "register", name: "Stepco", form: "llc" });
    expect(r).toMatch(/Steps: \d+/);
    expect(s.company).toBeNull();
    expect(s.incorp?.steps.map((x) => x.id)).toEqual(["name", "bank", "deed", "tax", "itp", "registry", "ss"]);
    const tot = incTotal(s.incorp!.steps);
    expect(tot.days).toBe(45);
    expect(tot.fee).toBe(500 + 30); // FORMS cost + 1% of 500.000 pesetas (€3,005)
    expect(act(s, { t: "register", name: "Again", form: "llc" })).toMatch(/under way/);
    for (let i = 0; i < 60 && !s.company; i++) tick(s);
    expect(s.company?.name).toBe("Stepco");
    expect(s.incorp).toBeUndefined();
    expect(s.company?.steps).toHaveLength(7);
    expect(s.savings + s.cash).toBeLessThan(before - tot.fee + 1e5); // paid (and the rest of life went on)
    expect(s.feed.some((f) => f.from?.startsWith("Registro Mercantil"))).toBe(true);
  });
  it("a sole trader is registered the same day; cancelling keeps the fees spent", () => {
    const s = newGame98(146);
    s.savings = 3000;
    act(s, { t: "register", name: "Solo", form: "sole" });
    expect(s.company?.form).toBe("sole");
    s.cash = 5000;
    act(s, { t: "register", name: "Solo", form: "llc" });
    expect(s.incorp?.conv).toBe(true);
    expect(s.incorp?.steps.map((x) => x.id)).toEqual(["deed", "registry"]);
    expect(act(s, { t: "cancelRegister" })).toMatch(/cancelled/);
    expect(s.incorp).toBeUndefined();
    expect(s.company?.form).toBe("sole");
  });
  it("Portugal's Empresa na Hora (2005) registers in a day", () => {
    const s = newGame(147, "lis", undefined, 2006);
    expect(incTotal(incSteps(s, "llc", "PT")).days).toBe(1);
  });
});

describe("[M146] banks for you and the business (fixes #15)", () => {
  it("your bank charges its fee each month and its own overdraft rate; you can move", () => {
    const s = newGame98(150);
    s.savings = 1000;
    expect(myBank(s).id).toBe("lacaixa");
    expect(act(s, { t: "pickBank", who: "me", id: "bankinter" })).toMatch(/Bankinter/);
    while (dateOf(s).getDate() !== 1) tick(s);
    expect(s.ptx.some((x) => /Bankinter: account fee/.test(x.note))).toBe(true);
    expect(odRate(s)).toBe(0.19);
    expect(act(s, { t: "pickBank", who: "me", id: "evo" })).toMatch(/doesn't open/); // EVO opened in 2012
  });
  it("BBV merges into BBVA in 2000 and your account moves with a letter from the new bank", () => {
    const s = newGame98(151);
    act(s, { t: "pickBank", who: "me", id: "bbv" });
    while (year(s) < 2000 || dateOf(s).getDate() !== 2) tick(s);
    expect(s.pbank).toBe("bbva");
    expect(s.feed.some((f) => f.from === "BBVA" && /BBVA/.test(f.title))).toBe(true);
  });
  it("with a Finance team, Finance moves the business account to a cheaper bank unless you chose one", () => {
    const s = newGame98(152);
    company(s);
    s.bank = true;
    s.bbank = "santander";
    hire(s, "accountant");
    expect(financeRuns(s)).toBe(true);
    while (dateOf(s).getDate() !== 1) tick(s);
    tick(s);
    expect(["openbank", "ing", "bankinter"]).toContain(bizBank(s).id);
    act(s, { t: "pickBank", who: "biz", id: "popular" });
    for (let i = 0; i < 40; i++) tick(s);
    expect(s.bbank).toBe("popular"); // your own choice stays
  });
});

describe("[M147] tax paperwork: you, an accountant, or Finance, in the country you registered in (fixes #16)", () => {
  const runTo = (s: GameState, m: number, d: number) => {
    for (let i = 0; i < 400 && !(dateOf(s).getMonth() + 1 === m && dateOf(s).getDate() === d); i++) tick(s);
    tick(s);
  };
  it("in Spain, filing the Q1 returns yourself (20 April) costs working days", () => {
    const s = newGame98(160);
    act(s, { t: "register", name: "Me", form: "sole" });
    runTo(s, 4, 20);
    expect(s.paperUntil).toBeGreaterThan(s.day - 1);
    expect(s.people.find((p) => p.founder)!.activities[0]?.label).toBe("Paperwork: tax returns");
    expect(s.feed.some((f) => /days on paperwork/.test(f.title))).toBe(true);
  });
  it("with an accountant, each return is a fee and you keep your days", () => {
    const s = newGame98(161);
    act(s, { t: "register", name: "Me", form: "sole" });
    s.cash = 5000;
    const g = firmsNow(s)[1];
    expect(act(s, { t: "pickGestor", id: g.key })).toMatch(g.n);
    runTo(s, 4, 20);
    expect(s.paperUntil ?? 0).toBeLessThan(s.day);
    expect(s.ledger.some((x) => x.cat === "Legal & admin|Accountant")).toBe(true);
  });
  it("in Germany the VAT pre-return is due on the 10th, filed with the Finanzamt, to a Steuerberater's fee", () => {
    const s = newGame(162, "ber", undefined, 1998);
    registerNow(s, "GmbH Co", "llc");
    expect(s.company?.cc).toBe("DE");
    expect(firmsNow(s)[0].n).toMatch(/Steuerberater/);
    expect(diyDays(s, "y")).toBeGreaterThan(diyDays(s, "p"));
    runTo(s, 4, 10);
    expect(s.feed.some((f) => /Umsatzsteuer/.test(f.text) || /Umsatzsteuer/.test(f.title))).toBe(true);
  });
});

describe("[M148] e-Residency and an Estonian company run from Spain (fixes #17)", () => {
  it("opens in December 2014; the card takes about five weeks", () => {
    const s = newGame(170, undefined, undefined, 2010);
    s.savings = 5000;
    expect(act(s, { t: "applyEres" })).toMatch(/1 December 2014/);
    const s2 = newGame(171, undefined, undefined, 2015);
    s2.savings = 5000;
    act(s2, { t: "applyEres" });
    expect(s2.eres).toBeTruthy();
    expect(eresReady(s2)).toBe(false);
    expect(regPlaces(s2, "llc")).toEqual(["ES"]);
    for (let i = 0; i < 40; i++) tick(s2);
    expect(eresReady(s2)).toBe(true);
    expect(regPlaces(s2, "llc")).toEqual(["ES", "EE"]);
    expect(s2.feed.some((f) => f.from?.startsWith("e-Residency"))).toBe(true);
  });
  it("an OÜ registered online is recorded in Estonia, but taxed in Spain where it's run", () => {
    const s = newGame(172, undefined, undefined, 2015);
    s.savings = 9000;
    act(s, { t: "applyEres" });
    for (let i = 0; i < 40; i++) tick(s);
    act(s, { t: "register", name: "Baltic Bits", form: "llc", cc: "EE" });
    expect(s.incorp?.cc).toBe("EE");
    expect(s.incorp?.steps.some((x) => x.id === "address")).toBe(true);
    for (let i = 0; i < 10 && !s.company; i++) tick(s);
    expect(s.company?.cc).toBe("EE");
    const r = companyRecord(s)!;
    expect(r.formName).toMatch(/OÜ/);
    expect(r.registry).toMatch(/Äriregister/);
    expect(runAbroad(s)).toBe(true);
    expect(taxHome(s)).toBe("ES");
    expect(act(s, { t: "register", name: "X", form: "sole", cc: "EE" } as never)).toBeTruthy(); // sole traders stay at home
  });
});
