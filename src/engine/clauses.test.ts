// [#19] Contract clauses: template → new hires → poaching, offers, departures, IP claims.
import { act, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { registerNow } from "./incorporation";
import { newGame, serialize, deserialize, type GameState } from "./index";
import { makePerson, genApp, acceptP } from "./hiring";
import { ncCost, ncShield, template } from "./clauses";
import { poachHazard } from "./poach";
import { depart } from "./people";
import { DOCS } from "./docs";

function company(s: GameState, cash = 900000) {
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = cash;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
}
const staff = (s: GameState, extra = {}) => {
  const p = makePerson(s, { name: `P${s.people.length} Test`, cc: "ES", sk: [80, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 2000);
  Object.assign(p, { hired: s.day - 400, office: s.offices[0].id, ...extra });
  s.people.push(p);
  s.teams[0].members.push(p.id);
  return p;
};

describe("[#19] contract clauses", () => {
  it("the template is capped by the law where you're based and only new hires sign it", () => {
    const s = newGame(51, "bcn", undefined, 2005);
    company(s);
    const old = staff(s);
    expect(act(s, { t: "setClauses", nc: 60, ip: true, conf: true })).toMatch(/24-month non-compete/);
    expect(template(s)).toEqual({ nc: 24, ip: true, conf: true });
    expect(old.clauses).toBeUndefined();
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[s.jobs.length - 1],
      a = genApp(s, j);
    a.cc = "ES";
    a.name = "Nueva Persona";
    j.apps.push(a);
    for (let i = 0; i < 20 && !s.people.some((p) => p.name === "Nueva Persona"); i++)
      act(s, { t: "hire", job: j.id, app: a.id, salary: 9000 });
    expect(s.people.find((p) => p.name === "Nueva Persona")!.clauses).toEqual({ nc: 24, ip: true, conf: true });
  });
  it("a non-compete cuts poaching, puts candidates off, and costs its legal pay when they leave", () => {
    const s = newGame(52, "bcn", undefined, 2005);
    company(s);
    const a = staff(s, { salary: 1200 }),
      b = staff(s, { salary: 1200, clauses: { nc: 12, ip: true, conf: true } });
    expect(ncShield(s, b)).toBeLessThan(1);
    expect(poachHazard(s, b)).toBeLessThan(poachHazard(s, a) + 1e-9);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const c = genApp(s, s.jobs[0]),
      p0 = acceptP(s, c, c.ask * 0.95, "onsite");
    act(s, { t: "setClauses", nc: 12, ip: false, conf: false });
    expect(acceptP(s, c, c.ask * 0.95, "onsite")).toBeLessThan(p0);
    expect(ncCost(s, b)).toBe(Math.round(1200 * 0.4 * 12)); // Spain: 40% of pay for each month
    const cash = s.cash;
    depart(s, b.id, "resigned");
    expect(cash - s.cash).toBe(ncCost(s, { ...b }));
    expect(s.feed.some((f) => /Non-compete/.test(typeof f.title === "string" ? f.title : (f.titleMsg?.key ?? "")))).toBe(true);
  });
  it("a contractor leaving without an IP assignment may claim the code; you settle or go to court", () => {
    const s = newGame(53, "bcn", undefined, 2005);
    company(s);
    s.people[0].gear = { ...s.people[0].gear!, pc: "beige" }; // nobody builds without a computer
    act(s, {
      t: "newProduct",
      name: "Thing",
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
      team: "t0",
    });
    expect(s.products).toHaveLength(1);
    let claimed = false;
    for (let i = 0; i < 40 && !claimed; i++) {
      const k = staff(s, { eng: "contractor", salary: 3000 });
      depart(s, k.id, "resigned");
      claimed = s.feed.some((f) => f.choices?.some((c) => c.action.t === "ipClaim") && !f.done);
    }
    expect(claimed).toBe(true);
    const f = s.feed.find((x) => x.choices?.some((c) => c.action.t === "ipClaim") && !x.done)!;
    const pay = f.choices!.find((c) => !(c.action as { fight: boolean }).fight)!.action as { amt: number };
    const cash = s.cash;
    expect(act(s, f.choices![0].action as never)).toMatch(/signs the code over/);
    expect(cash - s.cash).toBe(pay.amt);
    expect(f.done).toBe(true);
  });
  it("has an Engine entry, and old saves without clauses load and tick", () => {
    expect(DOCS.find((d) => d.id === "clauses")!.ref).toMatch(/21\.2/);
    const s = newGame(54);
    company(s);
    staff(s);
    const raw = JSON.parse(serialize(s));
    delete raw.jobClauses;
    const t = deserialize(JSON.stringify(raw));
    expect(() => {
      for (let i = 0; i < 5; i++) tick(t);
    }).not.toThrow();
  });
});
