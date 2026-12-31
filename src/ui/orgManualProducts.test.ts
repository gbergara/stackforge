// [#409] An organization's teams can keep choosing their products by hand (the default), with an org checkbox to
// switch back to the automatic split; old saves without the field default to manual too.
import { act, applyOrg, createProduct, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { type Org, manualProducts, orgState, productDuty } from "../engine/orgs";
import type { GameState } from "../engine";
import { setLang } from "../i18n";
import { Orgs } from "./screens/Orgs";
import { TeamCard } from "./screens/Team";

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

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function setup(seed: number) {
  const s = newGame(seed, "mad", "ManualCo", 2012);
  s.savings += 2000;
  registerNow(s, "ManualCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  const t = s.teams[0];
  const a = createProduct(s, { name: "Alpha", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
  const b = createProduct(s, { name: "Beta", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
  return { s, t, a, b };
}
afterEach(() => setLang("en"));

const split = (s: GameState, o: Org) => Object.fromEntries(orgState(s, o.id).work.map((w) => [(w.target as { id: string }).id, w.teams]));

describe("[#409] organizations can leave product choices to their teams", () => {
  it("defaults to manual, preserves a team's products on apply and old saves; unchecking restores the automatic split", () => {
    const { s, t, a, b } = setup(409);
    const alloc = (ids: string[]) => ids.map((id) => ({ target: { kind: "product" as const, id }, share: 1 }));
    expect(act(s, { t: "setAlloc", team: t.id, alloc: alloc([a.id]) })).toBe("");
    expect(act(s, { t: "newOrg", duty: "build" })).toBe("");
    const o = s.orgs![0];
    expect(o.manualProducts).toBe(true);
    expect(manualProducts(o)).toBe(true);
    expect(productDuty(o)).toBe(true);
    expect(act(s, { t: "orgTeam", org: o.id, team: t.id, on: true })).toBe("");
    applyOrg(s, o);
    expect(t.alloc.filter((x) => x.target.kind === "product").map((x) => (x.target as { id: string }).id)).toEqual([a.id]);
    expect(split(s, o)).toEqual({ [a.id]: [t.id] });

    // an old save without the field behaves as manual (enabled by default)
    delete o.manualProducts;
    expect(manualProducts(o)).toBe(true);
    applyOrg(s, o);
    expect(t.alloc.filter((x) => x.target.kind === "product").map((x) => (x.target as { id: string }).id)).toEqual([a.id]);

    expect(act(s, { t: "orgManual", org: o.id, manual: false })).toBe("");
    expect(o.manualProducts).toBe(false);
    expect(manualProducts(o)).toBe(false);
    expect(
      t.alloc
        .filter((x) => x.target.kind === "product")
        .map((x) => (x.target as { id: string }).id)
        .sort(),
    ).toEqual([a.id, b.id].sort());
    expect(Object.keys(split(s, o)).sort()).toEqual([a.id, b.id].sort());

    expect(act(s, { t: "orgManual", org: o.id, manual: true })).toBe("");
    expect(manualProducts(o)).toBe(true);
    expect(act(s, { t: "setAlloc", team: t.id, alloc: alloc([b.id]) })).toBe("");
    applyOrg(s, o);
    expect(t.alloc.filter((x) => x.target.kind === "product").map((x) => (x.target as { id: string }).id)).toEqual([b.id]);
  });

  it("shows the checkbox enabled by default even with no teams, hides scope until unchecked, and updates the team product picker", () => {
    const { s, t, a } = setup(410);
    expect(act(s, { t: "newOrg", duty: "build" })).toBe("");
    const o = s.orgs![0];
    const orgHtml = () => renderToStaticMarkup(createElement(Orgs, { s }));
    const manualHtml = orgHtml();
    expect(manualHtml).toContain("Choose each team&#x27;s products manually");
    expect(manualHtml).toMatch(/<input type="checkbox" checked=""/);
    expect(manualHtml).not.toContain('aria-label="What it covers"');

    act(s, { t: "orgManual", org: o.id, manual: false });
    const autoHtml = orgHtml();
    expect(autoHtml).toContain('aria-label="What it covers"');
    expect(autoHtml).not.toMatch(/<input type="checkbox" checked=""/);

    act(s, { t: "orgManual", org: o.id, manual: true });
    act(s, { t: "setAlloc", team: t.id, alloc: [{ target: { kind: "product", id: a.id }, share: 1 }] });
    act(s, { t: "orgTeam", org: o.id, team: t.id, on: true });
    const card = renderToStaticMarkup(createElement(TeamCard, { s, t }));
    expect(card).toContain("leaves this team&#x27;s products to you");
    expect(card).toMatch(/<option value="\d+">Beta<\/option>/);

    act(s, { t: "orgManual", org: o.id, manual: false });
    const autoCard = renderToStaticMarkup(createElement(TeamCard, { s, t }));
    expect(autoCard).toContain("assigns products to this team");
    expect(autoCard).not.toMatch(/<option value="\d+">Beta<\/option>/);

    setLang("es");
    expect(orgHtml()).toContain("Elegir manualmente los productos de cada equipo");
  });
});
