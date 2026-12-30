// [#181] The notice decision appears in Inbox/Mail with what depends on the leaver and one-click cover options.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { createProduct } from "../engine/products";
import { noticeDecision } from "../engine/people";
import { displayFeed } from "../engine/feedText";
import { mailCat } from "../engine/core";
import { setLang } from "../i18n";
import { Inbox } from "./screens/Inbox";
import { Mail } from "./screens/Mail";
import type { Contract, Sk, Team } from "../engine/types";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => void mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;
const SK: Sk = [80, 40, 40, 40];
const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };

function setup() {
  const s: GameState = newGame(181, "mad", "NoticeCo", 2012);
  s.savings += 2000;
  registerNow(s, "NoticeCo", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  const mk = (name: string) => {
    const x = makePerson(s, { name, cc: "ES", sk: SK, techs: ["PHP"], trait: "Calm" }, "backend", 3000);
    x.hired = s.day - 200;
    s.people.push(x);
    return x;
  };
  const p = mk("Bence Balogh"),
    q = mk("Ada Lovelace");
  const prod = createProduct(s, { name: "Atlas", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] } as never);
  prod.stage = "live";
  const c = {
    id: "c1",
    key: "k",
    client: "ClientCo",
    ctype: "shop",
    kind: "gig",
    title: "Shop website",
    tech: "PHP",
    big: false,
    pay: 5000,
    tasks: [{ id: "t1", kind: "Backend", tech: "PHP", total: 10, done: 5, who: [] }],
    start: s.day - 5,
    dl: 20,
    dep: 0,
    paidDep: 0,
    net: 30,
    rep: 0,
    replies: [],
    neg: {},
  } as Contract;
  s.contracts.push(c);
  s.clients["ClientCo"] = {
    name: "ClientCo",
    type: "shop",
    big: false,
    gigs: 1,
    paid: 0,
    days: 10,
    onTime: 1,
    late: 0,
    latePay: 0,
    sat: 75,
    since: s.day - 30,
    last: s.day - 10,
    lastOffer: -999,
    asked: -999,
    courted: -1,
    flex: 0.8,
  };
  const t9: Team = {
    id: "t9",
    name: "Client squad",
    color: "#fff",
    members: [p.id],
    alloc: [
      { target: { kind: "contract", id: c.id }, share: 0.6 },
      { target: { kind: "product", id: prod.id }, share: 0.4 },
    ],
  };
  const t10: Team = { id: "t10", name: "Platform", color: "#fff", members: [q.id], alloc: [] };
  s.teams.push(t9, t10);
  p.notice = s.day + 14;
  return { s, p };
}
afterEach(() => setLang("en"));

describe("[#181] notice review in mail", () => {
  it("shows dependencies and one-click options in Inbox and Mail, in English and Spanish", () => {
    const { s, p } = setup();
    const f = noticeDecision(s, p);
    expect(mailCat(f)).toBe("People");
    expect(displayFeed(f).mail).toBeTruthy();
    for (const html of [
      renderToStaticMarkup(createElement(Inbox, { s, open: 1 })),
      renderToStaticMarkup(createElement(Mail, { s, go: () => {} })),
    ]) {
      for (const text of [
        "What depends on them",
        "Shop website",
        "ClientCo",
        "Atlas",
        "Move Ada into Client squad from Platform",
        "Post a job to replace Bence",
        "Ask ClientCo for more time",
      ])
        expect(html, text).toContain(text);
    }
    setLang("es");
    const es = renderToStaticMarkup(createElement(Inbox, { s, open: 1 }));
    for (const text of [
      "De qué depende esta persona",
      "Mover a Ada a Client squad desde Platform",
      "Publicar una oferta para sustituir a Bence",
      "Pedir más tiempo a ClientCo",
    ])
      expect(es, text).toContain(text);
  });
});
