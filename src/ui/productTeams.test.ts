import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../engine";
import { createProduct } from "../engine/products";
import { ProductTeams } from "./screens/ProductTeams";

it("[#237] shows planned time independently of unique active members", () => {
  const s = newGame(7);
  const t = s.teams[0];
  const p = createProduct(s, {
    name: "Test",
    cat: "website",
    model: "sub",
    features: [],
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
  });
  const target = { kind: "product" as const, id: p.id };
  const render = () => renderToStaticMarkup(createElement(ProductTeams, { s, products: [p] }));
  act(s, { t: "teamMode", team: t.id, manual: true });
  act(s, {
    t: "setAlloc",
    team: t.id,
    alloc: [
      { target, share: 1 },
      { target: { kind: "bizdev" }, share: 3 },
    ],
  });
  expect(render()).toContain("25%");
  expect(render()).toContain("Active today · 0 of 1");
  s.people[0].activities = Array(2).fill({ target, label: "Thing", share: 0.1 });
  expect(render()).toContain("Active today · 1 of 1");
  act(s, { t: "setAlloc", team: t.id, alloc: [] });
  expect(render()).toContain("No team assigned");
});
