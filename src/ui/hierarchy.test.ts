// [#254] decision-first hierarchy: Finance opens on Overview and groups secondary tabs; Team opens on a risk-first pulse.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newGame } from "../engine/index";
import { registerNow } from "../engine/incorporation";
import { setLang } from "../i18n";
import { Finance } from "./screens/Finance";
import { Team } from "./screens/Team";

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
  it("Finance opens on Overview with the forecast before the accountant detail and groups the secondary views", () => {
    const html = viewFinance();
    expect(html).toContain('aria-selected="true">Overview<');
    expect(html).toContain('aria-selected="false">Books<');
    expect(html).toContain('aria-selected="false">Funding<');
    expect(html).toContain("expected result");
    expect(html.indexOf("expected result")).toBeLessThan(html.indexOf("What an accountant would do"));
  });

  it("keeps Finance deep links working inside their primary group", () => {
    mem.set("sf.deep.finance", "eq");
    let html = viewFinance();
    expect(html).toContain('aria-selected="true">Funding<');
    expect(html).toContain('aria-selected="true">Investors<');
    expect(html).toContain("Next round");

    mem.set("sf.deep.finance", "tx");
    html = viewFinance();
    expect(html).toContain('aria-selected="true">Books<');
    expect(html).toContain('aria-selected="true">Transactions<');
    expect(html).toContain('aria-selected="false">Ledger<');
  });

  it("Team opens on People with a pulse and risk-first list, and deep links open secondary views", () => {
    let html = viewTeam();
    expect(html).toContain("Team pulse");
    expect(html).toContain("At risk");
    expect(html).toContain("No one is at high risk right now.");
    expect(html).toContain('aria-selected="true">People<');
    expect(html).toContain('aria-selected="false">Hiring');

    mem.set("sf.deep.team", "leavers");
    html = viewTeam();
    expect(html).toContain('aria-selected="true">More<');
    expect(html).toContain('aria-selected="true">Leavers');
    expect(html).toContain('aria-selected="false">Top performers<');
  });
});
