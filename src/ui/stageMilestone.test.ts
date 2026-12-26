// [#264] Size-stage milestone hero in the all-hands, with accessible structure and Spanish translations.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState } from "../engine";
import { registerNow } from "../engine/incorporation";
import { setLang } from "../i18n";
import { AllHands } from "./screens/AllHands";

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

function setup(): GameState {
  const s = newGame(264, "mad", "MilestoneCo", 2012);
  s.savings += 2000;
  registerNow(s, "MilestoneCo", "llc");
  s.cash = 500_000;
  s.day = 330;
  s.teams[0].name = "Core";
  s.stageHistory = [
    {
      day: 330,
      from: 2,
      to: 3,
      heads: 51,
      rev: 120_000,
      users: 500,
      mrr: 10_000,
      countries: 1,
      value: 1_500_000,
      rank: 4200,
    },
  ];
  return s;
}
afterEach(() => setLang("en"));

describe("[#264] stage milestone all-hands hero", () => {
  it("renders a labelled milestone hero with timeline, metrics, leadership note, teams and ranking link", () => {
    const s = setup();
    const html = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} } as never));
    for (const text of [
      "ahstage",
      "Company milestone: Scale-up to Mid-size company",
      "Scale-up → Mid-size company",
      "Milestone timeline",
      "Leadership note:",
      "Teams and people who got us here",
      "Core",
      "See ranking path",
      "51 people",
    ])
      expect(html, text).toContain(text);
    // Old saves with no history still render the ordinary all-hands.
    const old = setup();
    delete old.stageHistory;
    const plain = renderToStaticMarkup(createElement(AllHands, { s: old, go: () => {} } as never));
    expect(plain).not.toContain("ahstage");
    expect(plain).toContain("Between all-hands");
    setLang("es");
    const es = renderToStaticMarkup(createElement(AllHands, { s, go: () => {} } as never));
    expect(es).toContain("Hito de la empresa: Scale-up a Mediana empresa");
    expect(es).toContain("Cronología de hitos");
    expect(es).toContain("Ver camino en la clasificación");
  });
});
