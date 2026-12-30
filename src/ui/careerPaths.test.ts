// [#308] Nine-step individual contributor ladder, separate management ladder, old-save migration and Company → Career paths.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState } from "../engine";
import { BAND, JOB_NEED, LV, LV_MIN, MG, TENURE, TOP_IC, TOP_MGR, jobTitle, marketPay } from "../engine/data/people";
import { isCLevel } from "../engine/exec";
import { jobMarket, makePerson } from "../engine/hiring";
import { registerNow } from "../engine/incorporation";
import { eligible, hasNextLevel, localMarket, titleOf } from "../engine/people";
import { setLang } from "../i18n";
import { Company } from "./screens/Company";
import { CareerPaths } from "./screens/CareerPaths";
import { JobForm } from "./screens/Team";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function company(seed = 308): GameState {
  const s = newGame(seed, "mad", "LadderCo", 2012);
  s.savings += 5000;
  registerNow(s, "LadderCo", "llc");
  s.cash = 1_000_000;
  act(s, { t: "bank" });
  return s;
}
const dev = (s: GameState, name: string, lvl: number, track: "ic" | "mgr" = "ic", role: "backend" | "accountant" = "backend") => {
  const p = makePerson(s, { name, cc: "ES", sk: [99, 50, 50, 50], techs: ["PHP"], trait: "Calm", lead: 90 }, role, 5000);
  p.level = lvl;
  p.track = track;
  p.levelSince = 0;
  s.people.push(p);
  return p;
};

beforeEach(() => {
  mem.clear();
  setLang("en");
});
afterEach(() => setLang("en"));

describe("[#308] career levels", () => {
  it("has nine individual levels, unchanged management steps and monotonic pay and skill bars", () => {
    expect(LV).toEqual([
      "Junior",
      "Regular",
      "Senior",
      "Staff",
      "Senior Staff",
      "Principal",
      "Senior Principal",
      "Distinguished",
      "Fellow",
    ]);
    expect(MG).toEqual(["", "", "", "Team Lead", "Manager", "Senior Manager", "Director", "Executive"]);
    expect(TOP_IC).toBe(8);
    expect(TOP_MGR).toBe(7);
    for (const arr of [BAND, LV_MIN, JOB_NEED, TENURE]) expect(arr.length).toBeGreaterThanOrEqual(TOP_IC);
    for (let i = 1; i < LV.length; i++) {
      expect(LV_MIN[i]).toBeGreaterThan(LV_MIN[i - 1]);
      expect(BAND[i]).toBeGreaterThan(BAND[i - 1]);
    }
    // Old anchors keep their pay: old Principal was level 4, old Distinguished level 5.
    expect(marketPay(5, 1998)).toBe(6500);
    expect(marketPay(7, 1998)).toBe(9000);
    expect(marketPay(4, 1998)).toBe(5450);
    expect(marketPay(6, 1998)).toBe(7650);
    expect(marketPay(8, 1998)).toBe(11250);
    // Management pay keeps its own bands and the old Team Lead / Manager anchors.
    expect(marketPay(3, 1998, true)).toBe(4500);
    expect(marketPay(4, 1998, true)).toBe(6500);
    expect(marketPay(5, 1998, true)).toBe(7650);
    expect(marketPay(6, 1998, true)).toBe(9000);
    expect(marketPay(7, 1998, true)).toBe(11250);
    expect(jobTitle(0, 4, false, 2012)).toBe("Senior Staff engineer");
    expect(jobTitle(0, 5, false, 2012)).toBe("Principal engineer");
    expect(jobTitle(0, 6, false, 2012)).toBe("Senior Principal engineer");
    expect(jobTitle(0, 7, false, 2012)).toBe("Distinguished engineer");
    expect(jobTitle(0, 8, false, 2012)).toBe("Engineering Fellow");
  });

  it("promotes through the top IC levels, stops at Fellow, and never turns a top IC into a C-level by moving to management", () => {
    const s = company();
    const p = dev(s, "Ada Principal", 4);
    expect(eligible(p)).toBe(true);
    expect(act(s, { t: "promote", id: p.id })).toBe("");
    expect(p.level).toBe(5);
    expect(titleOf(p)).toBe("Principal Backend dev");
    expect(isCLevel(p)).toBe(false);

    p.level = 8;
    expect(titleOf(p)).toBe("Fellow Backend dev");
    expect(hasNextLevel(p)).toBe(false);
    expect(eligible(p)).toBe(false);
    act(s, { t: "promote", id: p.id });
    expect(p.level).toBe(8);

    const q = dev(s, "Grace Principal", 6);
    expect(isCLevel(q)).toBe(false);
    expect(act(s, { t: "toManagement", id: q.id })).toBe("");
    expect(q.track).toBe("mgr");
    expect(q.level).toBe(4); // Manager, not Director/C-level
    expect(isCLevel(q)).toBe(false);
  });

  it("uses management pay bands for manager market rates, job posts and local market", () => {
    const s = company();
    const back = { lvl: 4, remote: "remote" as const, role: "backend" };
    expect(jobMarket(s, { ...back, mgr: true })).toBeGreaterThan(jobMarket(s, back));
    const m = dev(s, "Mia Manager", 4, "mgr");
    expect(localMarket(s, m)).toBeGreaterThan(localMarket(s, dev(s, "Ivan Staff", 4)));
  });

  it("promotes through Manager, Senior Manager and Director into Executive, the only C-level step", () => {
    const s = company();
    const m = dev(s, "Mia Manager", 4, "mgr");
    m.lead = 100;
    const titles = [titleOf(m)];
    for (let lvl = 5; lvl <= 7; lvl++) {
      expect(eligible(m)).toBe(true);
      expect(isCLevel(m)).toBe(false);
      expect(act(s, { t: "promote", id: m.id })).toBe("");
      expect(m.level).toBe(lvl);
      titles.push(titleOf(m));
    }
    expect(titles).toEqual(["Engineering Manager", "Senior Engineering Manager", "Engineering Director", "CTO"]);
    expect(isCLevel(m)).toBe(true);
    expect(s.teams.some((t) => t.members.includes(m.id))).toBe(false);
  });

  it("remaps old six-level saves once and keeps management levels and titles intact", () => {
    const s = company();
    const oldPrincipal = dev(s, "Old Principal", 4);
    const oldDistinguished = dev(s, "Old Distinguished", 5);
    const director = dev(s, "Old Director", 5, "mgr");
    const manager = dev(s, "Old Manager", 4, "mgr");
    const raw = JSON.parse(serialize(s)) as GameState;
    if (raw.mig) delete raw.mig.levels2;
    if (raw.mig) delete raw.mig.mgmt2;
    // Simulate the old save: IC levels 4 = Principal and 5 = Distinguished; management 5 = Director/C-level.
    raw.people = raw.people.map((p) => {
      if (p.id === oldPrincipal.id) p.level = 4;
      if (p.id === oldDistinguished.id) p.level = 5;
      if (p.id === director.id) p.level = 5; // old Director / C-level
      return p;
    });
    const team = raw.teams[0].id;
    raw.jobs = [
      { id: "j4", role: "backend", lvl: 4, sal: 5000, remote: "remote", lang: "", chan: "board", team, posted: 0, apps: [] },
      { id: "j5", role: "backend", lvl: 5, sal: 7000, remote: "remote", lang: "", chan: "board", team, posted: 0, apps: [] },
      { id: "jm5", role: "accountant", lvl: 5, sal: 9000, remote: "remote", lang: "", chan: "board", team, posted: 0, apps: [], mgr: true },
    ];
    const icJobs = raw.jobs.filter((j) => !j.mgr);
    const mgrJob = raw.jobs.find((j) => j.mgr)!;
    raw.jobBoard = [
      {
        id: "op4",
        company: "Acme",
        ctype: "startup",
        role: "Software engineer",
        lvl: 4,
        salary: 5000,
        need: 80,
        expires: 9999,
        remote: false,
      },
      {
        id: "op5",
        company: "Acme",
        ctype: "startup",
        role: "Principal engineer",
        lvl: 5,
        salary: 7000,
        need: 90,
        expires: 9999,
        remote: false,
      },
    ];
    raw.applications = [{ id: "ap4", opening: raw.jobBoard[0], decide: 9999 }];
    raw.jobOffer = {
      id: "jo",
      client: "Acme",
      ctype: "startup",
      salary: 6000,
      expires: 9999,
      sideShare: 0.2,
      lvl: 4,
      role: "Software engineer",
      intern: false,
      track: 0,
    };
    raw.employment = {
      client: "Acme",
      salary: 6000,
      since: 0,
      sideShare: 0.2,
      raiseAt: 365,
      lvl: 5,
      role: "Principal engineer",
      intern: false,
      track: 0,
    };
    raw.exits = [
      {
        d: 1,
        id: "old-exit",
        name: "Old Leaver",
        role: "backend",
        level: 5,
        days: 100,
        kind: "resigned",
        pay: 5000,
        morale: 50,
        track: "ic",
        snap: { ...raw.people.find((p) => p.id === oldDistinguished.id)!, level: 4 },
      },
      {
        d: 2,
        id: "old-mgr-exit",
        name: "Old Manager",
        role: "backend",
        level: 5,
        days: 100,
        kind: "resigned",
        pay: 5000,
        morale: 50,
        track: "mgr",
      },
    ];
    raw.inbound = [
      {
        id: "in5",
        name: "Inbound Person",
        cc: "ES",
        sk: [90, 50, 50, 50],
        techs: ["PHP"],
        ask: 6000,
        trait: "Calm",
        iv: false,
        role: "backend",
        intern: false,
        exp: 9999,
        arr: 1,
        note: "",
        lvl: 5,
      },
    ];
    const up = deserialize(JSON.stringify(raw));
    const person = (id: string) => up.people.find((p) => p.id === id)!;
    expect(person(oldPrincipal.id).level).toBe(5);
    expect(titleOf(person(oldPrincipal.id))).toBe("Principal Backend dev");
    expect(person(oldDistinguished.id).level).toBe(7);
    expect(titleOf(person(oldDistinguished.id))).toBe("Distinguished Backend dev");
    expect(person(manager.id)).toMatchObject({ track: "mgr", level: 4 });
    expect(titleOf(person(manager.id))).toBe("Engineering Manager");
    expect(person(director.id)).toMatchObject({ track: "mgr", level: 7 });
    expect(titleOf(person(director.id))).toBe("CTO");
    expect(isCLevel(person(director.id))).toBe(true);
    expect(up.jobs.find((j) => !j.mgr && j.id === icJobs[0].id)!.lvl).toBe(5);
    expect(up.jobs.find((j) => !j.mgr && j.id === icJobs[1].id)!.lvl).toBe(7);
    expect(up.jobs.find((j) => j.mgr && j.id === mgrJob.id)!.lvl).toBe(7);
    expect(up.jobBoard.map((o) => o.lvl)).toEqual([5, 7]);
    expect(up.applications[0].opening.lvl).toBe(5);
    expect(up.jobOffer!.lvl).toBe(5);
    expect(up.employment!.lvl).toBe(7);
    expect(up.exits![0].level).toBe(7);
    expect(up.exits![0].snap!.level).toBe(5);
    expect(up.exits![1].level).toBe(7);
    expect(up.inbound[0].lvl).toBe(7);
    expect(up.mig?.levels2).toBe(true);
    expect(up.mig?.mgmt2).toBe(true);
    // Second load is idempotent: the migrated levels stay where they are.
    const again = deserialize(serialize(up));
    expect(again.people.find((p) => p.id === oldPrincipal.id)!.level).toBe(5);
    expect(again.people.find((p) => p.id === oldDistinguished.id)!.level).toBe(7);
    expect(again.people.find((p) => p.id === director.id)!.level).toBe(7);
  });

  it("lets you post jobs at every level and shows all nine in the job form", () => {
    const s = company();
    const msg = act(s, {
      t: "postJob",
      role: "backend",
      lvl: 8,
      sal: 14000,
      remote: "remote",
      lang: "",
      chan: "board",
      team: s.teams[0].id,
    });
    expect(msg).toContain("Job posted");
    expect(s.jobs[0].lvl).toBe(8);
    const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
    for (const l of LV) expect(html, l).toContain(l);
  });

  it("shows every level and who sits there on Company → Career paths, in English and Spanish", () => {
    const s = company();
    const p = dev(s, "Ada Principal", 5);
    mem.set("sf.deep.company", "career");
    let html = renderToStaticMarkup(createElement(Company, { s, go: () => {} } as never));
    expect(html).toContain('aria-selected="true">Career paths<');
    for (const l of LV) expect(html, l).toContain(l);
    for (const l of ["Engineering Fellow", "Distinguished engineer", "Principal engineer", "Senior Staff engineer"])
      expect(html, l).toContain(l);
    expect(html).toContain("Management ladder");
    for (const l of ["Team Lead", "Manager", "Senior Manager", "Director", "Executive"]) expect(html, l).toContain(l);
    expect(html).toContain("Senior Engineering Manager");
    expect(html).toContain("Engineering Director");
    expect(html).toContain(p.name);
    expect(html).toContain('data-career-level="8"');
    expect(html).toContain('data-career-manager="5"');

    setLang("es");
    html = renderToStaticMarkup(createElement(CareerPaths, { s }));
    expect(html).toContain("Escalera individual");
    expect(html).toContain("Escalera de gestión");
    expect(html).toContain("Habilidad mínima");
    expect(html).toContain("Fellow"); // job titles and level names stay English by design
  });
});
