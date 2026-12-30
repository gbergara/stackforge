// [#275] Client work intake policy card in Client work and Team → Organization, translated and accessible.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { makeOffer } from "../engine/contracts";
import { setLang } from "../i18n";
import { Work } from "./screens/Work";
import { Orgs } from "./screens/Orgs";
import { ClientPolicyCard } from "./ClientPolicy";
import { Team } from "./screens/Team";
import type { Contract } from "../engine/types";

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
      ...(role === "sales" ? { track: "mgr", level: 7, lead: 80, sk: [50, 50, 50, 80] } : {}),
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
      "Sales autopilot",
      "Autopilot on",
      "Turn off autopilot",
      "Maximum job size",
    ])
      expect(html, text).toContain(text);
    expect(html.match(/Maximum job size/g)?.length).toBe(1); // one merged card, no duplicate autopilot controls
    const orgHtml = renderToStaticMarkup(createElement(Orgs, { s }));
    expect(orgHtml).toContain("Client work intake policy");
    expect(orgHtml).toContain("Adjust policy");
    expect(renderToStaticMarkup(createElement(ClientPolicyCard, { s, compact: true }))).toContain("These offers don&#x27;t fit the policy");
  });

  it("shows a client-team capacity ask in Team → Hiring once jobs hit the limit with offers waiting", () => {
    const s = setup(277);
    act(s, { t: "clientPolicy", v: { maxJobs: 1, maxShare: 1, minDay: 0, minDays: 0, maxDays: 9999 } });
    offer(s);
    const t = s.teams[0];
    const c = {
      id: "c-ask",
      key: "k",
      client: "Ask Client",
      ctype: "shop",
      kind: "gig",
      title: "Shop site",
      tech: "PHP",
      big: false,
      pay: 5000,
      tasks: [{ id: "t1", kind: "Backend", tech: "PHP", total: 10, done: 4, who: [] }],
      start: s.day - 2,
      dl: 40,
      dep: 0,
      paidDep: 0,
      net: 30,
      rep: 0,
      replies: [],
      neg: {},
    } as Contract;
    s.contracts.push(c);
    t.alloc = [
      { target: { kind: "contract", id: c.id }, share: 0.8 },
      { target: { kind: "bizdev" }, share: 0.2 },
    ];
    sessionStorage.setItem("sf.deep.team", "hiring");
    const html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    expect(html).toContain("Your teams ask for 1");
    expect(html).toContain("Founding team");
    expect(html).toContain("active client job");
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
    expect(html).toContain("Autopiloto");
    expect(html).toContain("Activar autopiloto");
  });
});
