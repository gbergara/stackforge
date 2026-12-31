// [#321] Repeatable public performance fixtures (no real player saves): 100–1,000-person companies and a 5M row
// harness live in workforceBench.ts. Shared by the Node benchmark and the browser/Safari baseline.
import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
import { newGame } from "../src/engine";
import { veteran } from "../src/engine/state";
import { makePerson } from "../src/engine/hiring";
import { createProduct } from "../src/engine/products";

export const PERF_ROLES = [
  "backend",
  "frontend",
  "fullstack",
  "support",
  "support",
  "marketer",
  "sales",
  "ops",
  "qa",
  "designer",
  "accountant",
  "recruiter",
] as const;

export function fixture(people: number, seed = 77) {
  const s = veteran(newGame(seed));
  s.savings += 3000;
  registerNow(s, "Perf", "llc");
  s.cash = 5e7;
  act(s, { t: "bank" });
  const office = {
    id: "big",
    city: "bcn",
    kind: "office",
    name: "Big HQ",
    m2: 4000,
    desks: 400,
    rent: 40000,
    cond: 80,
    price: 8_000_000,
    expires: 1e9,
  } as never;
  s.officeMarket.push(office);
  act(s, { t: "leaseOffice", id: "big" });
  const products = ["A", "B", "C", "D"].map((n) =>
    createProduct(s, {
      name: "P" + n,
      cat: "saas",
      model: "sub",
      stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
      features: ["Invoicing"],
    } as never),
  );
  const staff = [];
  for (let i = 0; i < people; i++) {
    const p = makePerson(
      s,
      { name: `S${i} Q`, cc: "ES", sk: [40 + (i % 40), 30, 30, 40], techs: ["PHP", "MySQL"], trait: "Calm" },
      PERF_ROLES[i % PERF_ROLES.length] as never,
      2500,
    );
    p.hired = s.day - 400;
    s.people.push(p);
    staff.push(p);
  }
  s.teams[0].members = s.people.filter((p) => p.founder).map((p) => p.id);
  for (let i = 0; i < staff.length; i += 12)
    s.teams.push({
      id: "sq" + i,
      name: "Squad " + i / 12,
      color: "#888",
      members: staff.slice(i, i + 12).map((p) => p.id),
      alloc: [{ target: { kind: "product", id: products[(i / 12) % products.length].id }, share: 1 }],
    } as never);
  act(s, { t: "autoOrgs" } as never);
  for (const p of products) act(s, { t: "launch", id: p.id } as never);
  for (let d = 0; d < 30; d++) tick(s);
  return s;
}
