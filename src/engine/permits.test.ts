// [#18] Work permits: EU free movement by real dates, transitional periods, future accessions, and the hire/move flows.
import { act, briefTick, genApp, makePerson, newGame, registerNow, reply, tick } from "../testPlay";
import { describe, expect, it } from "vitest";
import { serialize, deserialize, type GameState } from "./index";
import { accession, freeToWork, inEea, permitRoutes, type PermitRoute } from "./permits";
import { moveOffer } from "./relocation";
import { CANDIDATES, routesOf } from "./data/permits";
import { DOCS } from "./docs";
import { setLang, tr } from "../i18n/core";
import { say } from "../i18n/messages";

function company(s: GameState, cash = 900000) {
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = cash;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
}
const at = (s: GameState, y: number) => {
  s.day = Math.round((Date.UTC(y, 0, 1) - new Date(s.start).getTime()) / 864e5);
};

describe("[#18] who may work where", () => {
  const s = newGame(7);
  it("follows the EU's real membership and free-movement dates", () => {
    expect(freeToWork(s, "FR", "ES", 19900101)).toBe(false); // Spain joined in 1986; workers free from 1992
    expect(freeToWork(s, "FR", "ES", 19960101)).toBe(true);
    expect(freeToWork(s, "NO", "SE", 19700101)).toBe(true); // Nordic passport union
    expect(freeToWork(s, "IE", "GB", 20250101)).toBe(true); // Common Travel Area
    expect(inEea(s, "PL", 20030101)).toBe(false);
    expect(inEea(s, "PL", 20040501)).toBe(true);
  });
  it("applies each member's transitional period to the 2004, 2007 and 2013 enlargements", () => {
    expect(freeToWork(s, "PL", "GB", 20040601)).toBe(true);
    expect(freeToWork(s, "PL", "ES", 20050601)).toBe(false);
    expect(freeToWork(s, "PL", "ES", 20060601)).toBe(true);
    expect(freeToWork(s, "PL", "DE", 20100101)).toBe(false);
    expect(freeToWork(s, "PL", "DE", 20110601)).toBe(true);
    expect(freeToWork(s, "RO", "ES", 20100101)).toBe(true);
    expect(freeToWork(s, "RO", "ES", 20120101)).toBe(false); // Spain re-imposed permits for Romanians 2011–2013
    expect(freeToWork(s, "BG", "ES", 20120101)).toBe(true);
    expect(freeToWork(s, "HR", "DE", 20140101)).toBe(false);
    expect(freeToWork(s, "HR", "DE", 20160101)).toBe(true);
  });
  it("ends free movement with the UK in 2021 and opens Switzerland in steps", () => {
    expect(freeToWork(s, "ES", "GB", 20201201)).toBe(true);
    expect(freeToWork(s, "ES", "GB", 20210201)).toBe(false);
    expect(freeToWork(s, "GB", "ES", 20210201)).toBe(false);
    expect(freeToWork(s, "DE", "CH", 20000101)).toBe(false);
    expect(freeToWork(s, "DE", "CH", 20080101)).toBe(true);
    expect(freeToWork(s, "PL", "CH", 20080101)).toBe(false);
  });
  it("future accessions come after 2026, differ by game, never include Russia, and repeat for the same seed", () => {
    expect(accession(s, "RU")).toBeNull();
    expect(CANDIDATES.some(([c]) => c === "RU")).toBe(false);
    const dates = (seed: number) => CANDIDATES.map(([c]) => accession(newGame(seed), c));
    for (const d of dates(7)) if (d != null) expect(d).toBeGreaterThan(20270000);
    expect(dates(7)).toEqual(dates(7));
    expect(dates(7)).not.toEqual(dates(8));
    // once a new member joins, its workers are free in Spain after 2 years and in Germany after 7
    const acc = accession(s, "ME")!;
    expect(freeToWork(s, "ME", "ES", acc - 1)).toBe(false);
    expect(freeToWork(s, "ES", "ME", acc)).toBe(true);
    expect(freeToWork(s, "ME", "ES", acc + 10000)).toBe(false);
    expect(freeToWork(s, "ME", "ES", acc + 20000)).toBe(true);
    expect(freeToWork(s, "ME", "DE", acc + 50000)).toBe(false);
    expect(freeToWork(s, "ME", "DE", acc + 70000)).toBe(true);
  });
  it("picks the best route open that year and tests salary and job", () => {
    const best = (dest: string, y: number, salary: number, role = "backend") => {
      const cost = (r: PermitRoute) => r.refuse * 365 + r.days;
      const [r] = permitRoutes(s, { cc: "IN", role, salary }, dest, y).sort((a, b) => cost(a) - cost(b));
      return { ...r, id: routesOf(dest, inEea(s, dest)).find((x) => x.name === r.name)?.id };
    };
    expect(best("ES", 2005, 3000).id).toBe("national");
    expect(best("ES", 2014, 3500).id).toBe("hqp"); // Ley 14/2013, above the Blue Card line
    expect(best("ES", 2014, 1500).id).toBe("national");
    expect(best("DE", 2001, 2500).id).toBe("greencard");
    expect(best("DE", 2001, 2500, "sales").id).toBe("national");
    expect(best("US", 2023, 6000).id).toBe("h1b");
    expect(best("US", 2023, 6000).refuse).toBeCloseTo(0.71, 2); // 2024 lottery
    // the Blue Card asks for €48,400 a year in Germany in 2015, and less where pay is lower
    const blue = (dest: string, year: number) => {
      const all = permitRoutes(s, { cc: "IN", role: "sales", salary: year / 12 }, dest, 2015);
      return all.some((r) => r.name === "EU Blue Card");
    };
    expect(blue("DE", 48_500)).toBe(true);
    expect(blue("DE", 48_300)).toBe(false);
    expect(blue("ES", 48_300)).toBe(true);
  });
  it("has an Engine entry with its references", () => {
    const d = DOCS.find((x) => x.id === "permits")!;
    expect(d.ref).toMatch(/2009\/50\/EC/);
    expect(d.ref).toMatch(/14\/2013/);
  });
});

describe("[#18] hires and moves wait for their permit", () => {
  it("an on-site hire from outside the EU joins when the permit is granted; the fee is paid up front", () => {
    const s = newGame(31, "bcn", undefined, 2005);
    company(s);
    at(s, 2005);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[s.jobs.length - 1],
      a = genApp(s, j);
    a.cc = "IN";
    a.name = "Ravi Kumar";
    j.apps.push(a);
    expect(reply(s, a, "onsite", 4000).permit).not.toBeNull();
    expect(reply(s, a, "remote", 4000).permit).toBeNull();
    const n = s.people.length,
      cash = s.cash;
    let msg = "";
    for (let i = 0; i < 20 && !s.permits?.length; i++) msg = act(s, { t: "hire", job: j.id, app: a.id, salary: 9000 }) || msg;
    expect(s.permits).toHaveLength(1);
    expect(msg).toMatch(/need a/);
    expect(s.people.length).toBe(n);
    expect(cash - s.cash).toBeGreaterThanOrEqual(190);
    const pm = s.permits![0];
    pm.refuse = 0;
    while (s.day < pm.ready) tick(s);
    expect(s.permits).toHaveLength(0);
    expect(s.people.some((p) => p.name === "Ravi Kumar")).toBe(true);
  });
  it("a refused permit means they don't join, and the news says why", () => {
    const s = newGame(32, "bcn", undefined, 2005);
    company(s);
    at(s, 2005);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[s.jobs.length - 1],
      a = genApp(s, j);
    a.cc = "BR";
    a.name = "Ana Souza";
    j.apps.push(a);
    for (let i = 0; i < 20 && !s.permits?.length; i++) act(s, { t: "hire", job: j.id, app: a.id, salary: 9000 });
    const pm = s.permits![0];
    pm.refuse = 1;
    while (s.day < pm.ready) tick(s);
    expect(s.people.some((p) => p.name === "Ana Souza")).toBe(false);
    expect(s.feed.some((f) => /refused/.test(f.title))).toBe(true);
  });
  it("[#376] a delegated hire who waits for a permit isn't announced as hired", () => {
    const s = newGame(37);
    company(s);
    s.offices[0].desks = 1000;
    const all = Array.from({ length: 80 }, (_, i) => {
      const id = `j${i}`,
        a = {
          ...genApp(s, {
            id,
            role: "backend",
            lvl: 2,
            sal: 9000,
            remote: "onsite",
            lang: "",
            chan: "board",
            team: "t0",
            posted: 1,
            apps: [],
          }),
        };
      // they had already named a number
      const app = { ...a, id: `a${i}`, name: `Li Wei${i}`, cc: "CN", ask: 1000, counter: 1200 };
      const brief = { minSk: 0, maxSal: 9000, day: s.day, by: "f1" };
      return {
        id,
        role: "backend" as const,
        lvl: 2,
        sal: 9000,
        remote: "onsite" as const,
        lang: "",
        chan: "board",
        team: "t0",
        posted: 1,
        apps: [app],
        brief,
      };
    });
    s.jobs = all;
    s.people.push({
      ...makePerson(s, { name: "Boss", cc: "ES", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "recruiter", 3000),
      id: "f1",
    });
    while (s.day % 7 !== 1) s.day++;
    briefTick(s);
    expect(s.permits?.length).toBeGreaterThan(0);
    for (const p of s.permits!) expect(s.feed.some((f) => f.title.endsWith(`hired ${p.name}`))).toBe(false);
  });
  it("EU citizens and remote hires join at once", () => {
    const s = newGame(33, "bcn", undefined, 2005);
    company(s);
    at(s, 2005);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const j = s.jobs[s.jobs.length - 1],
      a = genApp(s, j);
    a.cc = "FR";
    a.name = "Luc Martin";
    j.apps.push(a);
    for (let i = 0; i < 20 && !s.people.some((p) => p.name === "Luc Martin"); i++)
      act(s, { t: "hire", job: j.id, app: a.id, salary: 9000 });
    expect(s.permits ?? []).toHaveLength(0);
    expect(s.people.some((p) => p.name === "Luc Martin")).toBe(true);
  });
  it("an employee moving abroad needs a permit only across a border, and moves when it's granted", () => {
    const s = newGame(34, "bcn", undefined, 2018);
    company(s);
    at(s, 2018);
    const p = makePerson(s, { name: "Wei Chen", cc: "CN", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 4000);
    p.hired = s.day - 400;
    s.people.push(p);
    s.teams[0].members.push(p.id);
    p.office = s.offices[0].id;
    s.entities = [...(s.entities ?? []), { cc: "DE", kind: "sub", opened: s.day - 100, ready: s.day - 1 }];
    const o = { ...s.offices[0], id: "oBer", city: "ber", name: "Berlin loft", sublet: undefined };
    s.offices.push(o);
    s.offices.push({ ...s.offices[0], id: "oMad", city: "mad", name: "Madrid" });
    expect(moveOffer(s, p.id, "oMad").permit).toBeNull(); // already works in Spain
    // their own employee for over a year: an intra-corporate transfer
    expect(JSON.stringify(moveOffer(s, p.id, o.id, 4000).permit)).toContain(routesOf("DE", true).find((r) => r.id === "ict")!.name);
    let msg = "";
    for (let i = 0; i < 30 && !s.permits?.length; i++) {
      p.relocAsk = undefined;
      p.relocNo = undefined;
      msg = act(s, { t: "relocate", id: p.id, office: o.id, salary: 9000 });
    }
    expect(msg).toMatch(/need a/);
    expect(p.office).toBe(s.offices[0].id);
    expect(act(s, { t: "relocate", id: p.id, office: o.id, salary: 9000 })).toMatch(/already waiting/);
    const pm = s.permits![0];
    pm.refuse = 0;
    while (s.day < pm.ready) tick(s);
    expect(p.office).toBe("oBer");
    expect(p.city).toBe("ber");
  });
  it("a pending relocation reserves its desk, so the next offer can't overbook the office", () => {
    const s = newGame(36, "bcn", undefined, 2018);
    company(s);
    at(s, 2018);
    s.entities = [...(s.entities ?? []), { cc: "DE", kind: "sub", opened: s.day - 100, ready: s.day - 1 }];
    const o = { ...s.offices[0], id: "oBer", city: "ber", name: "Berlin loft", desks: 1, sublet: undefined };
    s.offices.push(o);
    const mk = (name: string) => {
      const p = makePerson(s, { name, cc: "CN", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 4000);
      p.hired = s.day - 400;
      p.office = s.offices[0].id;
      s.people.push(p);
      s.teams[0].members.push(p.id);
      return p;
    };
    const p1 = mk("Wei Chen"),
      p2 = mk("Li Wei");
    let msg = "";
    for (let i = 0; i < 30 && !s.permits?.length; i++) {
      p1.relocAsk = undefined;
      p1.relocNo = undefined;
      msg = act(s, { t: "relocate", id: p1.id, office: o.id, salary: 9000 });
    }
    expect(msg).toMatch(/need a/);
    expect(s.permits).toHaveLength(1);
    expect(act(s, { t: "relocate", id: p2.id, office: o.id, salary: 9000 })).toMatch(/full/);
    expect(s.permits).toHaveLength(1);
  });
  it("a relocation that finds its office full waits for a desk and offers alternatives", () => {
    const s = newGame(37, "bcn", undefined, 2018);
    company(s);
    at(s, 2018);
    s.entities = [...(s.entities ?? []), { cc: "DE", kind: "sub", opened: s.day - 100, ready: s.day - 1 }];
    const old = s.offices[0].id;
    const o = { ...s.offices[0], id: "oBer", city: "ber", name: "Berlin loft", desks: 1, sublet: undefined, since: 0 };
    const alt = { ...s.offices[0], id: "oBer2", city: "ber", name: "Berlin annex", desks: 1, sublet: undefined, since: 0 };
    s.offices.push(o, alt);
    const p = makePerson(s, { name: "Wei Chen", cc: "CN", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 4000);
    p.hired = s.day - 400;
    p.office = old;
    s.people.push(p);
    s.teams[0].members.push(p.id);
    let msg = "";
    for (let i = 0; i < 30 && !s.permits?.length; i++) {
      p.relocAsk = undefined;
      p.relocNo = undefined;
      msg = act(s, { t: "relocate", id: p.id, office: o.id, salary: 9000 });
    }
    expect(msg).toMatch(/need a/);
    const pm = s.permits![0];
    pm.refuse = 0;
    const q = makePerson(s, { name: "Li Wei", cc: "CN", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 4000);
    q.office = o.id;
    s.people.push(q);
    while (s.day < pm.ready) tick(s);
    expect(s.relocHolds).toHaveLength(1);
    expect(p.office).toBe(old);
    expect(s.feed.some((f) => f.choices && !f.done && f.title.includes("No desk free"))).toBe(true);
    expect(p.mode).not.toBe("remote");
    const h = s.relocHolds![0];
    expect(act(s, { t: "relocHold", id: h.id, op: "office", office: alt.id })).toMatch(/moves to/);
    expect(p.office).toBe(alt.id);
    expect(s.relocHolds ?? []).toHaveLength(0);
  });
  it("a held relocation moves into a new office opened in the same city", () => {
    const s = newGame(38, "bcn", undefined, 2018);
    company(s);
    at(s, 2018);
    s.entities = [...(s.entities ?? []), { cc: "DE", kind: "sub", opened: s.day - 100, ready: s.day - 1 }];
    const old = s.offices[0].id;
    const o = { ...s.offices[0], id: "oBer", city: "ber", name: "Berlin loft", desks: 1, sublet: undefined, since: 0 };
    s.offices.push(o);
    const p = makePerson(s, { name: "Wei Chen", cc: "CN", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 4000);
    p.hired = s.day - 400;
    p.office = old;
    s.people.push(p);
    s.teams[0].members.push(p.id);
    for (let i = 0; i < 30 && !s.permits?.length; i++) {
      p.relocAsk = undefined;
      p.relocNo = undefined;
      act(s, { t: "relocate", id: p.id, office: o.id, salary: 9000 });
    }
    const pm = s.permits![0];
    pm.refuse = 0;
    const q = makePerson(s, { name: "Li Wei", cc: "CN", sk: [60, 40, 40, 60], techs: [], trait: "Calm" }, "backend", 4000);
    q.office = o.id;
    s.people.push(q);
    while (s.day < pm.ready) tick(s);
    expect(s.relocHolds).toHaveLength(1);
    const fresh = { ...s.offices[0], id: "oBer3", city: "ber", name: "Berlin new", desks: 1, sublet: undefined, since: s.day };
    s.offices.push(fresh);
    tick(s);
    expect(p.office).toBe("oBer3");
    expect(s.relocHolds ?? []).toHaveLength(0);
  });
  it("old saves without a permits list still load and tick", () => {
    const s = newGame(35);
    company(s);
    const raw = JSON.parse(serialize(s));
    delete raw.permits;
    const t = deserialize(JSON.stringify(raw));
    expect(() => {
      for (let i = 0; i < 5; i++) tick(t);
    }).not.toThrow();
  });
  it("route names and the permit line are translated", () => {
    const s = newGame(36, "bcn", undefined, 2005);
    company(s);
    act(s, { t: "postJob", role: "backend", lvl: 1, sal: 3000, remote: "onsite", lang: "", chan: "board", team: "t0" });
    const a = genApp(s, s.jobs[0]);
    a.cc = "IN";
    const line = reply(s, a, "onsite", 3000).permit!;
    setLang("es");
    try {
      expect(tr("EU Blue Card")).toBe("Tarjeta azul UE");
      expect(say(line)).toMatch(/^Necesita permiso de trabajo en España: Autorización de residencia/);
    } finally {
      setLang("en");
    }
  });
});
