// [#315] Office shortage card on Company → Offices, translated and actionable.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { setLang } from "../i18n";
import { Offices } from "./screens/Offices";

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
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;
const SK: Sk = [60, 60, 60, 60];

function setup(seed = 315): GameState {
  const s = newGame(seed, "mad", "DeskCo", 2012);
  s.savings += 2000;
  registerNow(s, "DeskCo", "llc");
  s.cash = 2_000_000;
  s.monthly = Array.from({ length: 3 }, () => ({
    label: "M",
    rev: 500_000,
    cost: 300_000,
    books: { rev: {}, exp: {}, fin: 0, capex: 0 } as never,
    heads: 5,
    cash: s.cash,
    savings: 0,
    mrr: 400_000,
    debt: 0,
    day: s.day,
  }));
  s.offices = [
    {
      id: "tiny",
      city: "mad",
      kind: "office",
      name: "Tiny office",
      m2: 20,
      desks: 1,
      cond: 70,
      own: false,
      rent: 500,
      value: 0,
      deposit: 0,
      since: 0,
      loan: null,
    },
  ];
  s.hq = "tiny";
  const p = makePerson(s, { name: "Ana Employee", cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend", 3000);
  Object.assign(p, { mode: "onsite", office: "tiny" });
  s.people.push(p);
  s.people.find((x) => x.founder)!.office = "tiny";
  s.officeMarket = [
    {
      id: "buy-1",
      city: "mad",
      kind: "office",
      area: "Chamberí",
      name: "80 m² office, Chamberí",
      m2: 80,
      desks: 8,
      cond: 80,
      rent: 1600,
      price: 180_000,
      expires: s.day + 30,
    },
  ];
  return s;
}
const hire = (s: GameState, role: RoleId) => {
  const p = makePerson(s, { name: `P ${role}`, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, role, 4000);
  Object.assign(p, { track: "mgr", level: 5, lead: 90 });
  s.people.push(p);
  return p;
};
afterEach(() => setLang("en"));

describe("[#315] office advice card", () => {
  it("shows the shortage, recommendation and buy button on the Office page", () => {
    const s = setup();
    hire(s, "recruiter");
    hire(s, "accountant");
    const html = renderToStaticMarkup(createElement(Offices, { s, go: () => {} } as never));
    for (const text of [
      "data-office-advice",
      "Office space is running short",
      "Head of People",
      "CFO",
      "What to buy now",
      "80 m² office, Chamberí",
      "Buy for the team",
      "For your team to use, not as an investment.",
      "See office listings",
    ])
      expect(html, text).toContain(text);
    setLang("es");
    const es = renderToStaticMarkup(createElement(Offices, { s, go: () => {} } as never));
    expect(es).toContain("Se está quedando poco espacio de oficina");
    expect(es).toContain("Comprar para el equipo");
  });
});
