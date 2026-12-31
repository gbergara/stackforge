// [#173] Engine entries are dynamic data: their labels, formulas and references must be covered by translations.
import { newGame } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DOCS } from "../engine/docs";
import { usedKeys } from "../../scripts/i18n-keys";
import { LOCALE_DATA, setLang } from "../i18n/core";
import { splitRefs } from "./refs";
import { Engine } from "./screens/Engine";

const docKeys = (d: (typeof DOCS)[number]) => [
  d.grp,
  d.name,
  d.drives,
  d.f,
  ...d.p.flatMap(([k, v]) => [k, ...(typeof v === "string" ? [v] : [])]),
  ...splitRefs(d.ref),
  ...(d.links ?? []).map(([l]) => l),
];

afterEach(() => setLang("en"));

describe("[#173] Engine translations", () => {
  it("registers every dynamic Engine entry for the locale check", () => {
    const keys = usedKeys();
    for (const d of DOCS) for (const k of docKeys(d)) expect(keys.has(k), k).toBe(true);
  });

  it("translates every Engine entry in Spanish", () => {
    const es = LOCALE_DATA.es as Record<string, unknown>;
    const missing = DOCS.flatMap((d) => docKeys(d)).filter((k) => typeof es[k] !== "string" || !(es[k] as string).trim());
    expect([...new Set(missing)].slice(0, 20), `${missing.length} missing`).toEqual([]);
  });

  it("renders Engine names and descriptions in Spanish", () => {
    const es = LOCALE_DATA.es as Record<string, string>;
    const d = DOCS.find((x) => es[x.name] && es[x.name] !== x.name && x.grp === DOCS[0].grp)!;
    setLang("es");
    try {
      const html = renderToStaticMarkup(createElement(Engine, { s: newGame(7), go: () => {} }));
      expect(html).toContain(es[d.name]);
      expect(html).toContain(es[d.drives]);
    } finally {
      setLang("en");
    }
  });
});
