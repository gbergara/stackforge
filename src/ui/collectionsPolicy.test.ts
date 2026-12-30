// [#278] Automatic collections policy and the collection history are visible in Finance and Client work, translated.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame, type GameState, type Person, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { collectionsAutoTick, setCollectionsPolicy } from "../engine/collectionsPolicy";
import { setLang } from "../i18n";
import { CollectionTimeline, CollectionsPolicyCard } from "./CollectionHistory";
import { Finance, Invoices } from "./screens/Finance";
import { Work } from "./screens/Work";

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
function setup(seed = 278) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 500_000;
  act(s, { t: "bank" });
  s.day = 100;
  s.clients = {
    Acme: {
      name: "Acme",
      type: "shop",
      big: false,
      gigs: 3,
      paid: 5000,
      days: 60,
      onTime: 2,
      late: 1,
      latePay: 1,
      sat: 80,
      since: 10,
      last: 90,
      lastOffer: 95,
      asked: -999,
      courted: -1,
      cc: "ES",
      city: "mad",
    },
  };
  s.receivables = [
    {
      id: "inv1",
      client: "Acme",
      title: "A website",
      amt: 2000,
      issued: s.day - 40,
      due: s.day - 10,
      pays: s.day + 100,
      bad: false,
      note: "A website",
    },
  ];
  return s;
}
function hire(s: GameState, role: RoleId, name: string, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    { name, cc: "ES", sk: SK, techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"], trait: "Calm" },
    role,
    4000,
  );
  Object.assign(p, { hired: s.day - 200, office: s.offices[0]?.id, mode: "onsite", eng: "employee", ...extra });
  s.people.push(p);
  return p;
}
function ready(seed = 278) {
  const s = setup(seed);
  hire(s, "accountant", "Nicolae Sârbu", { track: "mgr", level: 7, lead: 90, sk: [40, 40, 90, 90] as Sk });
  const out = collectionsAutoTick(s);
  expect(out).toHaveLength(1);
  return s;
}
afterEach(() => setLang("en"));

describe("[#278] collections policy UI", () => {
  it("shows the policy, actors, thresholds, invoice history and Finance summary", () => {
    const s = ready();
    const html = renderToStaticMarkup(createElement(Invoices, { s }));
    for (const text of [
      "Automatic collections policy",
      "Nicolae Sârbu (CFO)",
      "Chase overdue invoices automatically",
      "Remind after (days)",
      "Burofax after (days, 0 = never)",
      "Escalate after (days, 0 = never)",
      "Minimum invoice (€)",
      "Write off at-risk (days, 0 = never)",
      "History (1)",
      "Reminder",
      "automatic",
      "A website",
    ])
      expect(html, text).toContain(text);
    expect(html).toContain('data-collections-policy=""');
    expect(html).toContain('type="number"');
    // Finance overview summary and recent automatic steps
    const fin = renderToStaticMarkup(createElement(Finance, { s, go: () => {} }));
    expect(fin).toContain("Overdue invoices and collections");
    expect(fin).toContain("Nicolae Sârbu (CFO)");
    expect(fin).toContain("Open Invoices");
    // Client work customer timeline
    const work = renderToStaticMarkup(createElement(Work, { s, go: () => {} }));
    expect(work).toContain("Collections (1)");
    expect(work).toContain("Reminder");
  });

  it("shows no actor hint without finance/legal staff and still renders manual invoice controls", () => {
    const s = setup(279);
    const card = renderToStaticMarkup(createElement(CollectionsPolicyCard, { s }));
    expect(card).toContain("Needs finance or legal staff");
    expect(card).toContain("Hire an accountant, a CFO or legal counsel");
    expect(card).not.toContain("data-collections-summary");
    const inv = renderToStaticMarkup(createElement(Invoices, { s }));
    expect(inv).toContain("Remind");
    expect(inv).toContain("At-risk invoices are written off 120 days");
    // no company -> no policy card
    const solo = setup(280);
    solo.company = null;
    expect(renderToStaticMarkup(createElement(CollectionsPolicyCard, { s: solo }))).toBe("");
  });

  it("is translated into Spanish and shows manual vs automatic actors in a timeline", () => {
    const s = ready(281);
    setLang("es");
    const html = renderToStaticMarkup(createElement(CollectionsPolicyCard, { s }));
    expect(html).toContain("Política automática de cobros");
    expect(html).toContain("Reclamar facturas vencidas automáticamente");
    expect(html).toContain("Recordar tras (días)");
    expect(html).toContain("Burofax tras (días, 0 = nunca)");
    const inv = renderToStaticMarkup(createElement(Invoices, { s }));
    expect(inv).toContain("Historial (1)");
    expect(inv).toContain("Recordatorio");
  });

  it("renders events with their actor (You, named staff or rule) and outcome", () => {
    const s = setup(282);
    const me = s.people.find((p) => p.founder)!;
    s.clients.Acme.dunning = [
      { id: "e1", day: 99, invId: "inv1", kind: "remind", result: "willCheck", by: me.id, byName: me.name, auto: false },
      { id: "e2", day: 100, invId: "inv1", kind: "writeOff", result: "writtenOff", auto: true, byRole: "rule", amount: 500 },
    ];
    const html = renderToStaticMarkup(createElement(CollectionTimeline, { s, events: s.clients.Acme.dunning }));
    expect(html).toContain("You");
    expect(html).toContain("Automatic rule");
    expect(html).toContain("Will look into it");
    expect(html).toContain("Written off");
    setCollectionsPolicy(s, { enabled: false });
    expect(renderToStaticMarkup(createElement(CollectionsPolicyCard, { s }))).toContain("Automatic chasing is off");
  });
});
