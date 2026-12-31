import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
import { ranking, worldRevenue, fmtRev, fmtRank, stageOf } from "../src/engine/ranking";
import { shares } from "../src/engine/rivals";
// Bug sweep: long headless games checking the whole state for NaN/Infinity, negatives and broken references.
import { newGame, type GameState } from "../src/engine";
import { veteran } from "../src/engine/state";
import { gigPayFor, teamMeetsBar } from "../src/engine/contracts";
import { makePerson } from "../src/engine/hiring";
const STACK = { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" };
const ROLES = ["backend", "frontend", "support", "marketer", "sales", "ops", "designer", "fullstack"] as const;

const bad = new Map<string, string>();
function walk(o: unknown, path: string, s: GameState) {
  if (typeof o === "number") {
    if (!Number.isFinite(o)) {
      const k = path.replace(/\[\d+\]/g, "[]");
      if (!bad.has(k)) bad.set(k, `${o} at day ${s.day}`);
    }
    return;
  }
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) {
    o.forEach((v, i) => walk(v, `${path}[${i}]`, s));
    return;
  }
  for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`, s);
}
function checks(s: GameState): string[] {
  const out: string[] = [];
  const ids = new Set(s.people.map((p) => p.id));
  for (const t of s.teams) {
    for (const m of t.members) if (!ids.has(m)) out.push(`team ${t.name} has missing member`);
    const tot = t.alloc.reduce((a, x) => a + x.share, 0);
    if (t.alloc.length && Math.abs(tot - 1) > 0.02) out.push(`team ${t.name} alloc sums ${tot.toFixed(3)}`);
    for (const a of t.alloc) {
      if (a.target.kind === "product" && !s.products.some((p) => p.id === (a.target as { id: string }).id))
        out.push("alloc to missing product");
      if (a.target.kind === "contract" && !s.contracts.some((c) => c.id === (a.target as { id: string }).id))
        out.push("alloc to missing contract");
    }
  }
  const inTeams = s.teams.flatMap((t) => t.members);
  if (new Set(inTeams).size !== inTeams.length) out.push("person in two teams");
  for (const p of s.products) {
    if (p.users < 0) out.push(`${p.name} users<0`);
    if ((p.paying ?? 0) > p.users + 1) out.push(`${p.name} paying>users`);
    if (p.bugs < 0) out.push(`${p.name} bugs<0`);
  }
  for (const p of s.people) {
    if (p.morale < 0 || p.morale > 100) out.push(`morale out of range ${p.morale}`);
    if (p.salary < 0) out.push("salary<0");
    if (p.office && !s.offices.some((o) => o.id === p.office)) out.push(`${p.name} in missing office`);
    if (p.mentor && !ids.has(p.mentor)) out.push("mentor gone");
  }
  return out;
}
const issues = new Map<string, number>();
for (const seed of process.argv[2] ? process.argv[2].split(",").map(Number) : [1, 2, 3, 7, 11, 42]) {
  const s: GameState = veteran(newGame(seed));
  s.savings += 2000;
  registerNow(s, "Scan", "llc");
  s.cash = 250000;
  act(s, { t: "bank" });
  act(s, { t: "cowork" });
  act(s, { t: "setDesks", id: s.offices[0].id, n: 12 });
  act(s, { t: "newTeam", name: "Clients" } as never);
  for (let i = 0; i < 7; i++) {
    const p = makePerson(
      s,
      {
        name: `N${i} X`,
        cc: i % 3 ? "ES" : "PL",
        sk: [40 + i * 5, 30, 30, 40],
        techs: ["PHP", "MySQL", "HTML/CSS", "JavaScript", "Linux"],
        trait: "Calm",
      },
      ROLES[i] as never,
      2200,
    );
    p.hired = s.day - 200;
    s.people.push(p);
    s.teams[i < 5 ? 0 : 1].members.push(p.id);
  }
  if (s.teams[1]) act(s, { t: "teamFocus", team: s.teams[1].id, clients: true });
  let built = 0;
  for (let d = 0; d < +(process.argv[3] || 8) * 365; d++) {
    const ct = s.teams[1]?.id ?? "t0";
    if (s.contracts.length < 2) {
      const ok = s.offers.filter((o) => teamMeetsBar(s, ct, o).ok).sort((a, b) => gigPayFor(s, b) - gigPayFor(s, a))[0];
      if (ok) act(s, { t: "takeOffer", id: ok.id, team: ct, share: 1 });
    }
    if (built < 3 && s.day > built * 300) {
      const r = act(s, {
        t: "newProduct",
        name: "P" + built,
        cat: (["saas", "community", "shop"] as const)[built],
        model: "sub",
        stack: STACK,
        features: ["Invoicing"],
        team: "t0",
      } as never);
      if (d < 2) console.log("newProduct:", r);
      built++;
    }
    if (s.day === 900 && s.products[0]) act(s, { t: "sellProduct", id: s.products[0].id } as never);
    if (s.day === 1400 && s.products[1]) act(s, { t: "shutDown", id: s.products[1].id } as never);
    if (s.day % 200 === 50 && s.people[3]) act(s, { t: "raise", id: s.people[3].id, pct: 5 });
    if (s.day % 365 === 100)
      for (const p of s.people) if (!p.founder) act(s, { t: "promote", id: p.id, salary: Math.round(p.salary * 1.1) });
    if (s.cash < 20000) s.cash += 100000;
    for (const p of s.products) if (p.stage === "beta" && s.day - (p.betaDay ?? 0) > 45) act(s, { t: "launch", id: p.id });
    if (s.jobOffer) act(s, { t: "declineJob" });
    // hire from inbound applicants when cash allows
    if (s.day % 45 === 3 && s.people.length < 12) {
      const a = (s.inbound ?? [])[0];
      if (a) act(s, { t: "hireInbound", id: a.id, team: "t0" } as never);
    }
    for (const f of s.feed) if (f.choices && !f.done && s.day - f.day > 3) act(s, { t: "resolve", feed: f.id, choice: 0 } as never);
    if (d % 1095 === 0 && s.world) {
      const rows = ranking(s),
        me = rows.find((x) => x.me);
      console.log(
        `  world ${new Date(+new Date(1998, 0, 1) + s.day * 864e5).getFullYear()}: ${fmtRev(worldRevenue(s))}; top ${rows
          .slice(0, 4)
          .map((x) => `${x.name} ${fmtRev(x.rev)} ${x.heads}p`)
          .join(
            ", ",
          )}; #10 ${fmtRev(rows[9].rev)}, #100 ${fmtRev(rows[99].rev)}, #250 ${fmtRev(rows[249]?.rev ?? 0)}; me ${me ? fmtRank(me.rank) + " " + fmtRev(me.rev) + " " + stageOf(s).l : "-"}; megas in markets ${(
          s.rivals ?? []
        )
          .filter((x) => x.parent)
          .map((x) => x.name)
          .join("/")}`,
      );
    }
    try {
      tick(s);
    } catch (e) {
      const k = "CRASH " + (e as Error).message;
      issues.set(k, (issues.get(k) ?? 0) + 1);
      break;
    }
    if (d % 30 === 0) {
      walk(s, "s", s);
      for (const i of checks(s)) issues.set(i, (issues.get(i) ?? 0) + 1);
    }
  }
  {
    const j = JSON.stringify(s);
    const top = Object.entries(s)
      .map(([k, v]) => [k, JSON.stringify(v ?? null).length] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    console.log(`SAVE SIZE ${(j.length / 1e6).toFixed(2)} MB`, top.map(([k, n]) => `${k} ${(n / 1e3).toFixed(0)}k`).join(", "));
  }
  for (const p of s.products)
    console.log(
      "  market",
      p.name,
      p.cat,
      shares(s, p.cat)
        .map((x) => `${x.name}${x.mine ? "*" : ""} ${(x.share * 100).toFixed(0)}% a${x.a.toFixed(2)} u${Math.round(x.users)}`)
        .join(" | "),
      "rating",
      p.rating,
    );
  {
    const outRep = (s.repLog ?? []).filter((e) => /outage/.test(e.why)).reduce((x, e) => x + e.d, 0),
      gigRep = (s.repLog ?? []).filter((e) => /Delivered/.test(e.why)).reduce((x, e) => x + e.d, 0);
    for (const p of s.products)
      if (p.stage !== "dev") {
        const inc = p.incidents ?? [];
        console.log(
          `  reliability ${p.name}: ${inc.length} incidents, ${inc.reduce((x, i) => x + i.h, 0).toFixed(1)} h down, uptime30 ${(p.uptime * 100).toFixed(2)}%, SLA misses ${p.slaMiss ?? 0}, ops ${p.gtm.ops.toFixed(2)}, rating ${p.rating}`,
        );
      }
    console.log(`  reputation ${s.rep.toFixed(1)}: outages ${outRep.toFixed(1)}, deliveries ${gigRep.toFixed(1)}`);
    const by: Record<string, number> = {};
    for (const e of s.repLog ?? []) {
      const k = e.why.replace(/\d[\d.,]*/g, "#").slice(0, 40);
      by[k] = (by[k] ?? 0) + e.d;
    }
    console.log(
      "  reputation by reason:",
      Object.entries(by)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 5)
        .map(([k, v]) => `${k} ${v.toFixed(1)}`)
        .join(" | "),
      "· log total",
      (s.repLog ?? []).reduce((a, e) => a + e.d, 0).toFixed(1),
    );
  }
  console.log(
    `seed ${seed}: ${s.people.length} people, ${s.products.length} products (${s.products.map((p) => p.stage + " " + Math.round(p.users)).join(", ")}), retired ${(s.retired ?? []).length}, gigs ${s.gigsDone}, cash ${Math.round(s.cash)}`,
  );
}
console.log("NON-FINITE:", [...bad.entries()].slice(0, 30));
console.log("ISSUES:", [...issues.entries()]);
