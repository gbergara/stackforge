// Findings from Stability run 4, seed 1: same-name teams shared a payroll line, the bank opened again and again,
// a tiny stake showed 0.00%, and the mentoring message glued English pieces.
import { act, tick, setMentor, inboundTick, employmentMonth } from "../testPlay";
import { describe, expect, it } from "vitest";
import { newGame } from "./index";
import { upgrade } from "./state";
import { uniqueTeamNames } from "./teamNames";
import { ownPct } from "./core";

import { execTaken, genApp } from "./hiring";
import { topRole } from "./data/people";
import { CITIES } from "./data/offices";
import { localBank } from "./banks";
import { proposeBudget } from "./budget";
import { BANKS } from "./data/banks";

const company = (city = "mad") => {
  const s = newGame(1, city);
  s.age0 = 25;
  s.savings = 1e6;
  act(s, { t: "register", name: "Testco", form: "sole" });
  expect(s.company).toBeTruthy();
  return s;
};

describe("Stability run 4 findings", () => {
  it("two teams never share a name, so each keeps its own payroll line", () => {
    const s = company();
    s.teams.push({ ...s.teams[0], id: "tA", name: "Finance", members: [] }, { ...s.teams[0], id: "tB", name: "finance", members: [] });
    uniqueTeamNames(s);
    const names = s.teams.map((t) => t.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(s.teams.find((t) => t.id === "tB")!.name).toBe("finance 2");
    // an older save with duplicates is fixed on load, and a day later still unique
    const raw = JSON.parse(JSON.stringify(s));
    raw.teams[raw.teams.length - 1].name = "Finance";
    const u = upgrade(raw);
    expect(new Set(u.teams.map((t) => t.name.toLowerCase())).size).toBe(u.teams.length);
    tick(u);
    expect(new Set(u.teams.map((t) => t.name.toLowerCase())).size).toBe(u.teams.length);
  });
  it("opening the bank account a second time says it's already open", () => {
    const s = company();
    s.bank = false;
    expect(act(s, { t: "bank" } as never)).toContain("opened");
    expect(act(s, { t: "bank" } as never)).toBe("The business already has a bank account.");
  });
  it("a positive stake never shows as 0%", () => {
    expect(ownPct(0.002)).toBe("<0.01");
    expect(ownPct(0)).toBe("0.00");
    expect(ownPct(3.456)).toBe("3.46");
    expect(ownPct(68.47)).toBe("68.5");
  });
  it("the mentoring message names who learns and whose time it takes", () => {
    const s = company();
    const [a, b] = [s.people[0], { ...s.people[0], id: "pB", founder: false, name: "José Pérez", mentor: undefined }];
    s.people.push(b as never);
    const m = { ...s.people[0], id: "pM", founder: false, name: "Aline Costa", sk: [99, 99, 99, 99] };
    s.people.push(m as never);
    b.sk = [10, 10, 10, 10] as never;
    const msg = setMentor(s, "pB", "pM");
    expect(msg).toBe("Aline now mentors José. José learns 60% faster; mentoring takes 10% of Aline's time.");
    expect(a).toBeTruthy();
  });
  it("[#379] people who write in are moving to your city, not always to Barcelona", () => {
    const s = company("krk"),
      notes = new Set<string>();
    s.company!.form = "llc"; // nobody writes in to a sole trader
    for (let d = 0; d < 3000; d++) {
      s.day++;
      inboundTick(s);
      for (const a of s.inbound.splice(0)) notes.add(a.note);
    }
    expect(notes).toContain("Moving to Kraków soon.");
    expect(notes).not.toContain("Moving to Barcelona soon.");
  });
  it("[#382] a high-street bank kept after moving to Spain has a Spanish name", () => {
    const bank = BANKS.find((b) => b.id === "local")!;
    expect(localBank(bank, "ES").n).toBe("Banca Litoral");
    expect(localBank(bank, "KE").n).not.toBe(bank.n);
  });
  it("[#383] the proposed budget pays each person outside a team once", () => {
    const s = company();
    const hire = (id: string, role: string, salary: number) =>
      s.people.push({
        ...s.people[0],
        id,
        founder: false,
        role,
        track: role === "ceo" ? "mgr" : "ic",
        level: role === "ceo" ? 8 : 4,
        salary,
        hired: s.day,
      } as never);
    const lines = () => proposeBudget(s)?.lines ?? {};
    hire("pStaff", "accountant", 2_000);
    const alone = lines().unassigned;
    expect(alone).toBeGreaterThan(0);
    hire("pCeo", "ceo", 9_000);
    expect(lines().unassigned).toBe(alone); // the CEO is on the leadership line, and only there
    expect(lines().leadership).toBeGreaterThan(alone);
    expect(lines().leadership).toBeLessThan(alone * 6);
  });
  it("[#380] a subsidiary is never announced in a country where none can be opened", () => {
    const s = company();
    s.day = 365 * 27 + 200; // summer 2023: Russia is under sanctions
    s.cash = 1e7;
    s.people.push({
      ...s.people[0],
      id: "pR",
      founder: false,
      name: "Olga Petrova",
      mode: "onsite",
      office: "oR",
      eng: "employee",
    } as never);
    s.offices.push({
      ...{ id: "oR", name: "Moscow office", kind: "office", city: CITIES.find((c) => c.cc === "RU")!.id },
      ...{ m2: 60, desks: 6, cond: 80, own: false, rent: 500, value: 0, deposit: 0, since: 0, loan: null },
    });
    s.entities = [{ cc: "ES", kind: "hq", opened: 1, ready: 1 }];
    s.feed = [];
    for (let m = 0; m < 3; m++) {
      s.day += 30;
      employmentMonth(s);
    }
    expect(s.feed.filter((f) => f.titleMsg?.key === "Registered a {{v0}} subsidiary")).toEqual([]);
    expect(s.entities?.some((e) => e.cc === "RU")).toBe(false);
    expect(s.people.find((p) => p.id === "pR")!.eng).not.toBe("employee"); // no longer on a contract you can't give
  });
  it("one CEO: nobody writes in for it, and a second one can't be posted or hired", () => {
    const s = company();
    for (let d = 0; d < 3000; d++) {
      s.day++;
      inboundTick(s);
      s.inbound = s.inbound.filter((a) => (!topRole(a.role) ? a.exp > s.day : (expect(a.role).not.toMatch(/^c[eos]o$/), false)));
    }
    s.company!.form = "llc"; // a company that can hire
    s.bank = true;
    s.cash = 1e6;
    s.people.push({ ...s.people[0], id: "pC", founder: false, role: "ceo", name: "Isabel Álvarez" } as never);
    expect(execTaken(s, "ceo")).toContain("Isabel");
    expect(execTaken(s, "coo")).toBe("");
    expect(execTaken(s, "dev")).toBe("");
    s.inbound.push({
      ...genApp(s, {
        role: "backend",
        lvl: 3,
        sal: 4000,
        remote: "remote",
        lang: "",
        chan: "board",
        team: "",
        id: "j",
        posted: 0,
        apps: [],
      } as never),
      id: "in1",
      role: "ceo",
      intern: false,
      arr: s.day,
      note: "",
      exp: s.day + 9,
    } as never);
    expect(act(s, { t: "hireInbound", id: "in1", team: s.teams[0].id, mode: "remote" } as never)).toContain("already have a CEO");
  });
});
