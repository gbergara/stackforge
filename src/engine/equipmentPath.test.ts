import { act } from "../testPlay";
import { afterEach, expect, it } from "vitest";
import { setLang } from "../i18n/core";
import { newGame } from "./index";
import { registerNow } from "./incorporation";
import { insights } from "./insights";

afterEach(() => {
  setLang("en");
});

it.each([
  ["en", "Personal → Equipment", "Company → Equipment"],
  ["es", "Personal → Equipamiento", "Empresa → Equipamiento"],
])("directs founders to the available equipment tab in %s", (lang, personal, company) => {
  setLang(lang);
  const s = newGame(7);
  expect(s.feed.some((item) => item.text.includes(personal))).toBe(true);
  function check(path: string, go: string) {
    expect(act(s, { t: "takeOffer", id: "gig", team: "t0", share: 1 })).toContain(path);
    expect(
      act(s, {
        t: "newProduct",
        name: "Ledger",
        cat: "saas",
        model: "sub",
        features: [],
        team: "t0",
        stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      }),
    ).toContain(path);
    expect(insights(s).find((item) => item.text.includes(path))?.go).toBe(go);
  }
  check(personal, "life:gear");
  s.cash = 20000;
  registerNow(s, "Testco", "llc");
  check(company, "company:gear");
});
