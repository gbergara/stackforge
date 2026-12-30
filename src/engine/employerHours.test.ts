import { act } from "../testPlay";
import { expect, it } from "vitest";
import { newGame } from "./index";
import { hoursToday } from "./people";
import { createProduct } from "./products";
import { sharesOf } from "./work";

it.each([0, 0.2, 0.5])("reserves employer hours only on workdays with side share %s", (v) => {
  const s = newGame(7);
  s.start = new Date(1996, 0, 1).toISOString();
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
    founder.hours = hoursToday(s, founder);
    const shares = sharesOf(s, founder);
    const hours = (kind: string) => founder.hours * (shares.find((x) => x.target.kind === kind)?.share ?? 0);
    expect(hours("employer")).toBeCloseTo(day === 1 ? 8 : 0);
    expect(hours("product")).toBeCloseTo((day === 1 ? 10 : 8) * v);
    if (day !== 1) expect(s.today.jobShare).toBe(0);
  }
});
