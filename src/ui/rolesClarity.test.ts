// [#274] Product manager and UX/UI designer are separate roles, groups and explanations in Team → Roles and Hiring.
import { newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { GameState } from "../engine";
import { ROLES, roleOf } from "../engine/data/people";
import { ROLE_OPTIONS } from "../engine/hiring";
import { roleMatrix } from "../engine/roleMatrix";
import { setLang } from "../i18n";
import { Roles } from "./screens/Roles";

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

function setup(seed = 274): GameState {
  return newGame(seed, "mad", "RolesCo", 2012);
}
afterEach(() => setLang("en"));

describe("[#274] Product vs Design roles", () => {
  it("keeps one clear department per role and no duplicate title", () => {
    const pm = roleOf("pm"),
      designer = roleOf("designer");
    expect(pm.d).toBe("product");
    expect(pm.l).toBe("Product manager");
    expect(designer.d).toBe("design");
    expect(designer.l).toBe("UX/UI designer");
    expect(designer.l).not.toMatch(/Product/);
    expect(designer.tasks).toContain("Design");
    const titles = ROLES.map((r) => r.l);
    expect(new Set(titles).size).toBe(titles.length);
    const productRoles = ROLE_OPTIONS.filter((r) => r.d === "product").map((r) => r.l);
    const designRoles = ROLE_OPTIONS.filter((r) => r.d === "design").map((r) => r.l);
    expect(productRoles).toEqual(["Product manager"]);
    expect(designRoles).toEqual(["UX/UI designer"]);
    const matrix = roleMatrix(setup(), 2012);
    expect(matrix.find((r) => r.id === "designer")?.d).toBe("design");
    expect(matrix.find((r) => r.id === "pm")?.d).toBe("product");
  });

  it("explains the value and career ladder of both roles on Team → Roles, in English and Spanish", () => {
    const s = setup();
    let html = renderToStaticMarkup(createElement(Roles, { s }));
    for (const text of [
      "Product manager",
      "UX/UI designer",
      "Owns discovery and the product roadmap: decides what is worth building and in what order",
      "UX/UI design: designs features and interfaces (layout, flows, visual quality) and takes the Design tasks of products",
      "Design",
      "Product",
    ])
      expect(html, text).toContain(text);
    expect(html).not.toMatch(/Product designer/);
    expect(html).not.toContain("Product and design");
    setLang("es");
    html = renderToStaticMarkup(createElement(Roles, { s }));
    expect(html).toContain("UX/UI designer");
    expect(html).toContain("Diseño UX/UI: diseña funciones e interfaces");
  });
});
