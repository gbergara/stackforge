// Findings from Stability run 4, seed 1: same-name teams shared a payroll line, the bank opened again and again,
// a tiny stake showed 0.00%, and the mentoring message glued English pieces.
import { describe, expect, it } from "vitest";
import { act, newGame, tick } from "./index";
import { upgrade } from "./state";
import { uniqueTeamNames } from "./teamNames";
import { ownPct } from "./core";
import { setMentor } from "./people";
import { execTaken, inboundTick } from "./hiring";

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
  it("one CEO: nobody writes in for it, and a second one can't be posted or hired", () => {
    const s = company();
    for (let d = 0; d < 3000; d++) {
      s.day++;
      inboundTick(s);
      s.inbound = s.inbound.filter((a) =>
        a.role !== "ceo" && a.role !== "coo" ? a.exp > s.day : (expect(a.role).not.toMatch(/^c[eo]o$/), false),
      );
    }
    s.company!.form = "llc"; // a company that can hire
    s.bank = true;
    s.cash = 1e6;
    s.people.push({ ...s.people[0], id: "pC", founder: false, role: "ceo", name: "Isabel Álvarez" } as never);
    expect(execTaken(s, "ceo")).toContain("Isabel");
    expect(execTaken(s, "coo")).toBe("");
    expect(execTaken(s, "dev")).toBe("");
    s.inbound.push({ ...(s.inbound[0] ?? {}), id: "in1", role: "ceo", exp: s.day + 9 } as never);
    expect(act(s, { t: "hireInbound", id: "in1", team: s.teams[0].id, mode: "remote" } as never)).toContain("already have a CEO");
  });
});
