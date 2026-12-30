import { act } from "../../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { newGame } from "../../engine";
import { setLang } from "../../i18n/core";
import { Engine } from "./Engine";

it.each(["en", "es"])("Engine is a read-only reference in %s", (language) => {
  setLang(language);
  try {
    const s = newGame(7);
    act(s, { t: "register", name: "Test", form: "sole" });
    const before = JSON.stringify(s);
    const html = renderToStaticMarkup(createElement(Engine, { s, go: () => {} }));
    expect(html).toContain(language === "es" ? "solo de consulta" : "read-only guide");
    expect(html).toContain(language === "es" ? "Fórmula y parámetros" : "Formula and inputs");
    expect(html).toContain("<details");
    expect(html).toContain("<pre>");
    expect(html).toContain('type="search"');
    expect(JSON.stringify(s)).toEqual(before);
  } finally {
    setLang("en");
  }
});
