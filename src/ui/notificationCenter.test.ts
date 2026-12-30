// [#259] One notification center: Mail, decisions, important news and alerts in one place, read state coherent.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, afterEach } from "vitest";
import { newGame, type GameState } from "../engine";
import { registerNow } from "../engine/incorporation";
import { feed } from "../engine/core";
import { feedMsg as msg } from "../i18n/messages";
import { setLang } from "../i18n";
import { Mail } from "./screens/Mail";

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

function setup(seed = 259): GameState {
  const s = newGame(seed, "mad", "NotifyCo", 2012);
  s.savings += 2000;
  registerNow(s, "NotifyCo", "llc");
  s.cash = 10_000;
  act(s, { t: "bank" });
  return s;
}
afterEach(() => setLang("en"));

describe("[#259] unified notification center", () => {
  it("shows alerts, mail, decisions and important news in the one Inbox, with counts and read state", () => {
    const s = setup();
    s.cash = 0; // generates an alert insight
    feed(s, "decision", msg("Supplier asks for a decision"), msg("Pay now or later?"), [
      { label: msg("Pay now"), action: { t: "noop" } },
      { label: msg("Later"), action: { t: "noop" } },
    ]);
    feed(s, "good", msg("A product shipped"), msg("Important news for the team."));
    const html = renderToStaticMarkup(createElement(Mail, { s, go: () => {} }));
    for (const text of [
      "Inbox",
      "Mail, decisions, important news and money/people alerts in one place.",
      "Needs attention",
      "Supplier asks for a decision",
      "A product shipped",
      "To decide (1)",
      "Everything (",
      "Mark all read",
      "mailrow alertrow",
      "mailrow",
      "maillist",
    ])
      expect(html, text).toContain(text);
    // marked decision is resolved/read consistently and stored
    const f = s.feed.find((x) => x.title === "Supplier asks for a decision")!;
    act(s, { t: "resolve", feed: f.id, choice: 0 });
    expect(f.done).toBe(true);
    expect(f.read).toBe(true);
    const after = renderToStaticMarkup(createElement(Mail, { s, go: () => {} }));
    expect(after).toContain("Supplier asks for a decision");
    expect(after).toContain("✓ Answered");
    expect(f.answerIndex).toBe(0);
  });

  it("marks non-mail important news read when it is opened", () => {
    const s = setup(261);
    feed(s, "good", msg("A product shipped"), msg("Important news for the team."));
    const news = s.feed.find((x) => x.title === "A product shipped")!;
    expect(news.mail).toBeFalsy();
    expect(news.read).toBeFalsy();
    act(s, { t: "readMail", id: news.id });
    expect(news.read).toBe(true);
  });

  it("is translated to Spanish", () => {
    const s = setup(260);
    s.cash = 0;
    setLang("es");
    const html = renderToStaticMarkup(createElement(Mail, { s, go: () => {} }));
    expect(html).toContain("Bandeja de entrada");
    expect(html).toContain("Requiere atención");
    expect(html).toContain("Correo, decisiones, noticias importantes");
  });
});
