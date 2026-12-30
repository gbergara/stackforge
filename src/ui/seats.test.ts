// [#272] Seat effects and goals are visible in Leadership and All-hands. [#269] CPO/product in the org chart.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize, type GameState, type Person, type RoleId, type Sk } from "../engine";
import { registerNow } from "../engine/incorporation";
import { makePerson } from "../engine/hiring";
import { createProduct } from "../engine/products";
import { proposals } from "../engine/exec";
import { setLang } from "../i18n";
import { Leadership } from "./screens/Leadership";
import { OrgChart, Orgs } from "./screens/Orgs";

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

const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
function setup(seed = 272) {
  const s = newGame(seed, "mad", "Testco", 2012);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 2_000_000;
  act(s, { t: "bank" });
  const p = createProduct(s, { name: "Ledger", cat: "saas", model: "sub", stack: STACK, features: ["Invoicing"] });
  p.stage = "live";
  p.launchDay = s.day - 100;
  p.users = 5000;
  p.tasks = null;
  p.features = p.features.map((f) => ({ ...f, status: "done" as const }));
  p.features.push({ id: "ft-extra", name: "Reports", status: "todo", origin: "category", votes: 50 });
  return s;
}
function hire(s: GameState, role: RoleId, extra: Partial<Person> = {}) {
  const p = makePerson(
    s,
    {
      name: `P${s.people.length} ${role}`,
      cc: "ES",
      sk: [60, 60, 60, 60] as Sk,
      techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"],
      trait: "Calm",
    },
    role,
    4000,
  );
  Object.assign(p, { hired: s.day - 200, ...extra });
  s.people.push(p);
  return p;
}

afterEach(() => setLang("en"));

describe("[#272] seat effects are visible in Leadership", () => {
  it("shows live facts for every seat, including CPO, legal, security and COO", () => {
    const s = setup(272);
    const seats: [RoleId, Partial<Person>][] = [
      ["ceo", { sk: [20, 20, 80, 80] as Sk }],
      ["backend", { track: "mgr", level: 7, lead: 100, sk: [90, 40, 40, 40] as Sk }],
      ["marketer", { track: "mgr", level: 7, lead: 100, sk: [40, 70, 40, 70] as Sk }],
      ["sales", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 40, 100] as Sk }],
      ["accountant", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 80, 90] as Sk }],
      ["recruiter", { track: "mgr", level: 7, lead: 100, sk: [40, 40, 60, 90] as Sk }],
      ["lawyer", { track: "mgr", level: 7, lead: 100, sk: [70, 70, 70, 70] as Sk }],
      ["pm", { track: "mgr", level: 7, lead: 100, sk: [30, 60, 30, 90] as Sk }],
      ["security", { track: "mgr", level: 7, lead: 100, sk: [80, 10, 80, 100] as Sk }],
      ["coo", { sk: [60, 60, 90, 90] as Sk }],
    ];
    for (const [r, extra] of seats) hire(s, r, extra);
    const html = renderToStaticMarkup(createElement(Leadership, { s }));
    for (const label of [
      "Active now:",
      "legal coverage",
      "ideas tested",
      "weakest security maturity",
      "plan steps waiting for an empty seat",
      "CFO tools on",
      "HR coverage",
      "open bugs",
      "users on the biggest product",
      "client work in 90 days",
    ])
      expect(html, label).toContain(label);
    expect(html).toContain("Chief Product Officer");
    expect(html).toContain("General Counsel");
    setLang("es");
    const es = renderToStaticMarkup(createElement(Leadership, { s }));
    expect(es).toContain("cobertura legal");
    expect(es).toContain("ideas probadas");
    expect(es).toContain("madurez de seguridad más débil");
  });
});

describe("[#269] CPO and the Product organization in the org chart", () => {
  it("shows the CPO with the Product organization and its team beneath them", () => {
    const s = setup(269);
    act(s, { t: "newDutyTeam", name: "Product discovery", duties: ["product"] });
    const pteam = s.teams.find((t) => t.name === "Product discovery")!;
    const pm = hire(s, "pm", { track: "ic", level: 3 });
    pteam.members.push(pm.id);
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 90 });
    expect(act(s, { t: "newOrg", duty: "product" })).toBe("");
    const org = s.orgs!.find((o) => o.duty === "product")!;
    expect(act(s, { t: "orgTeam", org: org.id, team: pteam.id, on: true })).toBe("");
    expect(act(s, { t: "orgDirector", org: org.id, who: cpo.id })).toBe("");
    const orgsHtml = renderToStaticMarkup(createElement(Orgs, { s }));
    expect(orgsHtml).toContain("Product");
    expect(orgsHtml).toContain("tests and plans what gets built for the whole company");
    const chart = renderToStaticMarkup(createElement(OrgChart, { s }));
    expect(chart).toContain("<b>Chief Product Officer</b>");
    expect(chart).toContain(pteam.name);
  });

  it("[#302] loaded old saves put product managers into a Product team under the CPO", () => {
    const s = setup(302);
    const cpo = hire(s, "pm", { track: "mgr", level: 7, lead: 90 });
    const pm = hire(s, "pm", { track: "ic", level: 3 });
    s.teams[0].members.push(pm.id);
    s.orgs = [];
    s.teams = s.teams.filter((t) => !t.duties?.includes("product"));
    const raw = JSON.parse(serialize(s));
    delete raw.mig?.productOrg;
    const loaded = deserialize(JSON.stringify(raw));
    expect(loaded.teams.some((t) => t.members.includes(cpo.id))).toBe(false);
    expect(loaded.teams.find((t) => t.duties?.includes("product"))?.members).toContain(pm.id);
    const chart = renderToStaticMarkup(createElement(OrgChart, { s: loaded }));
    expect(chart).toContain("<b>Chief Product Officer</b>");
    expect(chart).toContain("Product discovery");
  });

  it("works with no CPO yet: the Product org preset and director hint are shown", () => {
    const s = setup(271);
    act(s, { t: "newDutyTeam", name: "Product discovery", duties: ["product"] });
    const orgsHtml = renderToStaticMarkup(createElement(Orgs, { s }));
    expect(orgsHtml).toContain(">Product<");
    const withOrg = structuredClone(s);
    withOrg.orgs = [
      { id: "org-p", name: "Product", duty: "product", teams: [s.teams.find((t) => t.name === "Product discovery")!.id], scope: "all" },
    ];
    const withOrgHtml = renderToStaticMarkup(createElement(Orgs, { s: withOrg }));
    expect(withOrgHtml).toContain("Product Manager or Chief Product Officer");
    const chart = renderToStaticMarkup(createElement(OrgChart, { s: withOrg }));
    expect(chart).toContain("No director");
    expect(chart).toContain("Product discovery");
  });
});

describe("[#327] revenue goals show baseline, target and why progress is 0%", () => {
  it("renders start, target and the below-start explanation in English and Spanish", () => {
    const s = setup(327);
    s.monthly = Array.from({ length: 12 }, (_, i) => ({
      label: `M${i}`,
      rev: 100_000,
      cost: 0,
      books: { rev: { "Subscriptions|Ledger": 100_000 }, exp: {}, capex: 0, fin: 0, days: 30 },
      day: 0,
    })) as never;
    const rev = proposals(s).find((o) => o.kind === "rev")!;
    s.exec = { q: "2012 Q1", day: s.day, props: [rev], picked: [rev.id], held: true, hist: [] };
    // revenue falls below the plan's starting point
    s.monthly[11] = { ...s.monthly[11], rev: 50_000, books: { ...s.monthly[11].books, rev: { "Subscriptions|Ledger": 50_000 } } } as never;
    const html = renderToStaticMarkup(createElement(Leadership, { s }));
    expect(html).toContain("Plan start €1.2M → target €1.4M");
    expect(html).toContain("Behind the starting point (€1.2M): progress stays at 0% until it recovers.");
    expect(html).toContain("excluding one-off asset sales");
    setLang("es");
    const es = renderToStaticMarkup(createElement(Leadership, { s }));
    expect(es).toContain("Inicio del plan 1,2\u00a0M€ → objetivo 1,4\u00a0M€");
    expect(es).toContain("Por detrás del punto de partida (1,2\u00a0M€)");
  });
});
