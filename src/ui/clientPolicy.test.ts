// [#275] Client work intake policy card in Client work and Team → Organization, translated and accessible.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { act, newGame, type GameState, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { makeOffer } from "../engine/contracts";
import { setLang } from "../i18n";
import { Work } from "./screens/Work";
import { Orgs } from "./screens/Orgs";
import { ClientPolicyCard } from "./ClientPolicy";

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

const SK: Sk = [55, 55, 55, 55];
function setup(seed = 275) {
  const s = newGame(seed, "mad", "Buyer", 2012);
  s.savings += 2000;
  registerNow(s, "Buyer", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.teams[0].focus = "clients";
  s.teams[0].duties = ["clients"];
  for (const role of ["fullstack", "fullstack", "sales"]) {
    const p = makePerson(
      s,
      { name: `P ${s.people.length}`, cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
      role as never,
      5000,
    );
    Object.assign(p, {
      office: s.hq,
      mode: "onsite",
      eng: "employee",
      hours: 8,
      ...(role === "sales" ? { track: "mgr", level: 5, lead: 80, sk: [50, 50, 50, 80] } : {}),
    });
    s.people.push(p);
    s.teams[0].members.push(p.id);
  }
  return s;
}
function offer(s: GameState) {
  const o = makeOffer(s, "gig")!;
  o.need = 0;
  o.pay = 1000;
  o.d = 20;
  o.dl = 200;
  o.exp = s.day + 30;
  o.neg = {};
  s.offers = [o];
  return o;
}
afterEach(() => setLang("en"));

describe("[#275] client work intake policy UI", () => {
  it("shows actor, capacity, time committed, jobs, blocked offers and controls in Client work", () => {
    const s = setup();
    const o = offer(s);
    act(s, { t: "autoClients", v: { on: true, minDay: 0 } });
    act(s, { t: "clientPolicy", v: { minDay: 10000 } });
    const html = renderToStaticMarkup(createElement(Work, { s, go: () => {} } as never));
    for (const text of [
      "Client work intake policy",
      "Set by P 3 (VP of Sales)",
      "VP of Sales skill",
      "Max concurrent jobs per client team",
      "Minimum day rate",
      "Deadline risk tolerance",
      "Minimum job size",
      "Maximum job size",
      "How workload is spread across client teams",
      "Negotiation allowed",
      "Allowed",
      "committed to client work",
      "jobs",
      "Blocked offers (",
      o.title,
      "Policy check:",
      "You can still take it manually.",
      "Team → Organization",
    ])
      expect(html, text).toContain(text);
    const orgHtml = renderToStaticMarkup(createElement(Orgs, { s }));
    expect(orgHtml).toContain("Client work intake policy");
    expect(orgHtml).toContain("Adjust policy");
    expect(renderToStaticMarkup(createElement(ClientPolicyCard, { s, compact: true }))).toContain("These offers don&#x27;t fit the policy");
  });

  it("is translated to Spanish", () => {
    const s = setup(276);
    act(s, { t: "clientPolicy", v: { maxShare: 0.5, risk: "strict" } });
    setLang("es");
    const html = renderToStaticMarkup(createElement(ClientPolicyCard, { s }));
    expect(html).toContain("Política de captación de trabajo de clientes");
    expect(html).toContain("Establecida por");
    expect(html).toContain("Tolerancia al riesgo de plazo");
    expect(html).toContain("Ofertas bloqueadas");
  });
});
