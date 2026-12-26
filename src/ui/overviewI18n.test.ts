// [#312] Overview headcount follows the language like the rest of the team counters.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { makePerson } from "../engine/hiring";
import { setLang } from "../i18n";
import { Overview } from "./screens/Overview";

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

describe("[#312] Overview headcount translation", () => {
  afterEach(() => setLang("en"));
  it("renders the staff count in Spanish, not raw English", () => {
    const s = newGame(312, "mad", "CountCo", 2012);
    for (let i = s.people.length; i < 8; i++) {
      s.people.push(
        makePerson(s, { name: `P${i} Person`, cc: "ES", sk: [50, 50, 50, 50], techs: ["PHP"], trait: "Calm" }, "backend", 3000),
      );
    }
    setLang("es");
    const html = renderToStaticMarkup(createElement(Overview, { s, go: () => {} } as never));
    expect(html).toContain("<small>8 personas</small>");
    expect(html).not.toContain("<small>8 people</small>");
  });
});
