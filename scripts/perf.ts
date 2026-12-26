// [#321] Repeatable public fixtures and engine timings for current-player performance. No real player saves are read.
// Usage: npx vite-node scripts/perf.ts [sizes e.g. 100,300,500,1000] [days]
import { registerNow } from "../src/engine/incorporation";
import { act, deserialize, newGame, serialize, tick } from "../src/engine";
import { insights } from "../src/engine/insights";
import { veteran } from "../src/engine/state";
import { makePerson } from "../src/engine/hiring";
import { createProduct } from "../src/engine/products";
import { deptBoost } from "../src/engine/exec";
import { teamNeeds, teamNeedsContext } from "../src/engine/leadership";
import { peopleCare } from "../src/engine/hr";

const sizes = (process.argv[2] ?? "100,300,500,1000").split(",").map(Number);
const days = Number(process.argv[3] ?? 30);
const ROLES = [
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

function fixture(people: number, seed = 77) {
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
      ROLES[i % ROLES.length] as never,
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
const pct = (a: number[], p: number) => {
  const b = [...a].sort((x, y) => x - y);
  return b[Math.min(b.length - 1, Math.ceil((p / 100) * b.length) - 1)];
};
const ms = (fn: () => unknown, n = 5) => {
  const t = performance.now();
  for (let i = 0; i < n; i++) fn();
  return (performance.now() - t) / n;
};
console.log(JSON.stringify({ node: process.version, days, fixtureVersion: 1 }));
for (const people of sizes) {
  const s = fixture(people);
  const raw = serialize(s);
  const tickTimes: number[] = [];
  for (let d = 0; d < days; d++) {
    const t = performance.now();
    tick(s);
    tickTimes.push(performance.now() - t);
  }
  const sorted = [...tickTimes].sort((a, b) => a - b);
  const charToBytes = (c: number) => (c < 128 ? 1 : c < 2048 ? 2 : 3);
  let jsonBytes = 0;
  for (let i = 0; i < raw.length; i++) jsonBytes += charToBytes(raw.charCodeAt(i));
  console.log(
    JSON.stringify({
      people,
      stateKB: Math.round(jsonBytes / 1024),
      serializeMs: +ms(() => serialize(s), 3).toFixed(2),
      deserializeMs: +ms(() => deserialize(raw), 2).toFixed(2),
      insightsMs: +ms(() => insights(s), 3).toFixed(2),
      tickMeanMs: +(tickTimes.reduce((a, x) => a + x, 0) / tickTimes.length).toFixed(2),
      tickP95Ms: +pct(sorted, 95).toFixed(2),
      tickMaxMs: +Math.max(...tickTimes).toFixed(2),
      deptBoostAllMs: +ms(() => s.people.map((p) => deptBoost(s, p)), 3).toFixed(2),
      teamNeedsFreshMs: +ms(() => s.teams.map((t) => teamNeeds(s, t)), 3).toFixed(2),
      teamNeedsSharedMs: +ms(() => {
        const ctx = teamNeedsContext();
        s.teams.map((t) => teamNeeds(s, t, ctx));
      }, 3).toFixed(2),
      peopleCareMs: +ms(() => peopleCare(s), 3).toFixed(2),
    }),
  );
}
