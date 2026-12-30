// [#318] Client teams ask for headcount when their jobs/time are at the policy limit and fitting offers are waiting;
// delegated headcount posts the job like any other team's lead does.
import { act } from "../testPlay";
import { plain } from "../i18n/messages";
import { describe, expect, it } from "vitest";
import { newGame, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { makeOffer as makeClientOffer } from "./contracts";
import { delegatedAsks, teamAsks, teamNeeds } from "./leadership";
import type { Contract, Team } from "./types";

const SK: Sk = [80, 40, 40, 40];

function setup(seed = 318) {
  const s = newGame(seed, "mad", "ClientCo", 2012);
  s.savings += 2000;
  registerNow(s, "ClientCo", "llc");
  s.cash = 1_000_000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
  const team: Team = s.teams[0];
  team.name = "Client squad";
  team.focus = "clients";
  team.duties = ["clients"];
  const mk = (name: string, extra: Record<string, unknown> = {}) => {
    const p = makePerson(s, { name, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend", 4000);
    Object.assign(p, { hired: s.day - 200, ...extra });
    s.people.push(p);
    return p;
  };
  const dev = mk("Dev One"),
    lead = mk("Lead One", { track: "mgr", level: 3, lead: 80 });
  team.members = [dev.id, lead.id];
  const c = {
    id: "c1",
    key: "k",
    client: "ClientCo Client",
    ctype: "shop",
    kind: "gig",
    title: "Shop site",
    tech: "PHP",
    big: false,
    pay: 6000,
    tasks: [{ id: "t1", kind: "Backend", tech: "PHP", total: 10, done: 5, who: [] }],
    start: s.day - 5,
    dl: 60,
    dep: 0,
    paidDep: 0,
    net: 30,
    rep: 0,
    replies: [],
    neg: {},
  } as Contract;
  s.contracts.push(c);
  team.alloc = [
    { target: { kind: "contract", id: c.id }, share: 0.8 },
    { target: { kind: "bizdev" }, share: 0.2 },
  ];
  const o = makeClientOffer(s, "gig")!;
  Object.assign(o, { need: 0, pay: 5000, d: 10, dl: 120, exp: s.day + 30, neg: {}, mix: { Backend: 1 }, tech: "PHP" });
  s.offers = [o];
  return { s, team, dev, lead, contract: c, offer: o };
}

describe("[#318] Client team headcount ask", () => {
  it("asks for the role that delivers the work when jobs are at the policy limit and fitting offers wait", () => {
    const { s, team } = setup();
    act(s, { t: "clientPolicy", v: { maxJobs: 1, maxShare: 1, minDay: 0, minDays: 0, maxDays: 9999 } });
    const needs = teamNeeds(s, team);
    expect(needs.some((x) => x.role === "backend" && /active client job/.test(plain(x.why)))).toBe(true);
    expect(teamAsks(s).some((x) => x.team.id === team.id && x.role === "backend")).toBe(true);
    s.offers = [];
    expect(teamNeeds(s, team).some((x) => /active client job/.test(plain(x.why)))).toBe(false);
  });

  it("also triggers at the time cap, and posts the job when headcount is delegated", () => {
    const { s, team } = setup(319);
    act(s, { t: "clientPolicy", v: { maxJobs: 10, maxShare: 0.75, minDay: 0, minDays: 0, maxDays: 9999 } });
    expect(teamAsks(s).some((x) => x.team.id === team.id)).toBe(true);
    s.delegate.headcount = true;
    s.delegate.budget = true;
    const out = delegatedAsks(s);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("Client squad");
    expect(s.jobs.some((j) => j.team === team.id && j.role === "backend" && plain(j.src).includes("Client squad"))).toBe(true);
  });

  it("does not ask while below the limit and time cap", () => {
    const { s, team } = setup(320);
    act(s, { t: "clientPolicy", v: { maxJobs: 3, maxShare: 1, minDay: 0, minDays: 0, maxDays: 9999 } });
    expect(teamAsks(s).some((x) => x.team.id === team.id && /active client job/.test(plain(x.why)))).toBe(false);
  });
});
