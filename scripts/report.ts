import { act, tick } from "../src/testPlay";
import { registerNow } from "../src/engine/incorporation";
// Plays the game from zero with two simple strategies over several seeds and writes the results as JSON
// for the playthrough report page. Usage: npx vite-node scripts/report.ts [years] [seeds]
import { writeFileSync } from "node:fs";
import { newGame, dateStr, type GameState } from "../src/engine";
import { gigPayFor, offerEta, teamMeetsBar } from "../src/engine/contracts";
import { usedPCs } from "../src/engine/gear";
import { myRevenue, rankAtRev } from "../src/engine/ranking";
import type { RoleId } from "../src/engine/types";

const years = +(process.argv[2] || 10),
  seeds = (process.argv[3] || "11,12,13").split(",").map(Number);
const ROLES: RoleId[] = [
  "backend",
  "support",
  "marketer",
  "frontend",
  "sales",
  "backend",
  "qa",
  "designer",
  "ops",
  "backend",
  "accountant",
  "recruiter",
];
type Snap = {
  d: string;
  y: number;
  cash: number;
  savings: number;
  people: number;
  users: number;
  mrr: number;
  rev: number;
  rank: number;
  rep: number;
  skill: number;
};
type Run = {
  strategy: string;
  seed: number;
  city: string;
  snaps: Snap[];
  events: { d: string; k: string; t: string }[];
  end: Record<string, unknown>;
};

function play(seed: number, strat: "solo" | "grow" | "job"): Run {
  const grow = strat === "grow",
    jobFirst = strat === "job";
  const s: GameState = newGame(seed);
  const run: Run = {
    strategy: grow ? "Grower" : jobFirst ? "Job first" : "Solo",
    seed,
    city: s.home?.city ?? "bcn",
    snaps: [],
    events: [],
    end: {},
  };
  const ev = (k: string, t: string) => run.events.push({ d: dateStr(s), k, t });
  const pc =
    usedPCs(s)
      .filter((u) => u.g.form === "laptop")
      .sort((a, b) => a.price - b.price)[0] ?? usedPCs(s)[0];
  if (pc) ev("buy", `${act(s, { t: "buyUsed", id: pc.g.id })} (€${pc.price})`);
  let built = false,
    hires = 0,
    nextHire = 0;
  for (let d = 0; d < years * 365; d++) {
    // Job first: work at a company for four years, saving, then go solo
    const employed = jobFirst && s.day < 365 * 4;
    if (employed) {
      if (s.jobOffer) {
        const o = s.jobOffer;
        act(s, { t: "acceptJob" });
        if (s.employment) ev("job", `Took a job at ${o.client} for €${o.salary}/month`);
      } else if (!s.employment && d % 7 === 0 && !s.applications.length) {
        const o = [...s.jobBoard].sort((a, b) => (b.salary ?? 0) - (a.salary ?? 0))[0];
        if (o) act(s, { t: "applyJob", id: o.id });
      } else if (
        s.employment &&
        d % 182 === 0 &&
        s.jobBoard.some((o) => (o.salary ?? 0) > s.employment!.salary * 1.15) &&
        !s.applications.length
      ) {
        const o = [...s.jobBoard].sort((a, b) => (b.salary ?? 0) - (a.salary ?? 0))[0];
        act(s, { t: "applyJob", id: o.id });
      }
    } else if (jobFirst && s.employment) {
      const c = s.employment.client;
      act(s, { t: "quitJob" });
      ev("job", `Quit ${c} to go solo, with €${Math.round(s.savings)} saved`);
    }
    if (!employed && !s.employment && s.contracts.length === 0) {
      const ok = s.offers
        .filter((o) => o.kind === "gig" && teamMeetsBar(s, "t0", o).ok && offerEta(s, o, "t0", built ? 0.7 : 1) <= o.dl)
        .sort((a, b) => gigPayFor(s, b) / b.d - gigPayFor(s, a) / a.d)[0];
      if (ok) {
        const r = act(s, { t: "takeOffer", id: ok.id, team: "t0", share: built ? 0.7 : 1 });
        if (s.gigsDone < 3 || s.gigsDone % 10 === 0)
          ev("gig", `Took “${ok.title}” for €${Math.round(gigPayFor(s, ok))}${/signed/.test(r) ? "" : ` (${r.slice(0, 60)})`}`);
      }
    }
    if (!employed && !built && (s.company ? s.cash : s.savings) > 4000) {
      const r = act(s, {
        t: "newProduct",
        name: "Ledgerly",
        cat: "saas",
        model: "sub",
        stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
        features: ["Invoicing", "Reports"],
        team: "t0",
      } as never);
      built = s.products.length > 0;
      if (built) ev("product", "Started building Ledgerly, an invoicing app");
      else if (d % 90 === 0) ev("note", `Couldn't start a product: ${r}`);
    }
    if (!employed && !s.company && s.gigsDone >= 3 && s.savings > 1500) {
      registerNow(s, grow ? "Growco" : "Soloco", "llc");
      act(s, { t: "bank" });
      ev("company", "Registered a company and opened a business account");
    }
    const p = s.products[0];
    if (p?.stage === "beta" && s.day - (p.betaDay ?? 0) > 45) {
      act(s, { t: "launch", id: p.id });
      ev("launch", "Launched Ledgerly");
    }
    if (s.jobOffer && !employed) act(s, { t: "declineJob" });
    // put your own money in when the company runs low (a real founder would, before it goes under)
    if (s.company && s.bank && s.cash < 1500 && s.savings > 6000) {
      const amt = Math.min(10000, Math.round(s.savings - 3000));
      act(s, { t: "invest", amt });
      ev("invest", `Put €${amt} of their own money into the company`);
    }
    if (s.company && d % 365 === 0) {
      const me = s.people.find((x) => x.founder)!;
      const v = s.cash > 60000 ? 2400 : s.cash > 30000 ? 1600 : s.cash > 12000 ? 900 : 0;
      if (me.salary !== v) {
        act(s, { t: "mySalary", v });
        ev("pay", `Pays themself €${v} a month`);
      }
    }
    // Grower: hire one person at a time while there's a year of their pay in the bank
    if (grow && s.company && s.bank && d >= nextHire && s.people.length < 40) {
      const pay = s.people.reduce((a, x) => a + x.salary, 0);
      if (!s.jobs.length && s.cash > 6 * (2600 + pay) && s.products[0]?.stage === "live") {
        const role = ROLES[hires % ROLES.length];
        act(s, { t: "postJob", role, lvl: 1, sal: 2600, remote: "remote", lang: "", chan: "board", team: "t0" });
      }
      for (const j of s.jobs) {
        const a = [...j.apps].sort((x, y) => y.sk.reduce((m, v) => m + v, 0) - x.sk.reduce((m, v) => m + v, 0))[0];
        if (a) {
          const n0 = s.people.length;
          act(s, { t: "hire", job: j.id, app: a.id, salary: Math.round(a.ask * 1.1) });
          if (s.people.length > n0) {
            hires++;
            nextHire = d + 60;
            ev("hire", `Hired ${a.name} (${j.role}, ${a.cc})`);
          }
        }
      }
    }
    const f0 = s.feed.length > 0 ? s.feed[0] : null;
    tick(s);
    if (s.feed[0] && s.feed[0] !== f0 && (s.feed[0].type === "bad" || s.feed[0].type === "good") && run.events.length < 400)
      ev(s.feed[0].type, s.feed[0].title);
    if (s.day % 30 === 0) {
      const rev = myRevenue(s).ttm;
      run.snaps.push({
        d: dateStr(s),
        y: 1998 + s.day / 365,
        cash: Math.round(s.cash),
        savings: Math.round(s.savings),
        people: s.people.length,
        users: Math.round(s.products.reduce((a, q) => a + q.users, 0)),
        mrr: Math.round(s.products.reduce((a, q) => a + q.mrr, 0)),
        rev: Math.round(rev),
        rank: Math.round(rankAtRev(s, rev)),
        rep: Math.round(s.rep),
        skill: Math.round(s.people[0].sk[0]),
      });
    }
  }
  const q = s.products[0];
  run.end = {
    date: dateStr(s),
    cash: Math.round(s.cash),
    savings: Math.round(s.savings),
    people: s.people.length,
    gigs: s.gigsDone,
    product: q ? { stage: q.stage, users: Math.round(q.users), mrr: q.mrr, rating: q.rating, ver: q.ver.join(".") } : null,
    company: s.company?.name ?? null,
    rank: run.snaps.at(-1)?.rank,
  };
  return run;
}
const runs: Run[] = [];
for (const seed of seeds)
  for (const g of ["solo", "grow", "job"] as const) {
    const t = Date.now();
    runs.push(play(seed, g));
    console.log(`seed ${seed} ${g}: ${(Date.now() - t) / 1000}s`, JSON.stringify(runs.at(-1)!.end));
  }
writeFileSync("shots/report.json", JSON.stringify({ years, made: new Date().toISOString(), runs }));
