// [#267] Living offices: local time/sky, presence classification, per-office summary and remote grouping.
import { act } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame, type GameState, type Office, type Person, type Sk } from "./index";
import { registerNow } from "./incorporation";
import { makePerson } from "./hiring";
import { dow } from "./core";
import {
  cityOffset,
  countryOffset,
  isRemotePerson,
  livingStatus,
  officeLocalTime,
  officeSummary,
  officeSceneShape,
  offsetLocalTime,
  remoteGroups,
  scheduleWindow,
  utcLabel,
} from "./livingOffice";

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 267) {
  const s = newGame(seed, "mad", "LivingCo", 2012);
  s.savings += 2000;
  registerNow(s, "LivingCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.sched = { ...s.sched, days: "all", hours: 8 };
  s.acc = 10 / 24;
  s.offices = [office("of-hq", "mad")];
  s.hq = "of-hq";
  s.layout = "office";
  return s;
}
function office(id: string, city: string, kind: "office" | "cowork" = "office", extra: Partial<Office> = {}): Office {
  return {
    id,
    city,
    kind,
    name: `Office ${id}`,
    m2: 120,
    desks: 24,
    cond: 80,
    own: false,
    rent: 2000,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
    ...extra,
  };
}
function person(s: GameState, name: string, role = "backend", cc = "ES", extra: Partial<Person> = {}): Person {
  const p = makePerson(s, { name, cc, sk: SK, techs: ["PHP"], trait: "Calm" }, role as never, 3000);
  p.hired = s.day - 100;
  Object.assign(p, extra);
  s.people.push(p);
  return p;
}

describe("[#267] living offices engine", () => {
  it("computes local offset, clock/day shift and working hours from city longitude", () => {
    const s = setup();
    expect(cityOffset("bcn")).toBe(0);
    expect(cityOffset("ber")).toBe(1);
    expect(cityOffset("lis")).toBe(-1);
    expect(cityOffset("blr")).toBe(5);
    expect(countryOffset("DE")).toBe(1);
    expect(utcLabel(2)).toBe("UTC+2");
    expect(utcLabel(-5)).toBe("UTC−5");
    expect(scheduleWindow(6)).toEqual([9, 15]);
    expect(scheduleWindow(13)).toEqual([8, 21]);
    const late = officeLocalTime(s, "ber", 23.5);
    expect(late.offset).toBe(1);
    expect(late.hour).toBeCloseTo(0.5);
    expect(late.clock).toBe("00:30");
    expect(late.working).toBe(false);
    const morning = officeLocalTime(s, "ber", 10);
    expect(morning.clock).toBe("11:00");
    expect(morning.working).toBe(true);
    const local = offsetLocalTime(s, 2, 23.25);
    expect(local.clock).toBe("01:15");
    expect(local.working).toBe(false);
    // weekend depends on local weekday, not the company calendar day
    s.sched.days = "wk";
    s.day = 0;
    while (dow(s) !== 5) s.day++;
    const sat = officeLocalTime(s, "ber", 23.5);
    expect(dow(s)).toBe(5);
    expect(sat.weekday).toBe(6);
    expect(sat.workday).toBe(false);
    expect(sat.working).toBe(false);
  });

  it("classifies on-site, hybrid, remote, sick, holiday, notice, service, course and after-hours", () => {
    const s = setup();
    const onsite = person(s, "Ana Onsite");
    const hybrid = person(s, "Hugo Hybrid", "frontend", "ES", { mode: "hybrid" });
    const remote = person(s, "Rita Remote", "frontend", "DE", { mode: "remote" });
    const sick = person(s, "Sam Sick", "qa", "ES", { sick: 2 });
    const vac = person(s, "Vera Vacation", "pm", "ES", { vac: { from: s.day - 1, to: s.day + 2, days: 5 } });
    const notice = person(s, "Nacho Notice", "backend", "ES", { notice: s.day + 14 });
    const service = person(s, "Sergio Service", "ops", "UA", { service: s.day - 5 });
    const course = person(s, "Cora Course", "designer", "ES", { training: { kind: "conf", sk: 0, from: s.day - 1, until: s.day + 1 } });
    expect(livingStatus(s, onsite, true)).toMatchObject({ kind: "onsite", atDesk: true, tone: "good" });
    expect(livingStatus(s, hybrid, true)).toMatchObject({ kind: "hybrid", atDesk: true });
    expect(livingStatus(s, remote, true)).toMatchObject({ kind: "remote", atDesk: false, label: "Remote" });
    expect(livingStatus(s, sick, true)).toMatchObject({ kind: "sick", atDesk: false });
    expect(livingStatus(s, vac, true)).toMatchObject({ kind: "vacation", atDesk: false });
    expect(livingStatus(s, notice, true)).toMatchObject({ kind: "notice", atDesk: true });
    expect(livingStatus(s, notice, false)).toMatchObject({ kind: "notice", atDesk: false });
    expect(livingStatus(s, service, true)).toMatchObject({ kind: "service", atDesk: false });
    expect(livingStatus(s, course, true)).toMatchObject({ kind: "course", atDesk: false, label: "At a conference" });
    expect(livingStatus(s, onsite, false)).toMatchObject({ kind: "off", atDesk: false, label: "After hours" });
    expect(livingStatus(s, person(s, "Rita Sick", "backend", "ES", { mode: "remote", sick: 1 }), true).label).toBe("Remote · sick");
    expect(isRemotePerson(s, remote)).toBe(true);
    expect(isRemotePerson(s, onsite)).toBe(false);
  });

  it("summarises one office into desk crew, away people and remote staff without mixing remote into desks", () => {
    const s = setup();
    const hq = office("of-mad", "mad");
    const branch = office("of-ber", "ber", "office", { own: true });
    const cow = office("of-bcn", "bcn", "cowork");
    s.offices = [hq, branch, cow];
    s.hq = hq.id;
    const a = person(s, "A Onsite", "backend", "ES", { office: hq.id, mode: "onsite" });
    const b = person(s, "B Hybrid", "frontend", "ES", { office: hq.id, mode: "hybrid" });
    const r = person(s, "R Remote", "sales", "ES", { office: hq.id, mode: "remote" });
    const sick = person(s, "S Sick", "qa", "ES", { office: hq.id, sick: 1 });
    const notice = person(s, "N Notice", "pm", "ES", { office: hq.id, notice: s.day + 10 });
    const germany = person(s, "G Remote", "backend", "DE", { office: branch.id, mode: "remote" });
    const branchPerson = person(s, "H Berlin", "backend", "DE", { office: branch.id, mode: "onsite" });
    const sum = officeSummary(s, hq);
    expect(sum.local.working).toBe(true);
    expect(sum.localStaff.map((p) => p.id)).toEqual(["me", a.id, b.id, sick.id, notice.id]);
    expect(sum.remote.map((p) => p.id)).toEqual([r.id]);
    expect(sum.atDesk.map((x) => x.p.id).sort()).toEqual(["me", a.id, b.id, notice.id].sort());
    expect(sum.away.map((x) => x.p.id)).toEqual([sick.id]);
    expect(officeSummary(s, branch).localStaff.map((p) => p.id)).toEqual([branchPerson.id]);
    expect(officeSummary(s, branch).remote.map((p) => p.id)).toEqual([germany.id]);
    // groups by country/timezone across the company, ordered by UTC offset
    const groups = remoteGroups(s);
    expect(groups.map((g) => g.cc)).toEqual(["ES", "DE"]);
    expect(groups[0].members.map((x) => x.p.id)).toEqual([r.id]);
    expect(groups[1].members.map((x) => x.p.id)).toEqual([germany.id]);
    expect(groups[0].offset).toBe(0);
    expect(groups[1].offset).toBe(1);
    expect(officeSummary(s, hq, 23).off.map((x) => x.p).length).toBeGreaterThan(0);
  });

  it("reflects each office's m² and desk count in its scene layout", () => {
    const small = officeSceneShape({ kind: "office", m2: 80, desks: 8 });
    const sameDesksBigger = officeSceneShape({ kind: "office", m2: 240, desks: 8 });
    const moreDesks = officeSceneShape({ kind: "office", m2: 80, desks: 24 });
    const cow = officeSceneShape({ kind: "cowork", m2: 180, desks: 16 });
    expect(small.desks).toBe(8);
    expect(small.cols * small.rows).toBeGreaterThanOrEqual(8);
    expect(sameDesksBigger.gw * sameDesksBigger.gh).toBeGreaterThan(small.gw * small.gh);
    expect(moreDesks.desks).toBe(24);
    expect(moreDesks.cols * moreDesks.rows).toBeGreaterThanOrEqual(24);
    expect(moreDesks.gw * moreDesks.gh).toBeGreaterThan(small.gw * small.gh);
    expect(cow.desks).toBe(16);
    expect(cow.m2).toBe(180);
  });

  it("marks sublet desks as the tenant's and keeps them out of our seats", () => {
    const s = setup();
    const o = office("of-mad", "mad", "office", {
      desks: 12,
      sublet: { who: "Acme", desks: 4, rent: 450, until: s.day + 100, since: s.day },
    });
    s.offices = [o];
    s.hq = o.id;
    const shape = officeSceneShape(o);
    expect(shape.desks).toBe(12);
    expect(shape.subletDesks).toBe(4);
    expect(shape.ownDesks).toBe(8);
    expect(shape.tenant).toEqual({ who: "Acme", desks: 4, whole: false });
    expect(officeSummary(s, o).tenant).toEqual({ who: "Acme", desks: 4, whole: false });
    const whole = office("of-let", "mad", "office", {
      desks: 12,
      sublet: { who: "Big Tenant", desks: 12, rent: 3000, until: s.day + 300, since: s.day, whole: true },
    });
    const ws = officeSceneShape(whole);
    expect(ws.subletDesks).toBe(12);
    expect(ws.ownDesks).toBe(0);
    expect(ws.tenant).toEqual({ who: "Big Tenant", desks: 12, whole: true });
  });

  it("handles hundreds of staff cheaply and treats everyone as home-based remote when there are no offices", () => {
    const s = setup(268);
    s.offices = [];
    const founder = s.people[0];
    expect(isRemotePerson(s, founder)).toBe(false);
    const staff = Array.from({ length: 320 }, (_, i) => person(s, `Person ${i}`, "backend", i % 2 ? "ES" : "DE"));
    expect(staff.every((p) => isRemotePerson(s, p))).toBe(true);
    expect(remoteGroups(s).reduce((a, g) => a + g.members.length, 0)).toBe(320);
    const o = office("of-big", "mad", "office", { desks: 400 });
    s.offices = [o];
    s.hq = o.id;
    for (const p of staff.slice(0, 260)) p.office = o.id;
    for (const p of staff.slice(260)) {
      p.office = o.id;
      p.mode = "remote";
    }
    const sum = officeSummary(s, o);
    expect(sum.roster).toHaveLength(261);
    expect(sum.remote).toHaveLength(60);
    expect(sum.atDesk).toHaveLength(261);
  });
});
