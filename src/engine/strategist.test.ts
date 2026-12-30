// [#374] The strategic advisor is a person: three ways to get one, and their skill decides what you see.
import { act } from "../testPlay";
import { beforeEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize } from "./index";
import { advisorReport } from "./advisor";
import { executor, hasExecTeam, isCLevel, proposals, seatOf } from "./exec";
import { makePerson } from "./hiring";
import { registerNow } from "./incorporation";
import { createProduct } from "./products";
import { hardness, homeArea, isPlain, review, REVIEWS, reviewFee, seeChance, seenReport, strategist } from "./strategist";
import type { GameState, Person, RoleId, Sk } from "./types";
import { postJob } from "./hiring";

let s: GameState;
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
const ids = () => seenReport(s).findings.map((f) => f.id);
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
    s.products.push(p);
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
  it("hard problems need a good strategist", () => {
    const hard = hardness({ id: "portfolio-ceiling", severity: "warn" });
    expect(seeChance(45, hard)).toBeLessThan(0.05);
    expect(seeChance(90, hard)).toBeGreaterThan(0.8);
  });
});

describe("[#374] three ways to get one", () => {
  it("buys a review: paid once, good for three months, better firms cost more", () => {
    s.cash = 1000;
    expect(act(s, { t: "buyReview", kind: "top" })).toContain("You need");
    expect(review(s)).toBeUndefined();
    s.cash = 5_000_000;
    const fees = REVIEWS.map((k) => reviewFee(s, k));
    expect(fees[0]).toBeLessThan(fees[1]);
    expect(fees[1]).toBeLessThan(fees[2]);
    const cash = s.cash;
    expect(act(s, { t: "buyReview", kind: "top" })).toBe("");
    expect(s.cash).toBe(cash - fees[2]);
    expect(s.feed.some((f) => f.title === "The strategy review is ready")).toBe(true);
    const found = review(s)!.ids;
    expect(found.length).toBeGreaterThan(0);
    expect(ids()).toEqual(expect.arrayContaining(found));
    s = deserialize(serialize(s));
    expect(review(s)!.ids).toEqual(found);
    s.day += 91;
    expect(review(s)).toBeUndefined();
  });
  it("a small company can afford the cheapest one", () => {
    s = newGame(3, "mad", "Tiny", 1998);
    s.savings += 3000;
    registerNow(s, "Tiny", "llc");
    expect(reviewFee(s, REVIEWS[0])).toBeLessThan(1000);
  });
  it("promotes a leader to a C-level job, who knows the company, and gives the old job back", () => {
    const dev = hire("backend"),
      boss = hire("backend", { track: "mgr", level: 5, sk: [80, 40, 70, 80] });
    s.teams[0].members.push(boss.id);
    expect(act(s, { t: "appointCso", id: dev.id })).toContain("manager or above");
    const pay = boss.salary;
    expect(act(s, { t: "appointCso", id: boss.id })).toBe("");
    expect(strategist(s)).toBe(boss);
    expect(isCLevel(boss)).toBe(true);
    expect(seatOf(boss)).toBe("CSO");
    expect(hasExecTeam(s)).toBe(true);
    expect(boss.salary).toBeGreaterThan(pay);
    expect(s.teams.every((t) => !t.members.includes(boss.id))).toBe(true);
    expect(homeArea(s, boss)).toBe("tech");
    const other = hire("sales", { track: "mgr", level: 5 });
    expect(act(s, { t: "appointCso", id: other.id })).toContain("already have a CSO");
    expect(act(s, { t: "returnCso" })).toContain("old job");
    expect([boss.role, boss.level, boss.track]).toEqual(["backend", 5, "mgr"]);
    expect(strategist(s)).toBeNull();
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
  it("an advisor goal from before stays and refreshes with its own steps, and the change is explained once", () => {
    const p = cso(99);
    s.exec = { q: "2010 Q1", day: s.day, props: [], picked: [], held: true, hist: [] };
    act(s, { t: "advisorAdopt" });
    s.people = s.people.filter((x) => x !== p);
    const raw = JSON.parse(serialize(s));
    delete raw.mig.cso;
    s = deserialize(JSON.stringify(raw));
    const told = () => s.feed.filter((f) => f.title === "Strategic advice now comes from a person").length;
    expect(told()).toBe(1);
    s = deserialize(serialize(s));
    expect(told()).toBe(1);
    const goal = s.exec!.props.find((o) => o.kind === "advisor")!,
      keys = goal.steps!.map((x) => x.key);
    expect(keys.length).toBeGreaterThan(0);
    act(s, { t: "advisorAdopt" });
    expect(s.exec!.props.find((o) => o.kind === "advisor")!.steps!.map((x) => x.key)).toEqual(expect.arrayContaining(keys));
  });
});
