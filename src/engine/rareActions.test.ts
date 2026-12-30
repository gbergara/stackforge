// Buttons the random player never presses: each one must do what it says, and say so in the player's language.
import { displayFeed } from "./feedText";
import { act, tick } from "../testPlay";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { askBackP } from "./boomerang";
import { KEPT } from "../i18n/kept";
import { setLang, tx } from "../i18n";
import { makePerson } from "./hiring";
import { registerNow } from "./incorporation";
import { newGame, type GameState } from "./index";
import { carsNow, carValue } from "./life";

const firm = () => {
  const s = newGame(5, "mad");
  s.savings = 80000;
  s.age0 = 30;
  registerNow(s, "Acme", "llc");
  s.cash = 200000;
  s.bank = true;
  return s;
};
const offerOf = (s: GameState) => {
  for (let i = 0; i < 90 && !s.offers.some((o) => o.net); i++) tick(s);
  return s.offers.find((o) => o.net)!;
};
const hire = (s: GameState, role: "sales" | "backend" | "recruiter", v: number) => {
  const p = makePerson(s, { name: "Ana Ruiz", cc: "ES", sk: [v, v, v, v], techs: ["PHP"], trait: "Calm" }, role, 2500);
  s.people.push(p);
  return p;
};
/** what is left in English after translating: no kept sentence still reads the same */
const english = (v: string) => tx(v) === v;

describe("actions no bot reaches", () => {
  beforeAll(() => setLang("es"));
  afterAll(() => setLang("en"));

  it("negotiating an offer: each request is made once, answered, and shown in the player's language", () => {
    const s = firm(),
      o = offerOf(s);
    for (const kind of ["t", "dep", "net"] as const) {
      const n = o.replies.length;
      act(s, { t: "negotiate", id: o.id, kind });
      expect(o.replies.length).toBe(n + 1);
      act(s, { t: "negotiate", id: o.id, kind });
      expect(o.replies.length).toBe(n + 1);
    }
    o.res = o.pay * 2;
    const pay = o.pay;
    act(s, { t: "negotiate", id: o.id, kind: "p10" });
    expect(o.pay).toBeGreaterThan(pay);
    expect(o.replies.filter(english)).toEqual([]);
  });

  it("a salesperson negotiates for you and tells you what they got", () => {
    const s = firm();
    hire(s, "sales", 80);
    const o = offerOf(s);
    o.neg = {} as typeof o.neg;
    o.res = o.pay * 1.6;
    expect(act(s, { t: "salesNegotiate", id: o.id })).toMatch(/^Negociado: /);
    expect(o.replies.filter(english)).toEqual([]);
    expect(act(s, { t: "salesNegotiate", id: o.id })).toMatch(/precio|negociar/);
  });

  it("selling the car pays its value, with a line on your statement", () => {
    const s = firm();
    s.savings = 60000;
    act(s, { t: "buyCar", id: carsNow(s)[0].id });
    for (let i = 0; i < 40; i++) tick(s);
    const v = carValue(s),
      had = s.savings;
    act(s, { t: "sellCar" });
    expect(s.car).toBeNull();
    expect(s.savings).toBeCloseTo(had + v, 0);
    expect(s.ptx.at(-1)).toMatchObject({ note: "Car sale" });
    expect(act(s, { t: "sellCar" })).toBe("");
  });

  it("passing on an applicant, briefing the recruiter, and dismissing a leaver", () => {
    const s = firm();
    act(s, {
      t: "postJob",
      role: "backend",
      lvl: 1,
      sal: 2500,
      remote: "remote",
      lang: "",
      chan: "board",
      team: s.teams[0]?.id ?? "",
    } as never);
    const j = s.jobs[0];
    expect(j).toBeDefined();
    for (let i = 0; i < 60 && j.apps.length < 2; i++) tick(s);
    expect(j.apps.length).toBeGreaterThan(1);
    const [a, ...rest] = j.apps.map((x) => x.id);
    act(s, { t: "pass", job: j.id, app: a });
    expect(j.apps.map((x) => x.id)).toEqual(rest);

    expect(act(s, { t: "briefJob", id: j.id, minSk: 60 })).toMatch(/selecci|recruiter/i);
    expect(j.brief).toBeUndefined();
    hire(s, "recruiter", 80);
    act(s, { t: "briefJob", id: j.id, minSk: 160, maxSal: 1, modes: ["remote"] });
    expect(j.brief).toMatchObject({ minSk: 100, maxSal: j.sal, modes: ["remote"] });
    act(s, { t: "briefJob", id: j.id });
    expect(j.brief).toBeUndefined();
  });

  it("asking a former employee back: a yes is an application, a no can be asked again later", () => {
    const s = firm(),
      p = hire(s, "backend", 60);
    for (let i = 0; i < 5; i++) tick(s);
    act(s, { t: "letGo", id: p.id } as never);
    for (let i = 0; i < 200 && !s.exits?.some((e) => e.id === p.id); i++) tick(s);
    const e = s.exits!.find((x) => x.id === p.id)!;
    e.kind = "quit" as typeof e.kind;
    expect(askBackP(s, e)).toBeGreaterThan(0);
    act(s, { t: "dismissExit", id: `${e.id}@${e.d}` });
    expect(e.replaced).toBe(true);
    const inbound = s.inbound.length;
    act(s, { t: "askBack", id: e.id });
    if (s.inbound.length === inbound) {
      expect(act(s, { t: "askBack", id: e.id })).toMatch(/meses/);
      expect(s.feed.some((f) => /gusto/.test(displayFeed(f).text))).toBe(true);
    } else expect(s.inbound.at(-1)!.name).toBe(p.name);
  });

  it("every kept sentence pattern has a translation", () =>
    expect(KEPT.filter((k) => /[a-z]{4}/.test(k.replace(/\{\{\w+\}\}/g, "")) && english(k)).slice(0, 5)).toEqual([]));
});
