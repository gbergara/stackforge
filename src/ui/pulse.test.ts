// [#248] Pulse hub UI on Company → All hands, translated and accessible.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, afterEach } from "vitest";
import { newGame, type GameState } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { setLang } from "../i18n";
import { AllHands } from "./screens/AllHands";
import { companyPulse, pulseSections } from "../engine/pulse";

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
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;

function setup(seed = 248): GameState {
  const s = newGame(seed, "mad", "PulseCo", 2012);
  s.savings += 2000;
  registerNow(s, "PulseCo", "llc");
  s.cash = 100_000;
  const p = makePerson(s, { name: "Nova Reed", cc: "ES", sk: [60, 60, 60, 60], techs: ["PHP"], trait: "Calm" }, "backend", 3000);
  Object.assign(p, { hours: 8, office: s.hq, mode: "onsite" });
  p.hired = s.day - 2;
  s.people.push(p);
  s.teams[0].members.push(p.id);
  s.orgs = [{ id: "org1", name: "Engineering", duty: "build", teams: [s.teams[0].id], scope: "all" }];
  const veteran = makePerson(s, { name: "Ada Lovelace", cc: "ES", sk: [60, 60, 60, 60], techs: ["PHP"], trait: "Calm" }, "backend", 4000);
  veteran.hired = s.day - 366;
  veteran.log = [{ d: s.day - 1, k: "promo", t: "Promoted to Senior", sal: 4000 }];
  s.people.push(veteran);
  return s;
}
afterEach(() => setLang("en"));

describe("[#248] company pulse hub", () => {
  it("shows rolling pulse cards, period toggle and milestone details", () => {
    const s = setup();
    const html = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} } as never));
    for (const text of [
      "Company pulse",
      "Between all-hands",
      "Last 30 days",
      "Last 90 days",
      "Nova Reed joined",
      "Senior Backend dev",
      "Founding team (Engineering)",
      "welcome to the team",
      "data-pulse",
    ])
      expect(html, text).toContain(text);
    setLang("es");
    const es = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} } as never));
    expect(es).toContain("Pulso de la empresa");
    expect(es).toContain("Últimos 30 días");
    expect(es).toContain("Nova Reed se ha unido");
    expect(es).toContain("Equipo fundador (Ingeniería)");
    expect(es).toContain("bienvenido al equipo");
  });

  it("groups moments into slides with sections and previous/next navigation", () => {
    const s = setup();
    expect(pulseSections(companyPulse(s, 30)).map((x) => x.kind)).toEqual(["join", "tenure", "promotion"]);
    const html = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} } as never));
    expect(html).toContain('data-pulse-slide="join"');
    expect(html).toContain("Section 1 of 3");
    expect(html).toContain("New hires");
    expect(html).toContain("Anniversaries");
    expect(html).toContain("Promotions");
    expect(html).toContain("Nova Reed joined");
    expect(html).not.toContain("Ada Lovelace was promoted");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Previous section"/);
    expect(html).toMatch(/<button[^>]*aria-label="Next section"/);
    setLang("es");
    const es = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} } as never));
    expect(es).toContain("Nuevas contrataciones");
    expect(es).toContain("Aniversarios");
    expect(es).toContain("Ascensos");
    expect(es).toContain("Sección 1 de 3");
    expect(es).toContain("Anterior");
    expect(es).toContain("Siguiente");
  });
});
