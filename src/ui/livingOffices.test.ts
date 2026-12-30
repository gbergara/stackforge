// [#267] Living offices UI: office switcher, scene, roster and remote team in English and Spanish.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Office, type Person, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { gearById } from "../engine/data/gear";
import { setLang } from "../i18n";
import { LivingOffices } from "./LivingOffices";
import { Office as OfficeScene } from "./office";
import { Offices } from "./screens/Offices";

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
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

const SK: Sk = [60, 60, 60, 60];
function office(id: string, city: string, kind: "office" | "cowork" = "office", extra: Partial<Office> = {}): Office {
  return {
    id,
    city,
    kind,
    name: `Office ${id}`,
    m2: 120,
    desks: 30,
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
function person(s: GameState, name: string, role: string, cc: string, extra: Partial<Person> = {}): Person {
  const p = makePerson(s, { name, cc, sk: SK, techs: ["PHP"], trait: "Calm" }, role as never, 3000);
  p.hired = s.day - 90;
  Object.assign(p, extra);
  s.people.push(p);
  return p;
}
function setup(seed = 267) {
  const s = newGame(seed, "mad", "LivingCo", 2012);
  s.savings += 2000;
  registerNow(s, "LivingCo", "llc");
  s.cash = 200_000;
  act(s, { t: "bank" });
  s.sched = { ...s.sched, days: "all", hours: 8 };
  s.acc = 10 / 24;
  const mad = office("of-mad", "mad");
  const ber = office("of-ber", "ber", "office", { leaseTo: s.day + 200 });
  const cow = office("of-bcn", "bcn", "cowork");
  s.offices = [mad, ber, cow];
  s.hq = mad.id;
  const founder = s.people[0];
  founder.office = mad.id;
  s.perks = ["drip", "plants", "foosball", "library"];
  const ana = person(s, "Ana Onsite", "backend", "ES", { office: mad.id, mode: "onsite" });
  const hy = person(s, "Hugo Hybrid", "frontend", "ES", { office: mad.id, mode: "hybrid" });
  const sick = person(s, "Sam Sick", "qa", "ES", { office: mad.id, sick: 2 });
  const contractor = person(s, "Carlos Contractor", "ops", "ES", {
    office: mad.id,
    mode: "onsite",
    eng: "contractor",
  });
  person(s, "Rita Remote", "sales", "ES", { office: mad.id, mode: "remote" });
  person(s, "Greta Remote", "backend", "DE", { office: ber.id, mode: "remote" });
  person(s, "Fi Freelance", "designer", "DE", { office: ber.id, mode: "remote", eng: "freelance" });
  person(s, "Ira EOR", "support", "IN", { office: mad.id, mode: "remote", eng: "eor" });
  person(s, "Bruno Berlin", "backend", "DE", { office: ber.id, mode: "onsite" });
  return { s, mad, ber, cow, hy, sick, ana, contractor };
}
afterEach(() => setLang("en"));

describe("[#267] living offices UI", () => {
  it("renders office switcher, scene, roster and remote strip with real statuses", () => {
    const { s, mad, ana } = setup();
    const html = renderToStaticMarkup(createElement(LivingOffices, { s }));
    for (const text of [
      'data-living-office="of-mad"',
      "Living office scene",
      "Madrid",
      "HQ",
      "Local time",
      "Pause animation",
      "at desks",
      "Ana Onsite",
      "Hugo Hybrid",
      "Hybrid · shared desk",
      "Sam Sick",
      "Sick",
      "Carlos Contractor",
      "Contractor",
      "Office scenes",
      "Remote team (4)",
      "Perks in this office",
      "Drip coffee maker",
      "Office plants",
      "Foosball table",
      "Tech library",
      "Office of-ber",
      "Acquired office",
      "Coworking",
      "Open",
    ])
      expect(html, text).toContain(text);
    expect(html).toContain(`aria-pressed="true"`);
    expect(html).toContain(gearById(ana.gear.pc).name);
    // remote team is on its own tab, not repeated in every office scene
    expect(html).not.toContain("Rita Remote");
    expect(html).not.toContain("Greta Remote");
    expect(html).not.toContain("Grouped by country and timezone");
    // selecting another office is reflected via deep link/default selection (SSR fallback picks HQ)
    expect(mad.id).toBe(s.hq);
  });

  it("puts remote workers, their equipment and engagement badges on their own tab", () => {
    const { s } = setup(271);
    mem.set("sf.deep.livingoffice", "remote");
    const html = renderToStaticMarkup(createElement(LivingOffices, { s }));
    mem.delete("sf.deep.livingoffice");
    for (const text of [
      "Remote team (4)",
      "Grouped by country and timezone",
      "UTC+1",
      "Rita Remote",
      "Greta Remote",
      "Fi Freelance",
      "Ira EOR",
      "Freelancer",
      "EOR",
    ])
      expect(html, text).toContain(text);
    expect(html).not.toContain("data-living-office");
    const remote = s.people.find((p) => p.name === "Rita Remote")!;
    expect(html).toContain(gearById(remote.gear.pc).name);
  });

  it("reflects the office m²/desk count and caps the drawn desks while listing everybody", () => {
    const { s, mad } = setup(268);
    mad.desks = 12;
    mad.m2 = 110;
    for (let i = 0; i < 24; i++) person(s, `Desk ${i}`, "backend", "ES", { office: mad.id, mode: "onsite" });
    const html = renderToStaticMarkup(createElement(LivingOffices, { s }));
    expect(html).toContain("110 m² · 12 desks");
    expect(html).toContain("Showing 12 of");
    expect(html).toContain("Desk 23");
  });

  it("shows sublet desks and the tenant, and a whole let as rented out", () => {
    const { s, mad } = setup(272);
    mad.desks = 12;
    mad.m2 = 110;
    mad.sublet = { who: "Acme", desks: 4, rent: 450, until: s.day + 200, since: s.day, kind: "design studio" };
    for (let i = 0; i < 10; i++) person(s, `Seat ${i}`, "backend", "ES", { office: mad.id, mode: "onsite" });
    const html = renderToStaticMarkup(createElement(LivingOffices, { s }));
    expect(html).toContain("4 desks sublet to Acme");
    expect(html).toContain("Showing 8 of 14 at desks");
    expect(html).toContain("Acme");
    const rented = office("of-let", "lis", "office", {
      desks: 24,
      m2: 180,
      sublet: { who: "Big Tenant", desks: 24, rent: 5000, until: s.day + 400, since: s.day, whole: true },
    });
    s.offices = [rented];
    s.hq = rented.id;
    const whole = renderToStaticMarkup(createElement(LivingOffices, { s }));
    expect(whole).toContain("Let to Big Tenant · 24 desks");
    expect(whole).toContain("180 m² · 24 desks");
  });

  it("renders the Living offices tab from Company → Offices and the scene canvas label", () => {
    const { s } = setup(269);
    mem.set("sf.deep.offices", "living");
    const html = renderToStaticMarkup(createElement(Offices, { s } as never));
    mem.delete("sf.deep.offices");
    expect(html).toContain('aria-selected="true">Living offices<');
    expect(html).toContain("data-living-office");
    const scene = renderToStaticMarkup(createElement(OfficeScene, { officeId: s.hq, paused: true, label: "Living scene test" }));
    expect(scene).toContain('aria-label="Living scene test"');
    expect(scene).toContain("<canvas");
  });

  it("is translated into Spanish and keeps old saves working", () => {
    const { s } = setup(270);
    s.offices[0].sublet = { who: "Acme", desks: 6, rent: 600, until: s.day + 200, since: s.day };
    const old = deserialize(serialize(JSON.parse(JSON.stringify(s))));
    setLang("es");
    const html = renderToStaticMarkup(createElement(LivingOffices, { s: old }));
    for (const text of [
      "Escena de oficina en vivo",
      "Hora local",
      "Pausar animación",
      "Personas en esta oficina",
      "Oficina adquirida",
      "Híbrido · mesa compartida",
      "De baja",
      "Ventajas en esta oficina",
      "Contratista",
      "6 mesas subarrendadas a Acme",
    ])
      expect(html, text).toContain(text);
    mem.set("sf.deep.livingoffice", "remote");
    const remote = renderToStaticMarkup(createElement(LivingOffices, { s: old }));
    mem.delete("sf.deep.livingoffice");
    for (const text of ["Equipo remoto", "Agrupado por país y zona horaria", "Autónomo", "EOR"]) expect(remote, text).toContain(text);
  });
});
