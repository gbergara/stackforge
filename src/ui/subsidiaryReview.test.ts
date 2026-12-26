// [#311] CFO subsidiary review card on Company → Subsidiaries / World → Acquisitions.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type Person, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { setLang } from "../i18n";
import { Subsidiaries } from "./screens/Acquire";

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

function setup(seed = 311) {
  const s = newGame(seed, "mad", "ReviewCo", 2012);
  s.savings += 2000;
  registerNow(s, "ReviewCo", "llc");
  s.cash = 2_000_000;
  const hire = (role: RoleId, extra: Partial<Person> = {}) => {
    const p = makePerson(s, { name: `Person ${s.people.length}`, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, role, 4000);
    Object.assign(p, { hired: s.day - 200, ...extra });
    s.people.push(p);
    return p;
  };
  hire("accountant", { track: "mgr", level: 5, lead: 90 });
  hire("lawyer", { track: "mgr", level: 5, lead: 80 });
  hire("coo", { track: "mgr", level: 5, lead: 80 });
  s.subs = [
    {
      id: "sub-one",
      name: "MergeCo",
      cc: "ES",
      what: "a shop",
      rev: 300_000,
      margin: 0.2,
      heads: 10,
      products: 2,
      since: s.day - 500,
      paid: 100_000,
      g: 0.05,
    },
    {
      id: "sub-two",
      name: "SellCo",
      cc: "ES",
      what: "a shop",
      rev: 100_000,
      margin: -0.05,
      heads: 5,
      products: 1,
      since: s.day - 500,
      paid: 100_000,
      g: -0.05,
    },
  ];
  return s;
}
afterEach(() => setLang("en"));

describe("[#311] subsidiary review card", () => {
  it("renders the CFO review with reasons, actions and legal/COO notes", () => {
    const s = setup();
    const html = renderToStaticMarkup(createElement(Subsidiaries, { s, buy: true }));
    for (const text of [
      "Subsidiary portfolio review",
      "CFO",
      "MergeCo",
      "SellCo",
      "Merge in",
      "Sell",
      "Small enough to merge in",
      "Weak growth or thin margin",
      "General Counsel",
      "COO",
      "data-subsidiary-review",
    ])
      expect(html, text).toContain(text);
    setLang("es");
    const es = renderToStaticMarkup(createElement(Subsidiaries, { s, buy: true }));
    expect(es).toContain("Revisión de la cartera de filiales");
    expect(es).toContain("Fusionar");
    expect(es).toContain("Crecimiento débil o margen escaso");
  });

  it("is hidden without a finance advisor", () => {
    const s = setup(312);
    s.people = s.people.filter((p) => p.role !== "accountant");
    const html = renderToStaticMarkup(createElement(Subsidiaries, { s, buy: true }));
    expect(html).not.toContain("data-subsidiary-review");
  });
});
