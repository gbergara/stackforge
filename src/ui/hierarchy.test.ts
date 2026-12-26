// [#254] decision-first hierarchy: Finance opens on Overview and groups secondary tabs; Team opens on a risk-first pulse.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { seedWorld } from "../engine/ranking";
import { registerNow } from "../engine/incorporation";
import { setLang } from "../i18n";
import { Company } from "./screens/Company";
import { Countries } from "./screens/Countries";
import { Industries } from "./screens/Industries";
import { World } from "./screens/World";
import { Finance } from "./screens/Finance";
import { Legal } from "./screens/Legal";
import { Team } from "./screens/Team";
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
Object.defineProperty(globalThis, "sessionStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
Object.defineProperty(globalThis, "location", { value: { hash: "" }, configurable: true });

function company(seed: number) {
  const s = newGame(seed, undefined, undefined, 2006);
  s.savings += 3000;
  registerNow(s, "Testco", "llc");
  s.cash = 500000;
  return s;
}
const viewFinance = () => renderToStaticMarkup(createElement(Finance, { s: company(254), go: () => {} } as never));
const viewTeam = () => renderToStaticMarkup(createElement(Team, { s: company(254), go: () => {} } as never));

beforeEach(() => mem.clear());
afterEach(() => setLang("en"));

describe("[#254] Finance and Team hierarchy", () => {
  it("Finance opens on Overview with every Books/Funding view directly in the main menu", () => {
    const html = viewFinance();
    expect(html).toContain('aria-selected="true">Overview<');
    for (const t of [
      "Ledger",
      "Transactions",
      "Budget",
      "Balance &amp; history",
      "Invoices",
      "Payroll &amp; taxes",
      "Investors",
      "Loans &amp; credit",
      "Markets",
    ])
      expect(html, t).toContain(`aria-selected="false">${t}`);
    expect(html).not.toContain('aria-selected="false">Books<');
    expect(html).not.toContain('aria-selected="false">Funding<');
    expect(html).toContain("expected result");
    expect(html.indexOf("expected result")).toBeLessThan(html.indexOf("What an accountant would do"));
  });

  it("keeps Finance deep links working, including old Books/Funding wrapper links", () => {
    mem.set("sf.deep.finance", "eq");
    let html = viewFinance();
    expect(html).toContain('aria-selected="true">Investors<');
    expect(html).toContain("Next round");

    mem.set("sf.deep.finance", "tx");
    html = viewFinance();
    expect(html).toContain('aria-selected="true">Transactions<');
    expect(html).toContain('aria-selected="false">Ledger<');

    mem.set("sf.deep.finance", "books");
    html = viewFinance();
    expect(html).toContain('aria-selected="true">Ledger<');
  });

  it("Company opens on Leadership, groups secondary tabs under More, and Legal puts lawsuits before team detail", () => {
    const s = company(254);
    let html = renderToStaticMarkup(createElement(Company, { s, go: () => {} } as never));
    expect(html).toContain('aria-selected="true">Leadership<');
    expect(html).toContain('aria-selected="false">Legal<');
    expect(html).not.toContain('aria-selected="false">More<');
    expect(html).toContain('aria-selected="false">Company record<');

    mem.set("sf.deep.company", "gear");
    html = renderToStaticMarkup(createElement(Company, { s, go: () => {} } as never));
    expect(html).toContain('aria-selected="true">Equipment<');
    expect(html).toContain('aria-selected="false">Leadership<');

    const legal = renderToStaticMarkup(createElement(Legal, { s }));
    expect(legal.indexOf("Lawsuits")).toBeLessThan(legal.indexOf("Legal team"));
  });

  it("[#147] before a company only the freelancer Team tabs work; disabled tabs stay focusable with a reason and deep links fall back", () => {
    const solo = newGame(147, undefined, undefined, 2006);
    let html = renderToStaticMarkup(createElement(Team, { s: solo, go: () => {} } as never));
    expect(html).toContain('aria-selected="true">People<');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('title="Register a company first"');
    expect(html.match(/aria-disabled="true"/g)?.length).toBe(9);
    expect(html).toContain("Click anyone to open their card.");
    // a deep link to a disabled tab opens the first usable one
    mem.set("sf.deep.team", "orgs");
    html = renderToStaticMarkup(createElement(Team, { s: solo, go: () => {} } as never));
    expect(html).toContain('aria-selected="true">People<');
    expect(html).not.toContain("Client work intake policy");
    // once registered every Team tab is usable again
    const s = company(147);
    html = renderToStaticMarkup(createElement(Team, { s, go: () => {} } as never));
    expect(html).not.toContain('title="Register a company first"');
    expect(html).not.toContain('aria-disabled="true"');
    expect(html).toContain('aria-selected="false">Hiring<');
    // Company and Finance already show only usable content before registration
    html = renderToStaticMarkup(createElement(Company, { s: solo, go: () => {} } as never));
    expect(html).toContain('aria-selected="true">Paperwork<');
    expect(html.match(/role="tab"/g)?.length).toBe(1);
    html = renderToStaticMarkup(createElement(Finance, { s: solo, go: () => {}, dispatch: () => {} } as never));
    expect(html).toContain("Nothing to account for yet");
    expect(html).not.toContain('role="tablist"');
  });

  it("Client work leads with action and opens invoices when money is overdue", () => {
    const s = newGame(254, undefined, undefined, 2006);
    s.day = 200;
    s.receivables.push({
      id: "late1",
      client: "Café Sol",
      title: "Website",
      note: "Website",
      amt: 900,
      due: 150,
      pays: 900,
      sent: 120,
    } as never);
    const html = renderToStaticMarkup(createElement(Work, { s } as never));
    expect(html).toContain('aria-selected="true">Clients and invoices<');
    expect(html).toContain("Needs attention");
    expect(html).toContain("1 overdue invoice");
    expect(html).toContain("Open offers");
  });

  it("[#254] Market reference screens lead with your position and footprint before the directory", () => {
    const s = company(254);
    seedWorld(s);
    const world = renderToStaticMarkup(createElement(World, { s, go: () => {} } as never));
    expect(world.indexOf("World league")).toBeLessThan(world.indexOf("Your path"));
    const countries = renderToStaticMarkup(createElement(Countries, { s }));
    expect(countries).toContain("Where you operate");
    expect(countries.indexOf("Where you operate")).toBeLessThan(countries.indexOf('role="tab"'));
    const industries = renderToStaticMarkup(createElement(Industries, { s }));
    expect(industries).toContain("Your industries");
    expect(industries.indexOf("Your industries")).toBeLessThan(industries.indexOf("Industry group"));
  });

  it("Team opens on People with a pulse, risk-first list and all views directly visible", () => {
    let html = viewTeam();
    expect(html).toContain("Team pulse");
    expect(html).toContain("At risk");
    expect(html).toContain("No one is at high risk right now.");
    expect(html).toContain('aria-selected="true">People<');
    expect(html).toContain('aria-selected="false">Hiring');

    mem.set("sf.deep.team", "leavers");
    html = viewTeam();
    expect(html).toContain('aria-selected="true">Leavers');
    expect(html).not.toContain('aria-selected="false">More<');
    expect(html).toContain('aria-selected="false">Top performers<');
  });
});
