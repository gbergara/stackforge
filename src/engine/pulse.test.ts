// [#248] Year-round company pulse: rolling milestones, summary mail and morale-neutral celebration data.
import { act, pulseTick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type RoleId, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { createProduct } from "./products";
import { companyPulse, pulseSummary } from "./pulse";
import { dateOf } from "./core";
import { joinedTitle, titleOf } from "./people";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 248) {
  const s = newGame(seed, "mad", "PulseCo", 2012);
  s.savings += 2000;
  registerNow(s, "PulseCo", "llc");
  s.cash = 200_000;
  act(s, { t: "bank" });
  s.day += 365 * 2;
  return s;
}
function person(s: GameState, role: RoleId, extra: Partial<{ hired: number; log: unknown[] }> = {}) {
  const p = makePerson(s, { name: `P ${s.people.length}`, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, role, 3000);
  Object.assign(p, { hours: 8, office: s.hq, mode: "onsite", ...extra });
  s.people.push(p);
  return p;
}
describe("[#248] company pulse and celebration hub", () => {
  it("collects hires, promotions, anniversaries, launches, funding, medals, client wins and events", () => {
    const s = setup();
    const p = person(s, "backend", { hired: s.day - 4, log: [{ d: s.day - 2, k: "promo", t: "Promoted to Senior", sal: 4000 }] as never });
    const older = person(s, "backend", { hired: s.day - 365 * 3, log: [] as never });
    // exactly 3-year anniversary in the window
    older.hired = s.day - 365 * 3;
    const prod = createProduct(s, {
      name: "PulseProd",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    });
    prod.stage = "live";
    prod.launchDay = s.day - 3;
    s.rounds = [{ k: "seed", l: "Seed", day: s.day - 5, inv: 100_000, pre: 400_000, by: "Fund" }] as never;
    s.qStars = { "2013 Q4": [{ id: p.id, name: p.name, role: "backend", group: "Engineering", pct: 0.99, peers: 5 }] } as never;
    s.gigHist = [
      {
        title: "Site",
        client: "Acme",
        pay: 8000,
        penalty: 0,
        late: false,
        day: s.day - 1,
        team: "t0",
        kind: "project",
        ctype: "shop",
        big: false,
        took: 10,
        pd: 20,
        auto: false,
      },
    ] as never;
    s.events = [{ id: "e1", day: s.day - 1, k: "party", n: 4, cost: 360, who: [] }] as never;
    s.teams[0].members.push(p.id, older.id);
    s.orgs = [{ id: "org1", name: "Engineering", duty: "build", teams: [s.teams[0].id], scope: "all" }];
    const items = companyPulse(s, 30);
    const join = items.find((x) => x.kind === "join" && x.personId === p.id)!;
    expect(join.detail).toContain(joinedTitle(p));
    expect(join.detail).toContain("Founding team (Engineering)");
    expect(join.detail).toContain("welcome to the team");
    const anniv = items.find((x) => x.kind === "tenure" && x.personId === older.id)!;
    expect(anniv.detail).toContain(titleOf(older));
    expect(anniv.detail).toContain("Founding team (Engineering)");
    expect(anniv.detail).not.toMatch(/(^|· )backend( ·|$)/);
    const kinds = new Set(items.map((x) => x.kind));
    for (const k of ["join", "promotion", "tenure", "launch", "funding", "medal", "client", "event"])
      expect(kinds.has(k as never), k).toBe(true);
    const sum = pulseSummary(s, 30);
    expect(sum.items.length).toBeGreaterThanOrEqual(8);
    expect(sum.headline).toMatch(/joined|launch|client/);
  });
  it("sends one monthly pulse mail on the 1st only when there is something to celebrate", () => {
    const s = setup(249);
    while (dateOf(s).getDate() !== 1) s.day++;
    pulseTick(s);
    expect(s.feed.filter((f) => /Monthly company pulse/.test(f.title))).toHaveLength(0);
    const next = setup(250);
    while (dateOf(next).getDate() !== 1) next.day++;
    const p = person(next, "backend", { hired: next.day - 1 });
    p.hired = next.day - 1;
    pulseTick(next);
    const mails = next.feed.filter((f) => /Monthly company pulse/.test(f.title));
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(p.name);
    pulseTick(next);
    expect(next.feed.filter((f) => /Monthly company pulse/.test(f.title))).toHaveLength(1);
  });
});
