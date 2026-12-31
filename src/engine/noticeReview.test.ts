// [#181] When someone gives notice: list what depends on them, offer one-click cover, and surface long-overdue promotions.
import { act, tick, moraleAndCareers } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState } from "./index";
import { registerNow } from "./incorporation";
import { dateOf } from "./core";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import { noticeDecision } from "./people";
import { peopleCare } from "./hr";
import { noticeExtraChoices, noticeImpact } from "./noticeReview";
import { displayFeed } from "./feedText";
import type { Contract, Sk, Team } from "./types";

const SK: Sk = [80, 40, 40, 40];
const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };

function person(s: GameState, name: string, sk: Sk = SK, role: "backend" | "frontend" = "backend") {
  const p = makePerson(s, { name, cc: "ES", sk, techs: ["PHP"], trait: "Calm" }, role, 3000);
  p.hired = s.day - 200;
  p.level = 1;
  p.track = "ic";
  s.people.push(p);
  return p;
}

function setup(seed = 181) {
  const s = newGame(seed, "mad", "NoticeCo", 2012);
  s.savings += 2000;
  registerNow(s, "NoticeCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  const p = person(s, "Bence Balogh"),
    q = person(s, "Ada Lovelace", [90, 40, 40, 40], "backend"),
    other = person(s, "Other Person", [50, 40, 40, 40], "frontend");
  const prod = createProduct(s, { name: "Atlas", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
  prod.stage = "live";
  prod.users = 3000;
  prod.rating = 4;
  const c = {
    id: "c1",
    key: "k",
    client: "ClientCo",
    ctype: "shop",
    kind: "gig",
    title: "Shop website",
    tech: "PHP",
    big: false,
    pay: 5000,
    tasks: [{ id: "t1", kind: "Backend", tech: "PHP", total: 10, done: 5, who: [] }],
    start: s.day - 5,
    dl: 20,
    dep: 0,
    paidDep: 0,
    net: 30,
    rep: 0,
    replies: [],
    neg: {},
  } as Contract;
  s.contracts.push(c);
  s.clients["ClientCo"] = {
    name: "ClientCo",
    type: "shop",
    big: false,
    gigs: 1,
    paid: 0,
    days: 10,
    onTime: 1,
    late: 0,
    latePay: 0,
    sat: 75,
    since: s.day - 30,
    last: s.day - 10,
    lastOffer: -999,
    asked: -999,
    courted: -1,
    flex: 0.8,
  };
  // Bence is alone on a client team working on one product, and on its on-call rota.
  const team: Team = {
    id: "t9",
    name: "Client squad",
    color: "#fff",
    members: [p.id],
    alloc: [
      { target: { kind: "contract", id: c.id }, share: 0.6 },
      { target: { kind: "product", id: prod.id }, share: 0.4 },
    ],
  };
  s.teams.push(team);
  // Ada is available in another team; Other is in a team of their own too.
  const t2: Team = { id: "t10", name: "Platform", color: "#fff", members: [q.id], alloc: [] };
  const t3: Team = { id: "t11", name: "Web", color: "#fff", members: [other.id], alloc: [] };
  s.teams.push(t2, t3);
  p.activities = [
    {
      target: { kind: "product", id: prod.id },
      detail: { kind: "ops", product: prod.id },
      label: "Operations: Atlas",
      task: "Run",
      tech: "Linux",
      share: 0.4,
      output: 0.1,
    },
  ] as never;
  p.notice = s.day + 14;
  return { s, p, q, other, prod, c, team };
}

describe("[#181] notice review", () => {
  it("finds sole contracts, products with no other builder, on-call duty and a person to move in", () => {
    const { s, p, q, prod } = setup();
    const imp = noticeImpact(s, p);
    expect(imp.contracts).toHaveLength(1);
    expect(imp.contracts[0].c.id).toBe("c1");
    expect(imp.contracts[0].pct).toBe(50);
    expect(imp.contracts[0].left).toBe(15);
    expect(imp.products.map((x) => x.id)).toEqual([prod.id]);
    expect(imp.onCall.map((x) => [x.p.id, x.others])).toEqual([[prod.id, 0]]);
    expect(imp.candidate?.p.id).toBe(q.id);
    expect(imp.targetTeam?.id).toBe("t9");
  });

  it("notice message lists the dependencies and choices, and each one-click option works", () => {
    const { s, p, q, c } = setup(182);
    const f = noticeDecision(s, p);
    const text = displayFeed(f).text;
    expect(f.choices?.length).toBeGreaterThanOrEqual(6);
    expect(text).toContain("What depends on them");
    expect(text).toContain("Shop website");
    expect(text).toContain("ClientCo");
    expect(text).toContain("50% done");
    expect(text).toContain("due in 15 days");
    expect(text).toContain("Atlas");
    expect(text).toContain("only builder");
    expect(text).toContain("On call for Atlas");
    expect(text).toContain("nobody else is on the rota");
    const labels = displayFeed(f).choices?.map((x) => x.label) ?? [];
    expect(labels).toContain("Move Ada into Client squad from Platform");
    expect(labels).toContain("Post a job to replace Bence");
    expect(labels).toContain("Ask ClientCo for more time");
    expect(noticeExtraChoices(p, noticeImpact(s, p)).map((x) => x.action.t)).toEqual(
      expect.arrayContaining(["moveMember", "replaceNotice", "askExtension"]),
    );
    // ask the client for more time
    const ask = f.choices!.findIndex((x) => x.action.t === "askExtension");
    expect(act(s, { t: "resolve", feed: f.id, choice: ask })).toBeTruthy();
    expect(c.asks).toBe(1);
    expect(f.done).toBe(true);
    // moving someone in on the same notice (fresh copy because the decision closed)
    const f2 = noticeDecision(s, p);
    const move = f2.choices!.findIndex((x) => x.action.t === "moveMember");
    act(s, { t: "resolve", feed: f2.id, choice: move });
    expect(s.teams.find((t) => t.id === "t9")!.members).toContain(q.id);
    expect(s.teams.find((t) => t.id === "t10")!.members).not.toContain(q.id);
    // posting the replacement job marks them as being replaced
    const f3 = noticeDecision(s, p);
    const post = f3.choices!.findIndex((x) => x.action.t === "replaceNotice");
    expect(act(s, { t: "resolve", feed: f3.id, choice: post })).toMatch(/Job posted/);
    expect(s.jobs.some((j) => j.team === "t9" && j.role === "backend")).toBe(true);
    expect(p.replacing).toBe(true);
  });

  it("closes the notice decision as soon as the person leaves, even with cover options still open", () => {
    const { s, p } = setup(184);
    const f = noticeDecision(s, p);
    expect(f.choices?.some((c) => c.action.t === "moveMember")).toBe(true);
    p.notice = s.day + 1;
    tick(s);
    tick(s);
    expect(s.people.some((x) => x.id === p.id)).toBe(false);
    expect(f.done).toBe(true);
    expect(f.expired).toBe(true);
  });

  it("shows a long passed-over promotion in the retention report and lets them ask again in the next round", () => {
    const { s, p } = setup(183);
    p.salary = Math.round(4000);
    p.morale = 90;
    p.levelSince = s.day - 900;
    s.day += 1138;
    p.readySince = s.day - 1138;
    p.notice = undefined;
    const item = peopleCare(s).items.find((x) => x.p.id === p.id);
    expect(item).toBeTruthy();
    expect(item!.why.join(" ")).toContain("ready for promotion for 1138 days");
    expect(item!.fixes.some((f) => f.act?.t === "promote")).toBe(true);
    // next promotion round they ask again even if the earlier request was not refused or answered
    s.promoRounds = [dateOf(s).getMonth()];
    p.askedRound = -999;
    p.workDays = 100;
    p.levelSince = s.day - 900;
    const asks = () => s.feed.filter((f) => f.title === `${p.name} asks for a promotion`);
    const before = asks().length;
    moraleAndCareers(s);
    expect(asks().length).toBe(before + 1);
    // promoting resets the overdue flag
    p.sk = [95, 60, 60, 60];
    act(s, { t: "promote", id: p.id } as never);
    expect(p.level).toBe(2);
    expect(p.readySince).toBeNull();
  });
});
