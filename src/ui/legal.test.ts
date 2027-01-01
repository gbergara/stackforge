// [#252] [#253] Lawsuits report, Finance links, and the Legal department/page.
import { act, foundersMonth, newGame, registerNow, seedRivals } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { rivalsIn } from "../engine/rivals";
import { suitBreakdown } from "../engine/founders";
import { legalCov } from "../engine/employment";
import { collecting } from "../engine/collections";
import { fmt$ } from "../engine/core";
import { setLang } from "../i18n";
import { Legal } from "./screens/Legal";
import { MarketView } from "./screens/MarketView";
import { Finance } from "./screens/Finance";
import { PersonCard } from "./person";

afterEach(() => setLang("en"));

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
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function setup(skill: number) {
  const s = newGame(253, undefined, undefined, 1998);
  s.savings += 2000;
  registerNow(s, "Testco", "llc");
  s.cash = 900000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "buyUsed", id: "beige" });
  act(s, {
    t: "newProduct",
    name: "Ledgerly",
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  } as never);
  const p = s.products[0];
  p.stage = "live";
  p.users = 500;
  p.revenue = 400000;
  seedRivals(s, "saas");
  const rv = rivalsIn(s, "saas")[0];
  for (const x of rivalsIn(s, "saas")) x.founder = { name: "Other", cc: "ES", style: "reactor" };
  rv.founder = { name: "Marta Gil", cc: "ES", style: "defender" };
  rv.users = 100;
  const lawyer = {
    ...s.people[0],
    id: "lawyer",
    name: "Luisa Counsel",
    founder: false,
    role: "lawyer",
    track: "ic",
    level: 3,
    hired: s.day,
    salary: 3000,
    sk: [0, 0, skill, skill],
    notice: undefined,
    clauses: undefined,
  };
  s.people.push(lawyer as never);
  return { s, p, rv };
}

function trigger(s: ReturnType<typeof setup>["s"]) {
  for (let i = 0; i < 400 && !s.suits?.length; i++, s.day += 30) foundersMonth(s);
  return s.suits![0];
}

describe("[#253] Legal department and lawsuits", () => {
  it("good lawyers give stronger coverage and lower rival lawsuit costs", () => {
    const weak = setup(0),
      strong = setup(100);
    expect(legalCov(strong.s)).toBeGreaterThan(legalCov(weak.s));
    expect(legalCov(weak.s)).toBeGreaterThan(0);
    const aw = trigger(weak.s),
      as = trigger(strong.s);
    expect(as.demand).toBeLessThan(aw.demand);
    expect(as.fees).toBeLessThan(aw.fees);
  });

  it("legal counsel lowers client court costs and files the court claim", () => {
    const weak = setup(0),
      strong = setup(100);
    const inv = { id: "iv", client: "Client", title: "Job", amt: 3000, issued: 0, due: 0, pays: 100, bad: false, note: "" };
    strong.s.day = 100;
    for (const { s } of [weak, strong]) s.receivables.push(structuredClone(inv));
    const cost = (s: typeof weak.s) => collecting(s).invoices.iv.cost;
    expect(cost(strong.s)).toBeLessThan(cost(weak.s));
    const before = strong.s.cash;
    act(strong.s, { t: "chase", id: "iv", stage: "court" });
    expect(strong.s.cash).toBeLessThan(before);
    expect(strong.s.receivables[0].stage).toBe("court");
  });

  it("keeps the full lawsuit report visible after a year, filters it by product, and links Finance charges", () => {
    const { s, p } = setup(100);
    const x = trigger(s);
    x.outcome = "lost";
    x.filed = 0;
    x.due = 30;
    x.done = 100;
    x.ends = 100;
    s.ledger.push({
      day: 100,
      cat: "Professional services|IP settlements",
      amt: -432000,
      note: `Damages and costs to ${x.rival}`,
      kind: "",
    });
    s.day = 700;
    const total = suitBreakdown(s, x).total;
    const lost = renderToStaticMarkup(createElement(MarketView, { s, p }));
    expect(lost).toContain("Lawsuits");
    expect(lost).toContain("Lost");
    expect(lost).toContain(fmt$(total));
    expect(lost).toContain("Total cost");
    expect(lost).toContain("Legal fees paid");
    mem.set("sf.deep.finance", "tx");
    const finance = renderToStaticMarkup(createElement(Finance, { s, go: () => {} } as never));
    expect(finance).toContain("View case");
    const legal = renderToStaticMarkup(createElement(Legal, { s }));
    expect(legal).toContain("Legal team");
    expect(legal).toContain("Lawsuits");
    expect(legal).toContain("Client collections &amp; court");
    expect(legal).toContain("Recent legal costs");
    expect(legal).toContain("View case");
    setLang("es");
    const es = renderToStaticMarkup(createElement(Legal, { s }));
    expect(es).toContain("Equipo legal");
    expect(es).toContain("Demandas");
  });

  it("[#268] renders neutral dashes instead of negative zero when there is no legal coverage", () => {
    const s = newGame(268, undefined, undefined, 1998);
    expect(legalCov(s)).toBe(0);
    const html = renderToStaticMarkup(createElement(Legal, { s }));
    expect(html).not.toContain("−0%");
    expect(html).not.toContain("−0");
    expect(html).toContain("— / ×1.30");
    expect(html).toContain("— / —");
  });

  it("lists contracts with and without clauses and updates employees, including from their card", () => {
    const { s } = setup(100);
    const emp = {
      ...s.people[0],
      id: "emp-clauses",
      name: "Ana Employee",
      founder: false,
      role: "backend",
      clauses: undefined,
      notice: undefined,
    };
    s.people.push(emp as never);
    act(s, { t: "setClauses", nc: 12, ip: true, conf: true });
    const legal = renderToStaticMarkup(createElement(Legal, { s }));
    expect(legal).toContain("Contracts");
    expect(legal).toContain("Ana Employee");
    expect(legal).toContain("No clauses");
    expect(legal).toContain("Needs update");
    expect(legal).toContain("Update all contracts");
    const card = renderToStaticMarkup(createElement(PersonCard, { s, p: emp as never }));
    expect(card).toContain("Contract");
    expect(card).toContain("Needs update");
    expect(card).toContain("Update contract");
    expect(act(s, { t: "updateClauses", id: emp.id })).toContain("Ana Employee");
    expect(emp.clauses).toMatchObject({ nc: 12, ip: true, conf: true });
    const updated = renderToStaticMarkup(createElement(PersonCard, { s, p: emp as never }));
    expect(updated).toContain("IP assignment");
    expect(updated).toContain("Current");
    expect(updated).not.toContain("Update contract");
  });
});
