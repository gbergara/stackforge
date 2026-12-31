import { act, newGame, registerNow } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it } from "vitest";
import { serialize, deserialize } from "../engine";
import { league, stageOf } from "../engine/ranking";
import { setLang } from "../i18n";
import { Path } from "./screens/World";

afterEach(() => setLang("en"));

function fixture(year = 2005) {
  const s = newGame(233, "mad", undefined, year);
  registerNow(s, "Testco", "llc");
  s.cash = 0;
  delete s.cashAcc;
  const me = s.people[0];
  const staff = (n: number) => {
    s.people = [me, ...Array.from({ length: n - 1 }, (_, i) => ({ ...me, id: `e${i}`, founder: false }))];
  };
  /** sales of the last year, in one month */
  const sales = (rev: number) => {
    s.monthly = [{ ...history(1)[0], rev }];
  };
  staff(22);
  const stage = () => stageOf(s).id;
  const screen = () => renderToStaticMarkup(createElement(Path, { s, x: league(s) }));
  return { s, staff, sales, stage, screen };
}
const history = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    label: String(i),
    heads: 10,
    rev: 100000,
    cost: 0,
    cash: 0,
    books: { rev: {}, exp: {}, capex: 0, fin: 0, days: 0 },
  }));
it("[#387] shows stage requirements and amounts in Spanish", () => {
  setLang("es");
  const { staff, screen } = fixture();
  staff(300);
  const html = screen();
  expect(html).toContain("1.000 empleados o 500 M€ de ingresos");
  expect(html).toContain("Oficinas en 3 países");
  expect(html).not.toMatch(/€\s*\d/);
});

it("requires three years of growth and ten employees at the start, even with €3M revenue", () => {
  const { s, stage, screen } = fixture();
  s.monthly = history(36);
  s.monthly[35].heads = 22;
  expect(stage()).toBe("startup");
  expect(screen()).toContain("35 of 36 months recorded");
  s.monthly.unshift(...history(1));
  expect(stage()).toBe("scaleup");
  expect(screen()).toContain("Total assets");
  s.monthly[0].heads = 7;
  expect(screen()).toContain("Three years ago you had 7 employees");
  expect(screen()).toContain("Employees: 7 → 22 · 46.48% annualized growth");
  expect(screen()).toContain("#engine?model=ranking");
  expect(stage()).toBe("startup");
  delete s.monthly[0].heads;
  const loaded = deserialize(serialize(s));
  expect(stageOf(loaded).id).toBe("startup");
});
it("compares two full revenue years and requires strictly more than 20% CAGR", () => {
  const { s, stage } = fixture();
  s.monthly = history(48);
  for (const m of s.monthly.slice(-12)) m.rev = 172800;
  expect(stage()).toBe("startup");
  s.monthly[47].rev++;
  expect(stage()).toBe("scaleup");
  s.monthly.shift();
  expect(stage()).toBe("startup");
});
it.each([
  [2004, 7, 5, 40, 27],
  [2005, 10, 10, 50, 43],
])("applies the %i headcount or both strict financial limits", (yr, smallRev, smallAssets, mediumRev, mediumAssets) => {
  const { s, staff, sales, stage } = fixture(yr);
  staff(49);
  sales(smallRev * 1e6 + 1);
  s.cash = smallAssets * 1e6;
  expect(stage()).toBe("startup");
  s.cash++;
  sales(smallRev * 1e6);
  expect(stage()).toBe("startup");
  sales(smallRev * 1e6 + 1);
  expect(stage()).toBe("sme");
  sales(mediumRev * 1e6 + 1);
  s.cash = mediumAssets * 1e6;
  expect(stage()).toBe("sme");
  s.assets.push({ day: s.day, cost: 100, life: 100 });
  expect(stage()).toBe("corp");
  sales(0);
  s.cash = 0;
  staff(50);
  expect(stage()).toBe("sme");
  staff(249);
  expect(stage()).toBe("sme");
  staff(250);
  expect(stage()).toBe("corp");
  staff(1500);
  expect(stage()).toBe("corp"); // only one country
  s.cash = 900_000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  s.offices = ["mad", "par", "ber"].map((city, i) => ({ ...s.offices[0], id: `o${i}`, city }));
  expect(stage()).toBe("multi");
});
