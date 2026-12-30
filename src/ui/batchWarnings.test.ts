// [#265/#257/#251] Launch council UI, People Ops mail link and stale decision UI record.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { createProduct } from "../engine/products";
import { makePerson } from "../engine/hiring";
import { feed, expireDecisions } from "../engine/core";
import { feedMsg } from "../i18n/messages";
import { peopleOpsTick } from "../engine/hr";
import { dateOf } from "../engine/core";
import { setLang } from "../i18n";
import { Products } from "./screens/Products";
import { Inbox } from "./screens/Inbox";
import { linkOf } from "./links";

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

const SK: Sk = [60, 60, 60, 60];
function setup(seed = 265) {
  const s = newGame(seed, "mad", "Council", 2012);
  s.savings += 2000;
  registerNow(s, "Council", "llc");
  s.cash = 100_000;
  act(s, { t: "bank" });
  return s;
}
function seat(s: GameState, role: string, extra: object = {}) {
  const p = makePerson(s, { name: `P ${s.people.length}`, cc: "ES", sk: SK, techs: ["PHP", "MySQL"], trait: "Calm" }, role as never, 3000);
  Object.assign(p, { hours: 8, office: s.hq, mode: "onsite", ...extra });
  s.people.push(p);
  return p;
}
function beta(s: GameState) {
  const p = createProduct(s, {
    name: "Launchy",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  });
  p.stage = "beta";
  p.betaDay = s.day - 10;
  p.users = 300;
  p.features = p.features.map((f) => ({ ...f, status: "done" as const }));
  p.tasks = null;
  return p;
}
afterEach(() => setLang("en"));

describe("[#265/#257/#251] warning and council UI", () => {
  it("shows launch council voices, choices and translated labels on a beta product", () => {
    const s = setup();
    seat(s, "pm", { track: "mgr", level: 7, lead: 95 });
    seat(s, "marketer", { track: "mgr", level: 7, lead: 85 });
    seat(s, "backend", { track: "mgr", level: 7, lead: 90 });
    const p = beta(s);
    sessionStorage.setItem("sf.prod", p.id);
    const html = renderToStaticMarkup(createElement(Products, { s, go: () => {} } as never));
    for (const text of [
      "Launch council",
      "Choose a path",
      "Polish first",
      "Launch now",
      "Keep developing features",
      "Recommended",
      "data-launch-council",
    ])
      expect(html, text).toContain(text);
    setLang("es");
    const es = renderToStaticMarkup(createElement(Products, { s, go: () => {} } as never));
    expect(es).toContain("Consejo de lanzamiento");
    expect(es).toContain("Lanzar ya");
  });

  it("mails the monthly People Ops warning with a direct People care link", () => {
    const s = setup(257);
    const p = seat(s, "backend", { salary: 500 });
    p.morale = 5;
    while (dateOf(s).getDate() !== 1) s.day++;
    peopleOpsTick(s);
    const f = s.feed.find((x) => /Monthly People Ops warning/.test(x.title))!;
    expect(f).toBeTruthy();
    const l = linkOf(s, f);
    expect(l).toEqual({ l: "Open People care", go: "team", tabs: { team: "care" } });
  });

  it("keeps an expired stale decision as a record with no actionable buttons", () => {
    const s = setup(251);
    const f = feed(s, "decision", feedMsg("Recruiter asks about Ana"), feedMsg("Offer?"), [
      { label: feedMsg("Offer €3000"), action: { t: "hire", job: "j1", app: "a1", salary: 3000 } },
      { label: feedMsg("No, stay within budget"), action: { t: "noop" } },
    ]);
    expireDecisions(s);
    expect(f.done).toBe(true);
    const html = renderToStaticMarkup(createElement(Inbox, { s, open: 0 }));
    expect(html).toContain("Recruiter asks about Ana");
    expect(html).not.toContain("Offer €3000");
    expect(html).not.toContain('class="acts"');
  });
});
