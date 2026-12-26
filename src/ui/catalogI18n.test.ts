// [#173] Product catalogue text (categories, features, models, tech notes) is translated too.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { setLang, tr } from "../i18n/core";
import { MODEL_HOW } from "../engine/data/categories";
import { Products } from "./screens/Products";

describe("[#173] product designer catalogue in Spanish", () => {
  it("translates features, model descriptions and stack notes", () => {
    const s = newGame(4, undefined, undefined, 2012);
    s.savings += 2000;
    registerNow(s, "Testco", "llc");
    sessionStorage.removeItem("sf.prod");
    setLang("es");
    try {
      const html = renderToStaticMarkup(createElement(Products, { s, go: () => {} } as never));
      expect(html).toContain("Paneles");
      expect(html).toContain("consumidores");
      expect(html).toContain("empresas");
      expect(html).not.toContain("Dashboards");
      expect(html).not.toContain(">consumers<");
      expect(tr(MODEL_HOW.sub.how[0])).toBe("Cada usuario de pago paga el precio todos los meses (MRR).");
      expect(tr(MODEL_HOW.freemium.good)).toBe("El crecimiento más rápido de un modelo de pago; el boca a boca hace la publicidad.");
    } finally {
      setLang("en");
    }
  });
});
