// [#319] Opening Company → Offices (including the deep link) starts in the List view, not Cards.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState } from "../engine";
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
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "#company?company=offices" } as Location;

function setup(): GameState {
  const s = newGame(319, "mad", "ListCo", 2012);
  s.savings += 2000;
  registerNow(s, "ListCo", "llc");
  s.cash = 100_000;
  s.offices = [0, 1].map((i) => ({
    id: `of-${i}`,
    city: "mad",
    kind: "office" as const,
    name: `Office ${i}`,
    m2: 100,
    desks: 8,
    cond: 70,
    own: false,
    rent: 1500,
    value: 0,
    deposit: 0,
    since: 0,
    loan: null,
  }));
  s.hq = "of-0";
  return s;
}
afterEach(() => setLang("en"));

describe("[#319] Offices default view", () => {
  it("defaults to List even with several offices, and keeps Cards selectable", () => {
    const s = setup();
    const html = renderToStaticMarkup(createElement(Offices, { s } as never));
    expect(html).toContain("Your offices (2)");
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>List<\/button>/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Cards<\/button>/);
    expect(html).toContain('class="table"');
  });
});
