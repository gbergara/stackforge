// [#307] Finance hires default to Finance, mismatched posts rehome, and small-department probation doesn't fire normal hires.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type Person } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { perfOf } from "../engine/people";
import { jobMarket } from "../engine/hiring";
import { delegatedProbation, rehomeJobs, teamForRole } from "../engine/leadership";
import { setLang } from "../i18n/core";
import { JobForm } from "./screens/Team";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => void mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function setup(seed = 307) {
  const s = newGame(seed, "mad", "FinCo", 2012);
  s.savings += 2000;
  registerNow(s, "FinCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.teams[0].name = "External";
  s.teams[0].duties = ["clients"];
  s.teams[0].focus = "clients";
  s.teams.push({
    id: "tm-fin",
    name: "Finance",
    color: "#a98bff",
    members: [],
    alloc: [],
    duties: ["finance"],
    scope: "all",
  });
  return s;
}
function accountant(s: GameState, name: string, rate: number, workDays = 100, extra: Partial<Person> = {}) {
  const p = makePerson(s, { name, cc: "ES", sk: [50, 50, 60, 60], techs: ["Excel"], trait: "Calm" }, "accountant", 2500);
  p.workDays = workDays;
  p.rec = { Finance: rate * workDays };
  p.hired = s.day - 80;
  Object.assign(p, extra);
  s.people.push(p);
  return p;
}

afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("[#307] Finance team keeps its people", () => {
  it("a normal new accountant is not a 0th-percentile failure beside two near-identical senior peers", () => {
    const s = setup();
    s.delegate.probation = true;
    const boss = accountant(s, "Boss Accountant", 1.4, 100, { track: "mgr", level: 4, lead: 100 });
    accountant(s, "Peer Accountant", 1.4, 100);
    const hire = accountant(s, "New Accountant", 1.04, 56);
    void boss;
    const pf = perfOf(s, hire)!;
    expect(pf.pct).toBeGreaterThan(0.08);
    expect(pf.pct).toBeLessThan(0.4);
    let gone = false;
    expect(
      delegatedProbation(s, hire, () => {
        gone = true;
        return "";
      }),
    ).toBe(true);
    expect(gone).toBe(false);
    expect(s.people).toContain(hire);
    expect(s.feed[0].title).toContain("confirmed");
  });

  it("a junior accountant is compared on their own skill scale, not failed for earning less than seniors", () => {
    const s = setup(312);
    s.delegate.probation = true;
    const senior = { sk: [85, 85, 85, 85] as [number, number, number, number] };
    accountant(s, "Boss Accountant", 1.4, 100, { ...senior, track: "mgr", level: 4, lead: 100 });
    accountant(s, "Senior Accountant", 1.4, 100, senior);
    const junior = accountant(s, "Junior Accountant", 0.67, 56, { sk: [25, 25, 25, 25] });
    let gone = false;
    delegatedProbation(s, junior, () => {
      gone = true;
      return "";
    });
    expect(gone).toBe(false);
    expect(s.people).toContain(junior);
    expect(s.feed[0].title).toContain("confirmed");
  });

  it("a genuinely far-below performer still fails probation with the evidence", () => {
    const s = setup(308);
    s.delegate.probation = true;
    accountant(s, "Boss Accountant", 1.4, 100, { track: "mgr", level: 4, lead: 100 });
    accountant(s, "Peer Accountant", 1.4, 100);
    const bad = accountant(s, "Poor Accountant", 0.5, 56);
    let gone = false;
    delegatedProbation(s, bad, () => {
      gone = true;
      return "";
    });
    expect(gone).toBe(true);
    expect(s.feed[0].title).toContain("ended Poor's probation");
    expect(s.feed[0].text).toMatch(/percentile/);
  });

  it("the job form defaults an accountant post to the Finance team, not the first team", () => {
    const s = setup(309);
    expect(teamForRole(s, "accountant")).toBe("tm-fin");
    sessionStorage.setItem("sf.jobpos", "accountant");
    const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
    expect(html).toContain('value="Finance"');
    expect(html).not.toContain('value="External"');
  });

  it("the job form prices the office it defaults to, not a full HQ", () => {
    const s = setup(311);
    const office = (id: string, city: string, desks: number) =>
      ({
        id,
        city,
        kind: "office",
        name: id,
        m2: 80,
        desks,
        cond: 60,
        own: false,
        rent: 0,
        value: 0,
        deposit: 0,
        since: 0,
        loan: null,
      }) as never;
    s.offices = [office("hq", "mad", 1), office("ky", "kiv", 8)];
    s.hq = "hq";
    s.people[0].office = "hq";
    sessionStorage.setItem("sf.jobpos", "accountant");
    const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
    const kyiv = jobMarket(s, { lvl: 1, remote: "hybrid", role: "accountant", office: "ky" });
    const madrid = jobMarket(s, { lvl: 1, remote: "hybrid", role: "accountant", office: "hq" });
    expect(kyiv).toBeLessThan(madrid);
    expect(html).toMatch(new RegExp(`id="js"[^>]*value="${kyiv}"`));
    expect(html).not.toMatch(new RegExp(`id="js"[^>]*value="${madrid}"`));
  });

  it("an accountant post sitting in the wrong team is rehomed to Finance", () => {
    const s = setup(310);
    s.jobs.push({
      id: "jw",
      role: "accountant",
      lvl: 1,
      sal: 2500,
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
      posted: s.day,
      apps: [],
      brief: { minSk: 40, maxSal: 3000, day: s.day },
    } as never);
    expect(rehomeJobs(s)).toBe(1);
    expect(s.jobs[0].team).toBe("tm-fin");
    expect(s.jobs[0].brief).toBeUndefined();
  });
});
