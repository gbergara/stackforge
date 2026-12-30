// [#276] Company M&A record, all-hands celebration and employee acquisition provenance UI.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState } from "../engine";
import { registerNow } from "../engine/incorporation";
import { dealsMonth, type Deal } from "../engine/acquisitions";
import { seedWorld } from "../engine/ranking";
import { setLang } from "../i18n";
import { MaRecord } from "./screens/MaRecord";
import { AllHands } from "./screens/AllHands";
import { Career, FormerCard, PersonCard } from "./person";
import { recordExit } from "../engine/exits";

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

function setup(seed = 276) {
  const s = newGame(seed, "mad", "Buyer", 2012);
  s.savings += 2000;
  registerNow(s, "Buyer", "llc");
  s.cash = 50_000_000;
  act(s, { t: "bank" });
  seedWorld(s);
  s.world!.deals = [];
  dealsMonth(s);
  s.day = 140;
  return s;
}
function deal(s: GameState): Deal {
  return s.world!.deals!.find((x) => x.products >= 2 && x.heads <= 40 && !x.firm) ?? s.world!.deals![0];
}
afterEach(() => setLang("en"));

describe("[#276] M&A record and celebration UI", () => {
  it("lists an integrated acquisition with products, people, rationale and timeline", () => {
    const s = setup();
    const d = deal(s);
    expect(act(s, { t: "buyCompany", id: d.id, merge: true })).toBe("");
    const html = renderToStaticMarkup(createElement(MaRecord, { s }));
    for (const text of [
      d.name,
      "Integrated into your products",
      "Strategic rationale:",
      "Products (",
      "Team and people",
      "Timeline",
      "Deal day",
      "Acquisition price",
      "Merged into Buyer",
      "Open product",
      "Came from " + d.name,
      "data-ma-record",
    ])
      expect(html, text).toContain(text);
    expect(html).toContain(d.items![0].name);
    expect(html).toContain(s.people.find((p) => p.acquired === s.day)!.name);
  });

  it("shows subsidiary and sold fates and an empty state", () => {
    const empty = setup(281);
    expect(renderToStaticMarkup(createElement(MaRecord, { s: empty }))).toContain("No acquisitions yet");
    const s = setup(277);
    const d = deal(s);
    expect(act(s, { t: "buyCompany", id: d.id })).toBe("");
    let html = renderToStaticMarkup(createElement(MaRecord, { s }));
    expect(html).toContain("Running as a subsidiary");
    expect(html).toContain("still at the subsidiary");
    expect(html).toContain(d.items![0].name);
    const sub = s.subs!.at(-1)!;
    expect(act(s, { t: "sellSub", id: sub.id })).toBe("");
    html = renderToStaticMarkup(createElement(MaRecord, { s }));
    expect(html).toContain("Sold");
    expect(html).toContain("Sold for");
    expect(html).toContain("sold with the company");
  });

  it("makes the acquisition a celebration hero in the all-hands", () => {
    const s = setup(278);
    const d = deal(s);
    expect(act(s, { t: "buyCompany", id: d.id, merge: true })).toBe("");
    const html = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} }));
    for (const text of [
      "Acquisition celebration: " + d.name,
      "Products joined",
      "Strategic rationale",
      "Leadership note:",
      "Before → after this quarter:",
      "See M&amp;A record",
      d.name + " is now part of Buyer",
    ])
      expect(html, text).toContain(text);
    expect(html).toContain(d.items![0].name);
    expect(html).toContain("Merged in ·");
  });

  it("shows acquisition provenance on the employee card and career, translated too", () => {
    const s = setup(279);
    const d = deal(s);
    expect(act(s, { t: "buyCompany", id: d.id, merge: true })).toBe("");
    const p = s.people.find((x) => x.acquired === s.day)!;
    const card = renderToStaticMarkup(createElement(PersonCard, { s, p }));
    expect(card).toContain(`Joined your company as part of the ${d.name} acquisition`);
    const career = renderToStaticMarkup(createElement(Career, { s, p }));
    expect(career).toContain(`Joined your company as part of the ${d.name} acquisition`);
    setLang("es");
    const esCard = renderToStaticMarkup(createElement(PersonCard, { s, p }));
    expect(esCard).toContain(`Te incorporaste a tu empresa con la adquisición de ${d.name}`);
    const esMa = renderToStaticMarkup(createElement(MaRecord, { s }));
    expect(esMa).toContain("Integrada en tus productos");
    expect(esMa).toContain("Motivo estratégico");
    const esAh = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} }));
    expect(esAh).toContain("Productos incorporados");
    expect(esAh).toContain("Nota de la dirección:");
  });

  it("keeps acquisition provenance on the leaver card after the person leaves", () => {
    const s = setup(280);
    const d = deal(s);
    expect(act(s, { t: "buyCompany", id: d.id, merge: true })).toBe("");
    const p = s.people.find((x) => x.acquired === s.day)!;
    recordExit(s, p, "resigned", { pay: 1 });
    s.people = s.people.filter((x) => x.id !== p.id);
    const e = s.exits!.at(-1)!;
    const html = renderToStaticMarkup(createElement(FormerCard, { s, e }));
    expect(html).toContain(`Joined your company as part of the ${d.name} acquisition`);
    expect(html).toContain("Joined your company as part of the");
  });
});
