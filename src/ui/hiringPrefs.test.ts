// [#298] Hiring preferences by country: UI card, preferred defaults and Spanish labels.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type Office, type Person } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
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

  it("shows recruiting capacity advice with a Hire a recruiter action when hiring is stretched", () => {
    const { s } = setup(301);
    const rec = makePerson(
      s,
      { name: "Rita Recruiter", cc: "ES", sk: [30, 30, 60, 70], techs: ["PHP"], trait: "Calm" },
      "recruiter",
      3000,
    ) as Person;
    s.people.push(rec);
    const team = s.teams[0]?.id ?? "";
    for (let i = 0; i < 4; i++)
      s.jobs.push({
        id: `rj${i}`,
        role: "backend",
        lvl: 1,
        sal: 3000,
        remote: "remote",
        lang: "",
        chan: "board",
        team,
        posted: s.day,
        apps: [],
      } as never);
    mem.set("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    expect(html).toContain("Recruiting capacity");
    expect(html).toContain("4 open positions");
    expect(html).toContain("1 recruiter");
    expect(html).toContain("Stretched");
    expect(html).toContain("Hire a recruiter");
    setLang("es");
    mem.set("sf.deep.team", "hiring");
    const es = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    for (const text of ["Capacidad de contratación", "Al límite", "Contratar a un reclutador"]) expect(es, text).toContain(text);
  });

  it("renders the card in Spanish", () => {
    const { s } = setup(300);
    setLang("es");
    mem.set("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    for (const text of ["Países de contratación", "Preferir", "Evitar"]) expect(html, text).toContain(text);
  });
});
