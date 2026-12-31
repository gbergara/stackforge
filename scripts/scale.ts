import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
// Scale test: a 300-person company for a year. Timing and invariants at the size real players reach. Bug hunting only.
import { newGame } from "../src/engine";
import { veteran } from "../src/engine/state";
import { makePerson } from "../src/engine/hiring";
import { createProduct } from "../src/engine/products";
import { desksUsed, officeCap } from "../src/engine/offices";
const s = veteran(newGame(+(process.argv[2] ?? 77)));
s.savings += 3000;
registerNow(s, "Scale", "llc");
s.cash = 5e7;
act(s, { t: "bank" });
const l = { id: "big", city: "bcn", kind: "office", name: "Big HQ", m2: 4000, desks: 400, rent: 40000, cond: 80, expires: 1e9 } as never;
s.officeMarket.push(l);
act(s, { t: "leaseOffice", id: "big" });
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
const prods = ["A", "B", "C", "D"].map((n) =>
  createProduct(s, {
    name: "P" + n,
    cat: "saas",
    model: "sub",
    stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
    features: ["Invoicing"],
  } as never),
);
for (let i = 0; i < 300; i++) {
  const p = makePerson(
    s,
    { name: `S${i} Q`, cc: "ES", sk: [40 + (i % 40), 30, 30, 40], techs: ["PHP", "MySQL"], trait: "Calm" },
    ROLES[i % ROLES.length] as never,
    2500,
  );
  p.hired = s.day - 400;
  s.people.push(p);
  s.teams[0].members.push(p.id);
}
if (!process.env.ONE) {
  // realistic structure: squads of 12 on the products
  const staff0 = s.people.filter((p) => !p.founder);
  s.teams[0].members = s.teams[0].members.filter((id) => s.people.find((p) => p.id === id)?.founder);
  for (let i = 0; i < staff0.length; i += 12) {
    const tid = "sq" + i;
    s.teams.push({
      id: tid,
      name: "Squad " + i / 12,
      color: "#888",
      members: staff0.slice(i, i + 12).map((p) => p.id),
      alloc: [{ target: { kind: "product", id: prods[(i / 12) % 4].id }, share: 1 }],
    } as never);
  }
} else s.teams[0].alloc = prods.map((p) => ({ target: { kind: "product", id: p.id }, share: 0.25 })) as never;
act(s, { t: "autoOrgs" } as never);
for (const p of prods) act(s, { t: "launch", id: p.id } as never);
const issues = new Set<string>();
const t0 = Date.now();
let slow = 0,
  worst = 0;
for (let d = 0; d < +(process.env.DAYS ?? 365); d++) {
  const a = Date.now();
  tick(s);
  const ms = Date.now() - a;
  worst = Math.max(worst, ms);
  if (ms > 200) slow++;
  if (d % 30 === 0) {
    const inTeams = s.teams.flatMap((t) => t.members);
    if (new Set(inTeams).size !== inTeams.length) issues.add("person in two teams");
    for (const o of s.offices) if (desksUsed(s, o) > officeCap(s, o) + 0.01) issues.add(`over capacity ${o.name}`);
    for (const p of s.people) if (!Number.isFinite(p.morale) || !Number.isFinite(p.salary)) issues.add("non-finite person");
    if (!Number.isFinite(s.cash)) issues.add("non-finite cash");
  }
}
const staff = s.people.filter((p) => !p.founder);
console.log(`year: ${((Date.now() - t0) / 1000).toFixed(1)}s, worst day ${worst}ms, days > 200ms: ${slow}`);
console.log(
  `staff ${staff.length}, teams ${s.teams.length}, orgs ${(s.orgs ?? []).length}, jobs ${s.jobs.length}, exits ${(s.exits ?? []).length} (${JSON.stringify((s.exits ?? []).reduce((a: Record<string, number>, x) => ((a[x.kind] = (a[x.kind] ?? 0) + 1), a), {}))}), morale ${Math.round(staff.reduce((a, p) => a + p.morale, 0) / staff.length)}, cash ${Math.round(s.cash)}, feed ${s.feed.length}, open decisions ${s.feed.filter((f) => f.choices && !f.done).length}`,
);
console.log("issues:", [...issues].join(", ") || "none");
console.log("save size:", Math.round(JSON.stringify(s).length / 1024), "kB");
const open = s.feed.filter((f) => f.choices && !f.done);
const byT: Record<string, number> = {};
for (const f of open) {
  const k = f.title.replace(/[A-Z][a-z]+ [A-Z]\.?\w*|S\d+ Q|\d+/g, "#");
  byT[k] = (byT[k] ?? 0) + 1;
}
console.log(
  Object.entries(byT)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([k, v]) => `${v}× ${k}`)
    .join("\n"),
);
const sz = (x: unknown) => Math.round(JSON.stringify(x ?? null).length / 1024);
console.log(
  "top fields:",
  Object.entries(s)
    .map(([k, v]) => [k, sz(v)] as const)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k, v]) => `${k} ${v}k`)
    .join(", "),
);
const pf: Record<string, number> = {};
for (const p of s.people) for (const [k, v] of Object.entries(p)) pf[k] = (pf[k] ?? 0) + JSON.stringify(v ?? null).length;
console.log(
  "person fields:",
  Object.entries(pf)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k, v]) => `${k} ${Math.round(v / 1024)}k`)
    .join(", "),
);
const ef: Record<string, number> = {};
for (const p of s.exits ?? []) for (const [k, v] of Object.entries(p)) ef[k] = (ef[k] ?? 0) + JSON.stringify(v ?? null).length;
console.log(
  "exit fields:",
  Object.entries(ef)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([k, v]) => `${k} ${Math.round(v / 1024)}k`)
    .join(", "),
);
if (process.env.DUMP) {
  const { serialize } = await import("../src/engine");
  (await import("node:fs")).writeFileSync(process.env.DUMP, "window.BIG = " + JSON.stringify(serialize(s)) + ";");
  console.log("dumped");
}
