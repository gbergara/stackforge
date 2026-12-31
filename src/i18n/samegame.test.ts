import { act, newGame, proposals, registerNow, tick } from "../testPlay";
import { say } from "./messages";
// [M139] The engine's messages are translated, but the game itself must not depend on the language.
import { describe, expect, it } from "vitest";
import type { GameState } from "../engine";
import { setLang } from "./core";
import { mailCat } from "../engine/core";
import { displayFeed } from "../engine/feedText";

function play(lang: string) {
  setLang(lang);
  const s: GameState = newGame(7);
  s.cash = 20000;
  registerNow(s, "Testco", "llc");
  for (let d = 0; d < 720; d++) {
    tick(s);
    if (d % 30 === 0) for (const f of s.feed) if (f.choices?.length && !f.done) act(s, f.choices[0].action);
  }
  setLang("en");
  return s;
}
describe("[M139] the same game in every language", () => {
  it("two years in Spanish match two years in English, and the news reads in Spanish", () => {
    const en = play("en"),
      es = play("es");
    const fp = (s: GameState) => [
      s.day,
      Math.round(s.cash),
      Math.round(s.savings),
      s.rep.toFixed(3),
      s.people.length,
      s.products.length,
      s.feed.length,
      s.feed.filter((f) => f.mail).length,
    ];
    expect(fp(es)).toEqual(fp(en));
    expect(es.feed.map((f) => mailCat(f))).toEqual(en.feed.map((f) => mailCat(f)));
    expect(es.feed.map((f) => (f.from ? "m" : ""))).toEqual(en.feed.map((f) => (f.from ? "m" : "")));
    setLang("es");
    const inSpanish = es.feed.map((f) => displayFeed(f).title);
    setLang("en");
    const changed = inSpanish.filter((title, i) => title !== en.feed[i].title).length;
    expect(changed).toBeGreaterThan(0);
  });

  it("the quarterly goals, their steps and reasons are written in the language you play in", () => {
    const s = play("en");
    const texts = (lang: string) => {
      setLang(lang);
      const out = proposals(s)
        .flatMap((o) => [o.title, o.why, ...o.steps!.flatMap((x) => [x.l, x.why])])
        .map(say);
      setLang("en");
      return out.filter((x) => /[a-z]{3}/i.test(x));
    };
    const en = texts("en"),
      es = texts("es");
    expect(en.length).toBeGreaterThan(4);
    expect(es.length).toBe(en.length);
    expect(es.filter((x, i) => x === en[i])).toEqual([]);
    expect(es.filter((x) => /\b(the|your|and|with|hire|for)\b/i.test(x))).toEqual([]);
  });
});
