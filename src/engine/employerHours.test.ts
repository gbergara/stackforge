import { act, allocateDay, createProduct, hoursDay, newGame } from "../testPlay";
import { expect, it } from "vitest";

it.each([0, 0.2, 0.5])("reserves employer hours only on workdays with side share %s", (v) => {
  const s = newGame(7);
  s.start = "1996-01-01T12:00:00";
  const founder = s.people.find((p) => p.founder)!;
  const product = createProduct(s, {
    name: "Ledger",
    cat: "saas",
    model: "sub",
    features: ["Invoicing"],
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
  });
  act(s, { t: "setAlloc", team: "t0", alloc: [{ target: { kind: "product", id: product.id }, share: 1 }] });
  s.employment = { client: "Test", since: 0, raiseAt: 365, salary: 1500, sideShare: 0, lvl: 0, track: 0, role: "Junior web developer" };
  act(s, { t: "sideShare", v });
  // Tuesday, New Year's Day, Saturday and Sunday.
  for (const day of [1, 0, 5, 6]) {
    s.day = day;
    hoursDay(s);
    allocateDay(s);
    const shares = founder.activities;
    const hours = (kind: string) => founder.hours * shares.reduce((a, x) => a + (x.target?.kind === kind ? x.share : 0), 0);
    expect(hours("employer")).toBeCloseTo(day === 1 ? 8 : 0);
    expect(hours("product")).toBeCloseTo((day === 1 ? 10 : 8) * v);
    if (day !== 1) expect(s.today.jobShare).toBe(0);
  }
});
