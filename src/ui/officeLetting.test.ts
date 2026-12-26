// [#299] Rented offices use sublease wording and cannot be listed while a tenant or occupant blocks it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { act, newGame, type Office } from "../engine";
import { registerNow } from "../engine/incorporation";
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
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function office(id: string, name: string, extra: Partial<Office> = {}): Office {
  return {
    id,
    city: "bcn",
    kind: "office",
    name,
    m2: 120,
    desks: 18,
    cond: 80,
    own: false,
    rent: 3000,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
    ...extra,
  };
}
function setup(seed = 299) {
  const s = newGame(seed, "mad", "LetCo", 2012);
  s.savings += 2000;
  registerNow(s, "LetCo", "llc");
  s.cash = 200_000;
  act(s, { t: "bank" });
  s.offices = [
    office("of-sub", "Stabase", {
      sublet: { who: "Acme Studio", desks: 7, rent: 1200, until: s.day + 200, since: s.day - 30 },
    }),
    office("of-own", "Owned Loft", { own: true, rent: 0, value: 100_000 }),
  ];
  s.hq = "of-sub";
  return s;
}
afterEach(() => {
  setLang("en");
  mem.clear();
});

describe("[#299] rented office subletting UI", () => {
  it("offers subletting (disabled while blocked) for a rented office, and renting out for an owned one", () => {
    const s = setup();
    const html = renderToStaticMarkup(createElement(Offices, { s } as never));
    expect(html).toContain('disabled="" title="Acme Studio sublets desks there: end that first."');
    expect(html).toMatch(/disabled=""[^>]*>Sublet it out…/);
    expect(html).toContain("Rent it out…");
    const o = s.offices.find((x) => x.id === "of-own")!;
    o.letting = { ask: 2500, since: s.day - 7 };
    const listed = renderToStaticMarkup(createElement(Offices, { s } as never));
    expect(listed).toContain("For rent at");
    o.letting = undefined;
    const rented = s.offices.find((x) => x.id === "of-sub")!;
    rented.sublet = undefined;
    rented.letting = { ask: 1500, since: s.day - 7 };
    const subLet = renderToStaticMarkup(createElement(Offices, { s } as never));
    expect(subLet).toContain("For sublease at");
  });

  it("describes a whole-office sublease accurately and translates it into Spanish", () => {
    const s = setup(300);
    const o = s.offices.find((x) => x.id === "of-sub")!;
    o.sublet = { who: "Big Tenant", desks: o.desks, rent: 3500, until: s.day + 400, since: s.day, whole: true };
    const html = renderToStaticMarkup(createElement(Offices, { s } as never));
    expect(html).toContain("Sublet to Big Tenant");
    expect(html).toContain("You still pay your rent of");
    expect(html).toContain("Break the sublease early");
    setLang("es");
    const es = renderToStaticMarkup(createElement(Offices, { s } as never));
    expect(es).toContain("Subarrendada a Big Tenant");
    expect(es).toContain("Sigues pagando tu alquiler");
  });
});
