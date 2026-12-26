// [#298] Hiring preferences by country: UI card, preferred defaults and Spanish labels.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { act, newGame, type Office } from "../engine";
import { registerNow } from "../engine/incorporation";
import { defaultHireOffice, hiringPrefs } from "../engine/offices";
import { setLang } from "../i18n";
import { JobForm, Team } from "./screens/Team";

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

function office(id: string, city: string, extra: Partial<Office> = {}): Office {
  return {
    id,
    city,
    kind: "office",
    name: `Office ${id}`,
    m2: 120,
    desks: 10,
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
function setup(seed = 298) {
  const s = newGame(seed, "mad", "PrefCo", 2012);
  s.savings += 2000;
  registerNow(s, "PrefCo", "llc");
  s.cash = 200_000;
  act(s, { t: "bank" });
  const bcn = office("of-bcn", "bcn"),
    ber = office("of-ber", "ber");
  s.offices = [bcn, ber];
  s.hq = bcn.id;
  return { s, bcn, ber };
}
afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("[#298] hiring-country preferences UI", () => {
  it("shows the hiring countries card with prefer/avoid controls", () => {
    const { s } = setup();
    act(s, { t: "hiringPref", cc: "ES", pref: "avoid" });
    act(s, { t: "hiringPref", cc: "DE", pref: "prefer" });
    mem.set("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    mem.delete("sf.deep.team");
    expect(html).toContain("Hiring countries");
    expect(html).toContain("Hiring preference for Spain");
    expect(html).toContain("Hiring preference for Germany");
    expect(html).toMatch(/Hiring preference for Germany[\s\S]*?aria-pressed="true">Prefer/);
    expect(html).toMatch(/Hiring preference for Spain[\s\S]*?aria-pressed="true">Avoid/);
    expect(hiringPrefs(s)).toEqual({ prefer: ["DE"], avoid: ["ES"] });
  });

  it("defaults the job form to a preferred office with room", () => {
    const { s, ber } = setup(299);
    act(s, { t: "hiringPref", cc: "DE", pref: "prefer" });
    expect(defaultHireOffice(s, "hybrid")).toBe(ber.id);
    const html = renderToStaticMarkup(createElement(JobForm, { s, close: () => {} }));
    expect(html).toContain('value="of-ber" selected=""');
  });

  it("renders the card in Spanish", () => {
    const { s } = setup(300);
    setLang("es");
    mem.set("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    for (const text of ["Países de contratación", "Preferir", "Evitar"]) expect(html, text).toContain(text);
  });
});
