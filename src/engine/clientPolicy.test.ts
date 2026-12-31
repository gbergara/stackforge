// [#275] Client work intake policy: effective defaults, actor, action, autopick limits, max share and org assignment.
import { act, autoClientsTick, makeOffer, makePerson, newGame, registerNow } from "../testPlay";
import { describe, expect, it } from "vitest";
import type { GameState, Person, Sk } from "./index";
import { clientWork, jobQuote, jobView, teamWork } from "./clientWork";
import { say } from "../i18n/messages";
import { orgOf, orgState, type Org } from "./orgs";

const SK: Sk = [55, 55, 55, 55];
function setup(seed = 275) {
  const s = newGame(seed, "mad", "Buyer", 2012);
  s.savings += 2000;
  registerNow(s, "Buyer", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  return s;
}
function addPerson(s: GameState, role: string, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name: `P ${s.people.length}`, cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role as never,
    5000,
  );
  Object.assign(p, { office: s.hq, mode: "onsite", eng: "employee", hours: 8, ...extra });
  s.people.push(p);
  s.teams[0].members.push(p.id);
  return p;
}
const policy = (s: GameState) => clientWork(s).policy;
/** what the rules say against a job for a team */
const against = (s: GameState, o: { id: string }, team: string) => jobQuote(s, o.id, team, 1)!.against.map(say);
function clientSetup(seed = 275) {
  const s = setup(seed);
  s.teams[0].focus = "clients";
  s.teams[0].duties = ["clients"];
  addPerson(s, "fullstack");
  addPerson(s, "fullstack");
  addPerson(s, "sales", { track: "mgr", level: 7, lead: 80, sk: [50, 50, 50, 80] as Sk });
  return s;
}
function bigOffer(s: GameState, pay = 50_000, d = 20, dl = 200) {
  const o = makeOffer(s, "gig")!;
  o.need = 0;
  o.pay = pay;
  o.d = d;
  o.dl = dl;
  o.exp = s.day + 30;
  o.neg = {};
  s.offers = [o];
  return o;
}

describe("[#275] client work intake policy", () => {
  it("derives defaults from the legacy autopilot fields and saves policy changes with caller provenance", () => {
    const s = clientSetup();
    s.autoClients = { on: true, minDay: 120, maxJobs: 3, neg: { price: false } };
    let pol = policy(s);
    expect(pol.minDay).toBe(120);
    expect(pol.maxJobs).toBe(3);
    expect(pol.neg.price).toBe(false);
    expect(pol.maxShare).toBe(1);
    const vp = clientWork(s).decides!;
    expect(say(vp.role)).toBe("VP of Sales");
    expect(vp.skill).toBeGreaterThan(0);
    expect(
      act(s, {
        t: "clientPolicy",
        v: { maxShare: 0.5, minDay: 300, minDays: 15, maxDays: 80, risk: "strict", spread: "fill", neg: { price: true } },
      }),
    ).toMatch(/updated/);
    pol = policy(s);
    expect(pol.maxShare).toBe(0.5);
    expect(pol.minDay).toBe(300);
    expect(pol.minDays).toBe(15);
    expect(pol.maxDays).toBe(80);
    expect(pol.risk).toBe("strict");
    expect(pol.spread).toBe("fill");
    expect(pol.neg.price).toBe(true);
    expect(pol.neg.time).not.toBe(false);
    expect(s.clientPolicy!.setByName).toBe(vp.name);
    expect(s.clientPolicy!.setByRole).toBe("VP of Sales");
    expect(s.autoClients!.minDay).toBe(300);
    expect(s.autoClients!.maxJobs).toBe(pol.maxJobs);
  });

  it("lets the Client work organization Director tune the policy over the VP for old saves too", () => {
    const s = clientSetup(276);
    s.autoClients = undefined;
    expect(policy(s).maxJobs).toBeGreaterThan(0);
    const dir = addPerson(s, "fullstack", { track: "mgr", level: 7, lead: 90, sk: [50, 50, 50, 90] as Sk });
    const org: Org = { id: "oc", name: "Client work", duty: "clients", teams: [s.teams[0].id], scope: "all", director: dir.id };
    s.orgs = [org];
    const actor = clientWork(s).decides!;
    expect(actor.name).toBe(dir.name);
    expect(say(actor.role)).toBe("Client work director");
    act(s, { t: "clientPolicy", v: { maxJobs: 2 } });
    expect(s.clientPolicy!.setBy).toBe(dir.id);
    expect(s.clientPolicy!.setByName).toBe(dir.name);
  });

  it("blocks offers over the policy limits and surfaces the reasons, while manual acceptance stays possible", () => {
    const s = clientSetup(277);
    const team = s.teams[0];
    const o = bigOffer(s, 50_000, 20, 200);
    expect(against(s, o, team.id)).toEqual([]);
    act(s, { t: "clientPolicy", v: { minDay: 5000 } });
    let why = against(s, o, team.id);
    expect(why[0]).toMatch(/Day rate/);
    act(s, { t: "clientPolicy", v: { minDay: 0, minDays: 30 } });
    why = against(s, o, team.id);
    expect(why.some((r) => /below the minimum/.test(r))).toBe(true);
    act(s, { t: "clientPolicy", v: { minDays: 0, maxDays: 10 } });
    why = against(s, o, team.id);
    expect(why.some((r) => /above the maximum/.test(r))).toBe(true);
    act(s, { t: "clientPolicy", v: { maxDays: 60, maxJobs: 1, teams: [team.id] } });
    act(s, { t: "autoClients", v: { on: true } });
    expect(against(s, o, team.id)).toEqual([]);
    expect(act(s, { t: "takeOffer", id: o.id, team: team.id, share: 1 })).toMatch(/Contract signed/);
    expect(s.contracts).toHaveLength(1);
    const o2 = bigOffer(s, 50_000, 20, 200);
    why = against(s, o2, team.id);
    expect(why.some((r) => /already has/.test(r))).toBe(true);
  });

  it("auto-pick uses the policy teams, job size, risk and max share, and caps the committed time", () => {
    const s = clientSetup(278);
    const t = s.teams[0];
    const other = {
      ...JSON.parse(JSON.stringify(t)),
      id: "t2",
      name: "Other",
      members: [t.members[1]],
      alloc: [],
      focus: "clients" as const,
    };
    s.teams.push(other);
    act(s, { t: "autoClients", v: { on: true, minDay: 0, maxJobs: 2 } });
    bigOffer(s, 50_000, 20, 200);
    act(s, { t: "clientPolicy", v: { teams: ["t2"], maxShare: 0.5, risk: "balanced", spread: "fill" } });
    for (let i = 0; i < 5 && !s.contracts.length; i++) {
      s.day = 1 + i;
      autoClientsTick(s);
    }
    expect(s.contracts.length).toBe(1);
    expect(jobView(s, s.contracts[0].id).team).toBe("t2");
    // direct tick with a fresh setup: max share caps the contract allocation
    const s2 = clientSetup(279);
    act(s2, { t: "autoClients", v: { on: true, minDay: 0, maxJobs: 1 } });
    act(s2, { t: "clientPolicy", v: { maxShare: 0.5, risk: "balanced" } });
    bigOffer(s2, 50_000, 20, 200);
    for (let i = 0; i < 5 && !s2.contracts.length; i++) {
      s2.day = 1 + i; // weekday
      autoClientsTick(s2);
    }
    expect(s2.contracts.length).toBe(1);
    expect(jobView(s2, s2.contracts[0].id).share).toBeLessThanOrEqual(0.51);
    expect(teamWork(s2, s2.teams[0].id)!.committed).toBeLessThanOrEqual(0.51);
  });

  it("[#348] autopick max share keeps the team's split at 100% when the other work has no time", () => {
    const s = clientSetup(281);
    const t = s.teams[0];
    t.alloc = [{ target: { kind: "bizdev" }, share: 0 }];
    act(s, { t: "autoClients", v: { on: true, minDay: 0, maxJobs: 1 } });
    act(s, { t: "clientPolicy", v: { maxShare: 0.5, risk: "balanced" } });
    bigOffer(s, 50_000, 20, 200);
    for (let i = 0; i < 5 && !s.contracts.length; i++) {
      s.day = 1 + i;
      autoClientsTick(s);
    }
    expect(s.contracts).toHaveLength(1);
    expect(jobView(s, s.contracts[0].id).share).toBeCloseTo(0.5, 5);
    expect(t.alloc.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 5);
  });
  it("client organization auto-assignment only picks allowed teams", () => {
    const s = clientSetup(280);
    const t = s.teams[0];
    const t2 = {
      ...JSON.parse(JSON.stringify(t)),
      id: "t2",
      name: "Second",
      members: [t.members[1]],
      alloc: [],
      focus: "clients" as const,
    };
    s.teams.push(t2);
    act(s, { t: "autoClients", v: { on: true, minDay: 0, maxJobs: 2 } });
    bigOffer(s, 50_000, 20, 200);
    act(s, { t: "takeOffer", id: s.offers[0].id, team: t.id, share: 1 });
    act(s, { t: "clientPolicy", v: { teams: ["t2"] } });
    const org: Org = { id: "oc", name: "Client work", duty: "clients", teams: [t.id, t2.id], scope: "all" };
    s.orgs = [org];
    expect(orgOf(s, t)?.id).toBe("oc");
    const { work } = orgState(s, org.id);
    expect(work.length).toBeGreaterThan(0);
    for (const w of work) expect(w.teams).toEqual(["t2"]);
    // a normal save still loads with no policy fields
    const plain = JSON.parse(JSON.stringify(s));
    delete plain.clientPolicy;
    expect(policy(plain).maxShare).toBe(1);
  });
});
