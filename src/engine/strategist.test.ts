// [#374] The strategic advisor is a person: three ways to get one, and their skill decides what you see.
import {
  act,
  advisorReport,
  createProduct,
  execWeek,
  executor,
  makePerson,
  newGame,
  postJob,
  proposals,
  registerNow,
  tick,
} from "../testPlay";
import { beforeEach, describe, expect, it } from "vitest";
import { deserialize, serialize } from "./index";
import { advisor } from "./advisor";
import { agenda, chiefs, isCLevel, progress, seatOf } from "./exec";
import { dateOf } from "./core";
import type { GameState, Person, RoleId, Sk } from "./types";

let s: GameState;
/** problems anyone would notice */
const isPlain = (id: string) => /^(runway|no-income|overdue-invoices|support-short|bugs-.*)$/.test(id);
function hire(role: RoleId, x: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P${s.people.length} ${role}`, cc: "ES", sk: [60, 60, 60, 60], techs: ["PHP"], trait: "Calm" },
    role,
    3000,
  );
  Object.assign(p, { hired: s.day - 200, eng: "employee", morale: 60, level: 2, ...x });
  s.people.push(p);
  return p;
}
const cso = (k: number, x: Partial<Person> = {}) => hire("cso", { track: "mgr", level: 7, sk: [50, 50, k, k] as Sk, ...x });
const ids = () => advisor(s).report.findings.map((f) => f.id);
beforeEach(() => {
  s = newGame(7, "mad", "Planco", 2010);
  s.savings += 3000;
  registerNow(s, "Planco", "llc");
  s.cash = 5_000_000;
  s.day += 5;
  for (let i = 0; i < 4; i++) {
    const p = createProduct(s, {
      name: `App${i}`,
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
      industry: "utilities",
    } as never);
    Object.assign(p, {
      stage: "live",
      launchDay: s.day - 200,
      users: 9000,
      mrr: 9000,
      tasks: null,
      debt: 60,
      bugs: 2,
      rating: 4.5,
      ratingNow: 4.5,
    });
    p.gtm = { marketing: 0, sales: 1, support: 20, ops: 0, sre: 0, sec: 0 };
    if (!s.products.includes(p)) s.products.push(p);
  }
});

describe("[#374] what reaches you", () => {
  it("with nobody, only what anyone would notice", () => {
    s.products[0].bugs = 40;
    s.products[0].ratingNow = 3;
    expect(ids()).toContain(`bugs-${s.products[0].id}`);
    expect(ids().every(isPlain)).toBe(true);
    expect(advisorReport(s).findings.length).toBeGreaterThan(ids().length + 3);
  });
  it("skill matters a lot: over many people, a weak one misses most and a strong one little", () => {
    const share = (k: number) => {
      const all = advisorReport(s).findings.filter((f) => !isPlain(f.id));
      let seen = 0;
      for (let i = 0; i < 60; i++) {
        const p = cso(k, { id: `c${k}-${i}` });
        seen += ids().filter((id) => !isPlain(id)).length;
        s.people = s.people.filter((x) => x !== p);
      }
      return seen / (60 * all.length);
    };
    const [weak, fair, strong] = [share(30), share(60), share(92)];
    expect(weak).toBeLessThan(0.45);
    expect(fair).toBeGreaterThan(weak + 0.15);
    expect(strong).toBeGreaterThan(0.85);
  });
  it("never shows a problem that isn't there, and the same person sees the same all quarter", () => {
    cso(55);
    const all = new Set(advisorReport(s).findings.map((f) => f.id)),
      now = ids();
    expect(now.every((id) => all.has(id))).toBe(true);
    s.day += 20;
    for (const id of now) if (advisorReport(s).findings.some((f) => f.id === id)) expect(ids()).toContain(id);
  });
});

describe("[#374] three ways to get one", () => {
  it("buys a review: paid once, good for three months, better firms cost more", () => {
    s.cash = 1000;
    expect(act(s, { t: "buyReview", kind: "top" })).toContain("You need");
    expect(advisor(s).review).toBeNull();
    s.cash = 5_000_000;
    const fees = advisor(s).reviews.map(([, fee]) => fee);
    expect(fees[0]).toBeLessThan(fees[1]);
    expect(fees[1]).toBeLessThan(fees[2]);
    const cash = s.cash;
    expect(act(s, { t: "buyReview", kind: "top" })).toBe("");
    expect(s.cash).toBe(cash - fees[2]);
    expect(s.feed.some((f) => f.title === "The strategy review is ready")).toBe(true);
    const found = s.strat!.review!.ids;
    expect(found.length).toBeGreaterThan(0);
    expect(ids()).toEqual(expect.arrayContaining(found));
    s = deserialize(serialize(s));
    expect(s.strat!.review!.ids).toEqual(found);
    s.day += 91;
    expect(advisor(s).review).toBeNull();
  });
  it("a small company can afford the cheapest one", () => {
    s = newGame(3, "mad", "Tiny", 1998);
    s.savings += 3000;
    registerNow(s, "Tiny", "llc");
    expect(advisor(s).reviews[0][1]).toBeLessThan(1000);
  });
  it("promotes a leader to a C-level job, who knows the company, and gives the old job back", () => {
    const dev = hire("backend"),
      boss = hire("backend", { track: "mgr", level: 5, sk: [80, 40, 70, 80] });
    s.teams[0].members.push(boss.id);
    expect(act(s, { t: "appointCso", id: dev.id })).toContain("manager or above");
    const pay = boss.salary;
    expect(act(s, { t: "appointCso", id: boss.id })).toBe("");
    expect(advisor(s).strategist?.id).toBe(boss.id);
    expect(isCLevel(s, boss)).toBe(true);
    expect(seatOf(boss, s)).toBe("CSO");
    expect(chiefs(s).team).toBe(true);
    expect(boss.salary).toBeGreaterThan(pay);
    expect(s.teams.every((t) => !t.members.includes(boss.id))).toBe(true);
    expect(advisor(s).strategist?.home).toBe("tech");
    const other = hire("sales", { track: "mgr", level: 5 });
    expect(act(s, { t: "appointCso", id: other.id })).toContain("already have a CSO");
    expect(act(s, { t: "returnCso" })).toContain("old job");
    expect([boss.role, boss.level, boss.track]).toEqual(["backend", 5, "mgr"]);
    expect(advisor(s).strategist).toBeNull();
  });
  it("hires one, once, who sees less until they know the company", () => {
    s.bank = true as never;
    const post = {
      role: "cso",
      lvl: 7,
      sal: 9000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: s.teams[0]?.id ?? "",
      mgr: true,
    } as never;
    expect(postJob(s, post)).not.toContain("already");
    expect(postJob(s, post)).toContain("already hiring a CSO");
    s.jobs = [];
    const p = cso(62, { hired: s.day }),
      fresh = ids().length;
    p.hired = s.day - 120;
    expect(ids().length).toBeGreaterThan(fresh);
  });
  it("you can't be your own strategist", () => {
    expect(act(s, { t: "mySeat", d: "cso" })).toContain("someone else");
    expect(s.meSeat).not.toBe("cso");
  });
});

describe("[#374] with the plan and older saves", () => {
  it("the CSO brings the plan and carries out steps nobody else owns; without one there is none", () => {
    hire("accountant", { track: "mgr", level: 7 });
    expect(proposals(s).some((o) => o.kind === "advisor")).toBe(false);
    const p = cso(99),
      goal = proposals(s).find((o) => o.kind === "advisor")!;
    expect(goal).toMatchObject({ who: p.id, seat: "CSO" });
    const step = goal.steps!.find((st) => st.act)!;
    expect(executor(s, step)?.id).toBe(p.id);
  });
  it("an advisor goal stays without a CSO, and refreshes with its own steps", () => {
    const p = cso(99);
    s.exec = { q: "2010 Q1", day: s.day, props: [], picked: [], held: true, hist: [] };
    act(s, { t: "advisorAdopt" });
    s.people = s.people.filter((x) => x !== p);
    s = deserialize(serialize(s));
    const goal = s.exec!.props.find((o) => o.kind === "advisor")!,
      keys = goal.steps!.map((x) => x.key);
    expect(keys.length).toBeGreaterThan(0);
    act(s, { t: "advisorAdopt" });
    expect(s.exec!.props.find((o) => o.kind === "advisor")!.steps!.map((x) => x.key)).toEqual(expect.arrayContaining(keys));
  });
});

/** five months of weekly numbers for every product, growing or falling by this share a month */
function past(share: number) {
  for (const p of s.products) {
    p.hist = Array.from({ length: 21 }, (_, i) => {
      const k = (1 + share) ** ((i - 20) / 4);
      return { d: s.day - (20 - i) * 7, users: 9000 * k, mrr: 9000 * k, rating: 4.5, bugs: 2 };
    });
  }
  s.hist.mrr = Array.from({ length: 150 }, (_, i) => 36_000 * (1 + share) ** ((i - 149) / 30));
}
const toMonday = () => {
  while (dateOf(s).getUTCDay() !== 1) s.day++;
};

describe("[#374] what they expect", () => {
  it("gives a range for the number behind a problem, closer to the forecast the better they are", () => {
    past(0.05);
    const middle = (k: number) => {
      let off = 0,
        n = 0;
      for (let i = 0; i < 40; i++) {
        const p = cso(k, { id: `o${k}-${i}` });
        for (const [, o] of advisor(s).outlooks.filter(([, o]) => o.what === "mrr" && !o.pid)) {
          expect(o.now).toBe(36_000);
          expect(o.lo).toBeLessThanOrEqual(o.hi);
          off += Math.abs((o.lo + o.hi) / 2 / 41_000 - 1);
          n++;
        }
        s.people = s.people.filter((x) => x !== p);
      }
      expect(n).toBeGreaterThan(0);
      return off / n;
    };
    expect(middle(95)).toBeLessThan(0.08);
    expect(middle(30)).toBeGreaterThan(middle(95) * 2);
  });
  it("nobody, or no past, no forecast", () => {
    past(0.05);
    expect(advisor(s).outlooks).toEqual([]);
    for (const p of s.products) p.hist = [];
    s.hist.mrr = [];
    cso(95);
    expect(advisor(s).outlooks.filter(([, o]) => o.what !== "cash")).toEqual([]);
  });
  it("sees a fall coming, never one that isn't", () => {
    past(0);
    const p = cso(100);
    expect(advisor(s).soon.map((x) => x.id)).not.toContain("soon-mrr");
    past(-0.04);
    expect(advisor(s).soon.map((x) => x.id)).toContain("soon-mrr");
    p.sk = [10, 10, 10, 10];
    expect(advisor(s).soon).toEqual([]);
  });
});

describe("[#374] their track record", () => {
  beforeEach(() => {
    past(0.05);
    toMonday();
  });
  it("writes down advice, notices you followed it, and checks the forecast three months later", () => {
    const p = cso(99);
    execWeek(s);
    const told = s.strat!.told!;
    expect(told.length).toBeGreaterThan(0);
    expect(s.strat!.calls).toBeUndefined();
    const id = `pay-debt-${s.products[0].id}`;
    expect(told.map((x) => x.id)).toContain(id);
    const morale = p.morale;
    s.products[0].debt = 0;
    s.day += 7;
    execWeek(s);
    const call = s.strat!.calls!.find((c) => c.id === id)!;
    expect(call).toMatchObject({ by: p.id, what: "users", pid: s.products[0].id });
    expect(call.lo).toBeLessThanOrEqual(call.hi!);
    expect(p.morale).toBeGreaterThan(morale);
    expect(s.strat!.told!.map((x) => x.id)).not.toContain(id);
    expect(advisor(s).record).toMatchObject({ right: 0, judged: 0 });
    s.products[0].users = (call.lo! + call.hi!) / 2;
    s.day = call.day + 84;
    execWeek(s);
    expect(advisor(s).record.judged).toBe(0); // too early
    s.day = call.day + 91;
    execWeek(s);
    expect(advisor(s).record).toMatchObject({ right: 1, judged: 1 });
    s = deserialize(serialize(s));
    expect(advisor(s).record).toMatchObject({ right: 1, judged: 1 });
  });
  it("happens by itself as the days go by", () => {
    cso(99);
    for (let i = 0; i < 8; i++) tick(s);
    expect(s.strat?.told?.length).toBeGreaterThan(0);
    expect(s.feed.some((f) => f.from?.endsWith(", CSO"))).toBe(true);
  });
  it("a quarter with none of it followed costs morale", () => {
    const p = cso(99);
    execWeek(s);
    while (!(dateOf(s).getUTCMonth() % 3 === 0 && dateOf(s).getUTCDate() <= 7 && dateOf(s).getUTCDay() === 1) || s.day < 60) s.day++;
    for (const x of s.strat!.told!) x.day = s.day - 70;
    p.morale = 60;
    execWeek(s);
    expect(p.morale).toBeLessThanOrEqual(57);
    expect(s.feed.some((f) => f.title.includes("feels ignored"))).toBe(true);
  });
  it("writes on Mondays, once, and again only when the point changes; not while away", () => {
    const p = cso(99),
      mails = () => s.feed.filter((f) => f.from === `${p.name}, CSO`);
    p.sick = 3;
    execWeek(s);
    expect(mails()).toHaveLength(0);
    p.sick = 0;
    s.day++;
    execWeek(s);
    expect(mails()).toHaveLength(0);
    toMonday();
    execWeek(s);
    expect(mails()).toHaveLength(1);
    expect(mails()[0].choices).toBeUndefined();
    s.day += 7;
    execWeek(s);
    expect(mails()).toHaveLength(1);
    for (const x of s.products) x.users = 300; // the market isn't full any more: something else matters most
    s.day += 7;
    execWeek(s);
    expect(mails()).toHaveLength(2);
  });
});

describe("[#374] goals that pull in opposite directions", () => {
  const goal = (id: string, kind: string, who: string, pid?: string) =>
    ({ id, kind, who, pid, seat: "CPO", base: 0, target: 1, dir: 1, title: id, why: "" }) as never;
  it("the strategist says which they would keep, and the recommended plan follows; you can still pick both", () => {
    const p = cso(99),
      pid = s.products[0].id;
    const setUp = (bugs: number) => {
      s.products[0].bugs = bugs;
      s.exec = {
        q: "2010 Q1",
        day: s.day,
        props: [goal("a", "bugs", p.id, pid), goal("b", "features", p.id, pid)],
        picked: [],
        held: false,
        hist: [],
      };
      return progress(s).clashes;
    };
    expect(setUp(80)).toMatchObject([{ a: "a", b: "b", pick: "a" }]);
    expect(agenda(s).recommended).not.toContain("b");
    expect(setUp(1)).toMatchObject([{ pick: "b" }]);
    expect(act(s, { t: "execPick", ids: ["a", "b"] })).toBe("");
    expect(s.exec!.picked).toEqual(["a", "b"]);
    s.people = s.people.filter((x) => x !== p);
    expect(progress(s).clashes).toEqual([]);
  });
  it("saves first when money is short, spends when there is plenty", () => {
    const p = cso(99);
    const pick = (cash: number) => {
      s.cash = cash;
      s.exec = {
        q: "2010 Q1",
        day: s.day,
        props: [goal("save", "profit", p.id), goal("grow", "heads", p.id)],
        picked: [],
        held: false,
        hist: [],
      };
      return progress(s).clashes[0].pick;
    };
    for (const x of s.products) x.mrr = 0;
    expect(pick(3000)).toBe("save");
    expect(pick(50_000_000)).toBe("grow");
  });
});
