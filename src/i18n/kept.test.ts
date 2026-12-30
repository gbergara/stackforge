// [#365] Sentences the game keeps in English are shown in the player's language, also in old saves.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../engine"; // registers the country names
import { BIG_CLIENTS, CLIENTS, GIG_KINDS, PROJECT_KINDS, gigTitles } from "../engine/data/gigs";
import { WORLD } from "../engine/data/world";
import { en, setLang, tr, tx } from "./index";
import { KEPT } from "./kept";
import { figures, phraseIn } from "./core";
import { fmtRev } from "../engine/ranking";
import { feedMsg, renderMessage } from "./messages";

describe("kept English sentences in Spanish", () => {
  beforeAll(() => setLang("es"));
  afterAll(() => setLang("en"));
  it("finds the sentence and keeps the names", () => {
    expect(tx("Books and tutorials for Ana Ruiz")).toBe("Libros y tutoriales para Ana Ruiz");
    expect(tx("Deposit (50%): Build a website for Café Nemby")).toBe("Anticipo (50 %): Crear una web para Café Nemby");
    expect(tx("Final pay from Acme (incl. 3 unused holiday days)")).toContain("3 días de vacaciones");
    expect(tx("Winding up the France subsidiary")).toBe("Cierre de la filial de Francia");
    // [#386] the size of a home is a number: "Moved to 600" isn't one
    expect(tx("Moved to 600 m² former warehouse, Bairros, Anápolis")).toBe("Se trasladó a antiguo almacén de 600 m², Bairros, Anápolis");
  });
  it("translates the texts inside a message, not the names", () => {
    expect(renderMessage(feedMsg("{{v0}} shut down", { v0: "Build" }))).toBe("Build ha cerrado");
    expect(tr("{{a}} of {{b}}", { a: "your parents' place", b: "Ana" })).toBe("casa de tus padres de Ana");
    expect(en(tx("Mortgage paid off"))).toBe("Mortgage paid off");
  });
  it("leaves Spanish and unknown texts alone", () => {
    for (const x of ["Libros y tutoriales para Ana", "The Uddin Arms", "Ana (Madrid)", "a · b", ""]) expect(tx(x)).toBe(x);
  });
  it("every job title and pattern comes out translated, with its values", () => {
    const client = `${CLIENTS[0][1]} & ${BIG_CLIENTS[0][1]}`;
    for (const k of [...GIG_KINDS, ...PROJECT_KINDS])
      for (const key of gigTitles(k)) {
        const out = tx(key.replace("{{client}}", client));
        expect(out, key).not.toBe(key.replace("{{client}}", client));
        expect(out).toContain(client);
      }
    for (const key of KEPT) {
      let i = 1;
      const v = key.replace(/\{\{\w+\}\}/g, () => `Zq${i++}`),
        out = tx(v);
      expect(out, v).not.toContain("{{");
      while (--i) expect(out, v).toContain(`Zq${i}`);
    }
  });
  it("[#387] writes Spanish amounts in text and message templates", () => {
    const flat = (x: string) => x.replaceAll("\u00a0", " ");
    expect(flat(tr("{{seats}} seats at a 20% volume discount: +€{{v1}}/month.", { seats: 3, v1: 585 }))).toBe(
      "3 licencias con un 20% de descuento por volumen: +585 €/mes.",
    );
    expect(flat(tr("Lower {{v0}}'s ad rate to €{{v1}}", { v0: "App", v1: 3.5 }))).toBe("Bajar la tarifa publicitaria de App a 3,5 €");
    expect(flat(tr("Set {{name}} ad rate to €{{price}}", { name: "App", price: "3.50" }))).toBe(
      "Fija la tarifa de anuncios de App en 3,50 €",
    );
    expect(tr("Interview · €50")).toBe("Entrevista · 50 €");
    expect(tr("Formal demand with proof of delivery (€25). Works far better than a reminder; costs goodwill.")).toContain("(25 €)");
    expect(tr("no fees below €2,000")).toBe("sin tasas por debajo de 2.000 €");
    expect(tx("1,000 staff or €500M revenue")).toBe("1.000 empleados o 500 M€ de ingresos");
    expect(tx("€10B revenue or 10,000 staff")).toBe("10.000 M€ de ingresos o 10.000 empleados");
    expect(flat(figures("€1.7B"))).toBe("1,7 B€");
    const giant = renderMessage(
      feedMsg("{{name}} launches with {{v1}}'s brand and money behind it ({{v2}} a year). Expect pressure on price and users.", {
        name: "Acme",
        v1: "Mega",
        v2: fmtRev(1.7e9),
      }),
    );
    expect(flat(giant)).toContain("(1,7 B€ al año)");
  });
  it("[#387] keeps English messages in English while Spanish is selected", () => {
    expect(renderMessage(feedMsg("Interview · €50"), true)).toBe("Interview · €50");
  });
  it("names every country with the browser's own names", () => {
    expect(tx("Germany")).toBe("Alemania");
    expect(WORLD.length).toBeGreaterThan(100);
  });
});
describe("in English nothing changes", () => {
  it("shows the text as it is", () => {
    expect(tx("Books and tutorials for Ana Ruiz")).toBe("Books and tutorials for Ana Ruiz");
  });
  it("writes the amounts and dates of a message the way the language does", () => {
    setLang("es");
    const flat = (x: string) => x.replaceAll("\u00a0", " ");
    expect(flat(phraseIn("€1,650"))).toBe("1650 €");
    expect(flat(phraseIn("+€12,345 and −€1.2M"))).toBe("+12.345 € and −1,2 M€");
    expect(flat(phraseIn("€12k"))).toBe("12 k€");
    expect(phraseIn("12,000")).toBe("12.000");
    expect(phraseIn("Jan 05, 1996")).toBe("05 ene 1996");
    expect(phraseIn("Jan 05")).toBe("05 ene");
    for (const x of ["1650\u00a0€", "1,2\u00a0M€", "0.75", "Room 12", "v1.250", "Sep 31, 1996"]) expect(phraseIn(x)).toBe(x);
    setLang("en");
    expect(phraseIn("€1,650")).toBe("€1,650");
  });
});
