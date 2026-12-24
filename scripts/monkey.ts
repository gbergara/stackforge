import { CITIES } from "../src/engine/data/offices";
import { CATS } from "../src/engine/data/categories";
import { year } from "../src/engine/core";
import { multiple } from "../src/engine/funding";
import { mrr } from "../src/engine/ledger";
import { gigPayFor, offerEta, teamMeetsBar } from "../src/engine/contracts";
import { registerNow } from "../src/engine/incorporation";
import { listCompany, marketCap } from "../src/engine/market";
import { providerById } from "../src/engine/employment";
import { usedPCs } from "../src/engine/gear";
import { burn, hasEntity, workCountry } from "../src/engine/ledger";
import { windUp } from "../src/engine/insolvency";
import { TECHS } from "../src/engine/research";
import { openable } from "../src/engine/accounts";
// Monkey test: random valid actions every day + invariant checks. Bug hunting only.
import { act as engineAct, newGame, tick, type GameState } from "../src/engine";
import { veteran } from "../src/engine/state";
import { jobMarket, makePerson } from "../src/engine/hiring";
import { serialize, deserialize } from "../src/engine/state";
import { desksUsed, officeCap } from "../src/engine/offices";
import { GEAR, PERKS } from "../src/engine/data/gear";
import { LENDERS } from "../src/engine/data/finance";
import { HOMES } from "../src/engine/data/life";
import { setLang } from "../src/i18n/core";
// LANG=es plays in Spanish: the game must come out exactly the same in every language
if (process.env.SF_LANG) setLang(process.env.SF_LANG);
const log: string[] = [];
// [bot log] every action the bot takes, by name and arguments, so a failure can be traced and replayed. BOTLOG=dir
// writes, per seed, the full action log and the game state at the first issue (CI attaches them to a failed run).
const full: string[] = [];
let cur: GameState | null = null,
  snap: string | null = null;
const act = (s: GameState, a: Parameters<typeof engineAct>[1]) => {
  const r = engineAct(s, a);
  full.push(`d${s.day} ${JSON.stringify(a)} → ${String(r ?? "").slice(0, 120)}`);
  return r;
};
let cashN = 0;
/** run f and check cash moved exactly as much as the ledger recorded */
const net = (s: GameState) => {
  const b = s.books,
    v = (o: Record<string, number>) => Object.values(o).reduce((a, x) => a + x, 0);
  return (
    v(b.rev) -
    v(b.exp) +
    (b.exp["Depreciation|Equipment"] ?? 0) +
    Object.entries(b.exp)
      .filter(([k]) => /Depreciation|Accrued|Provision/.test(k) && k !== "Depreciation|Equipment")
      .reduce((a, [, x]) => a + x, 0) +
    b.fin
  );
};
/** run f and check cash moved exactly as the books did (revenue − costs + financing) */
function audited(s: GameState, what: string, seed: number, f: () => unknown) {
  const c0 = s.cash,
    sv0 = s.savings,
    b0 = s.books,
    n0 = net(s),
    cap0 = s.books.capex;
  const r = f();
  if (!s.company || s.books !== b0) return r; // month closed: new books
  const dc = s.cash - c0,
    db = net(s) - n0,
    dcap = s.books.capex - cap0;
  const ok = [db, db - dcap].some((x) => Math.abs(dc - x) < 0.5) || Math.abs(s.cash + s.savings - c0 - sv0 - db) < 0.5;
  if (!ok) {
    cashN++;
    const k = `CASH≠BOOKS after ${what}`;
    if (!issues.has(k)) note(k, `seed ${seed} day ${s.day}: cash ${dc.toFixed(2)}, books ${db.toFixed(2)}, capex ${dcap.toFixed(2)}`);
  }
  return r;
}
const ROLES = [
  "backend",
  "frontend",
  "support",
  "marketer",
  "sales",
  "ops",
  "designer",
  "fullstack",
  "accountant",
  "recruiter",
  "lawyer",
  "qa",
] as const;
const issues = new Map<string, string>();
const note = (k: string, d: string) => {
  if (!issues.has(k)) {
    issues.set(k, d + "\n      last: " + full.slice(-6).join(" | "));
    if (cur && !snap) snap = serialize(cur);
  }
};
let R = 1;
const rnd = () => (R = (R * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = <T>(a: T[]): T | undefined => (a.length ? a[Math.floor(rnd() * a.length)] : undefined);
function bad(o: unknown, path: string, out: string[]) {
  if (typeof o === "number") {
    if (!Number.isFinite(o)) out.push("non-finite " + path.replace(/\[\d+\]/g, "[]"));
    return;
  }
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) {
    o.forEach((v, i) => bad(v, `${path}[${i}]`, out));
    return;
  }
  for (const [k, v] of Object.entries(o)) bad(v, `${path}.${k}`, out);
}
function checks(s: GameState): string[] {
  const out: string[] = [];
  if (s.stock) {
    const tot = (s.cap ?? []).reduce((a, x) => a + x.pct, 0);
    if (Math.abs(tot - 100) > 0.5) out.push(`cap table adds up to ${tot.toFixed(2)}% after a share change`);
    if (!(s.stock.price > 0) || !Number.isFinite(s.stock.price)) out.push(`share price ${s.stock.price}`);
  }
  for (const [ex, v] of Object.entries(s.mkt?.lvl ?? {})) if (!(v > 0) || !Number.isFinite(v)) out.push(`${ex} index at ${v}`);
  const ids = new Set(s.people.map((p) => p.id)),
    offs = new Set(s.offices.map((o) => o.id));
  for (const t of s.teams) {
    for (const m of t.members) if (!ids.has(m)) out.push(`team has missing member`);
    const tot = t.alloc.reduce((a, x) => a + x.share, 0);
    if (t.alloc.length && tot > 0.001 && Math.abs(tot - 1) > 0.02) out.push(`team alloc sums ${tot.toFixed(2)}`);
  }
  // [M123] employment invariants
  for (const p of s.people) {
    if (p.founder) continue;
    if (p.eng === "eor" && !providerById(p.eor)) out.push("EOR person without a provider");
    if (p.eng !== "eor" && p.eor) out.push("non-EOR person keeps a provider");
    if (p.eng === "freelance" && p.until == null) out.push("freelancer without an end date");
    if (p.eng === "employee" && s.entities && !hasEntity(s, workCountry(s, p), false))
      out.push(`employee in ${workCountry(s, p)} with no entity`);
  }
  if (s.entities && new Set(s.entities.map((e) => e.cc)).size !== s.entities.length) out.push("duplicate entity");
  if (s.company && s.entities && !s.entities.some((e) => e.kind === "hq")) out.push("no HQ entity");
  const inTeams = s.teams.flatMap((t) => t.members);
  if (new Set(inTeams).size !== inTeams.length) out.push("person in two teams");
  for (const p of s.people) {
    if (!inTeams.includes(p.id) && !(p.role === "ceo" || p.role === "coo" || (p.track === "mgr" && p.level >= 5)))
      out.push("person in no team"); // C-levels lead departments, outside teams if (p.office && !offs.has(p.office)) out.push("person in missing office"); if (p.salary < 0) out.push("salary<0"); for (const k of ["mentor", "mgr", "manager"] as const) { const v = (p as unknown as Record<string, unknown>)[k]; if (typeof v === "string" && v && !ids.has(v)) out.push(`person.${k} points to someone gone`); }
    if (p.morale < 0 || p.morale > 100) out.push("morale range");
  }
  if (s.offices.length && !offs.has(s.hq)) out.push("hq missing");
  for (const o of s.offices) {
    const n = desksUsed(s, o),
      c = officeCap(s, o);
    if (n > c + 0.01)
      out.push(`office over capacity (${o.kind}${o.renoUntil && s.day < o.renoUntil ? ", renovating" : ""}${o.sublet ? ", sublet" : ""})`);
    if (o.sublet && o.sublet.desks > o.desks) out.push("sublet more than desks");
  }
  for (const j of s.jobs) {
    if (j.team && !s.teams.some((t) => t.id === j.team)) out.push("job for missing team");
    if (j.office && !offs.has(j.office)) out.push("job for missing office");
  }
  for (const f of s.feed)
    if (f.choices && !f.done)
      for (const c of f.choices) {
        const a = c.action as { id?: string; t: string };
        if (["retain", "acceptResignation", "promote", "letGo", "keepIntern"].includes(a.t) && a.id && !ids.has(a.id) && s.day - f.day > 8)
          out.push("open decision about gone person " + a.t);
      }
  if (s.budget)
    for (const k of Object.keys(s.budget.lines))
      if (k.startsWith("team:") && !s.teams.some((t) => "team:" + t.name === k || "team:" + t.id === k)) {
        /* renamed teams */
      }
  for (const pr of s.products) {
    if (pr.users < 0) out.push("users<0");
    if ((pr.paying ?? 0) > pr.users + 1) out.push("paying>users");
    if (pr.bugs < 0) out.push("bugs<0");
  }
  if (new Set(s.feed.map((f) => f.id)).size !== s.feed.length) out.push("duplicate feed id");
  bad(s, "s", out);
  return out;
}
/** more on an invariant failure, to reproduce it */
function detail(s: GameState, i: string): string {
  const inTeams = new Set(s.teams.flatMap((t) => t.members));
  if (i.includes("over capacity"))
    return (
      " " +
      s.offices
        .filter((o) => desksUsed(s, o) > officeCap(s, o) + 0.01)
        .map(
          (o) =>
            `${o.name} [${o.kind}] desks ${o.desks} cap ${officeCap(s, o)} used ${desksUsed(s, o)} reno ${o.renoUntil ?? "-"} sublet ${o.sublet?.desks ?? 0} people ${s.people
              .filter((p) => p.office === o.id)
              .map((p) => (p.founder ? "F" : "") + (p.mode ?? "onsite")[0])
              .join("")}`,
        )
        .join("; ")
    );
  if (i.includes("no team"))
    return (
      " " +
      s.people
        .filter((p) => !inTeams.has(p.id))
        .map(
          (p) =>
            `${p.name} ${p.role} L${p.level} ${p.track} hired ${p.hired} rd ${p.rd ?? ""} founder ${!!p.founder} notice ${p.notice ?? ""}`,
        )
        .join("; ") +
      " | log " +
      log.slice(-12).join(" | ")
    );
  return "";
}
const seeds = (process.argv[2] ?? "1,2,3").split(",").map(Number),
  years = +(process.argv[3] ?? 6),
  FRESH = process.argv[4] === "fresh";
// [#150] BOT=ceo: a player that decides by search instead of at random, with the same checks and no free cash.
//  - routine (rules): launch betas after six weeks, accept a term sheet, interview applicants and hire the strongest,
//    keep a two-engineer client-work team on the best-paying job it can finish in time, lease desks when they run out,
//    a support and on-call team once something is live, the autopilots (features from requests, R&D, sales).
//  - decisions (flat Monte Carlo search, Browne et al. 2012, "A Survey of Monte Carlo Tree Search Methods", IEEE TCIAIG
//    4(1), §2.3 / §5.1): each month every candidate (nothing, a hire by role, a product by category, each live product's
//    price ±20%, letting the newest person go, pitching investors) is applied to a copy of the game, which is played
//    CEO_H days forward with the routine; the copy keeps the game's seeded randomness, so every candidate meets the same
//    luck (common random numbers). The score is equity value: cash + ARR × the year's revenue multiple (the game's own
//    valuation), minus a large penalty if the company went under. The best candidate is played for real.
const CEO = process.env.BOT === "ceo",
  CEO_H = +(process.env.CEO_H ?? 180);
type Act = (s: GameState, a: never) => unknown;
function ceoRoutine(s: GameState, d: number, A: Act) {
  if (!s.company) return;
  const months = s.cash / Math.max(1, burn(s));
  for (const p of s.products.filter((x) => x.stage === "beta" && s.day - (x.betaDay ?? 0) > 45)) A(s, { t: "launch", id: p.id } as never);
  if (s.termSheet) A(s, { t: "termSheet", a: "accept" } as never);
  if (d % 7) return;
  for (const j of s.jobs) {
    for (const a of j.apps.filter((x) => x.signal == null).slice(0, 3)) A(s, { t: "interview", job: j.id, app: a.id } as never);
    const best = [...j.apps].filter((x) => x.signal != null).sort((x, y) => y.signal! - x.signal!)[0];
    if (best && j.apps.length >= 3) A(s, { t: "hire", job: j.id, app: best.id, salary: best.ask } as never);
  }
  let ct = s.teams.find((t) => t.name === "Client work");
  if (!ct && s.people.length >= 3) {
    A(s, { t: "newTeam", name: "Client work" } as never);
    ct = s.teams.find((t) => t.name === "Client work");
    for (const p of s.people.filter((x) => !x.founder && ["backend", "frontend", "fullstack"].includes(x.role)).slice(0, 2))
      if (ct) A(s, { t: "moveMember", person: p.id, team: ct.id } as never);
  }
  if (ct?.members.length && !s.contracts.some((c) => (c as { team?: string }).team === ct!.id)) {
    const team = ct.id,
      ok = s.offers
        .filter((o) => teamMeetsBar(s, team, o).ok && offerEta(s, o, team, 1) <= o.dl)
        .sort((x, y) => gigPayFor(s, y) / y.d - gigPayFor(s, x) / x.d)[0];
    if (ok) A(s, { t: "takeOffer", id: ok.id, team, share: 1 } as never);
  }
  if (d % 30) return;
  if (!s.autoClients?.on) A(s, { t: "autoClients", v: { on: true } } as never);
  for (const p of s.products.filter((x) => !x.autoPick)) A(s, { t: "autoPick", id: p.id, v: true } as never);
  if (!s.research?.auto) A(s, { t: "rdSettings", auto: true, time: 0.1 } as never);
  if (s.products.some((p) => p.stage === "live") && s.people.length >= 8 && !s.teams.some((t) => t.duties?.includes("support")))
    A(s, { t: "newDutyTeam", name: "Support", duties: ["support", "sre"] } as never);
  const cap = s.offices.reduce((a, o) => a + officeCap(s, o), 0),
    used = s.offices.reduce((a, o) => a + desksUsed(s, o), 0);
  if (cap - used < 2 && months > 6) {
    const l = [...s.officeMarket].sort((x, y) => (x.rent ?? 0) - (y.rent ?? 0)).find((x) => x.via);
    if (l) A(s, { t: "leaseOffice", id: l.id } as never);
  }
}
/** The candidate decisions this month, as actions (an empty list = do nothing). */
function ceoCandidates(s: GameState, d: number): { l: string; a: object[] }[] {
  const out: { l: string; a: object[] }[] = [{ l: "nothing", a: [] }];
  if (s.jobs.length < 2)
    for (const role of [...new Set([s.people.some((p) => p.role === "sales") ? "fullstack" : "sales", "fullstack", "support", "marketer"])])
      out.push({
        l: "hire " + role,
        a: [
          {
            t: "postJob",
            role,
            lvl: 1,
            sal: Math.round(jobMarket(s, { lvl: 1, remote: "hybrid", role, office: s.hq })),
            remote: "hybrid",
            lang: "en",
            chan: "board",
            team: s.teams[0].id,
            office: s.hq,
          },
        ],
      });
  if (!s.products.some((p) => p.stage !== "live")) {
    const yr = year(s),
      cats = (Object.keys(CATS) as (keyof typeof CATS)[]).filter(
        (c) => (CATS[c] as { from?: number }).from! <= yr && CATS[c].features?.length,
      );
    for (const cat of [cats[((d / 30) % cats.length) | 0], cats[(((d / 30) * 7 + 3) % cats.length) | 0]])
      out.push({
        l: "product " + cat,
        a: [
          {
            t: "newProduct",
            name: "C" + d,
            cat,
            model: CATS[cat].b2b
              ? "sub"
              : cat === "website" || cat === "community"
                ? "ads"
                : cat === "game" || cat === "desktop"
                  ? "once"
                  : "freemium",
            stack: s.products.at(-1)?.stack ?? { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
            features: CATS[cat].features.slice(0, 3).map((f) => (typeof f === "string" ? f : (f as { n: string }).n)),
            team: s.teams[0].id,
          },
        ],
      });
  }
  for (const p of s.products.filter((x) => x.stage === "live" && x.price > 0))
    for (const f of [0.8, 1.2])
      out.push({ l: `price ${p.name} ×${f}`, a: [{ t: "price", id: p.id, price: Math.round(p.price * f * 100) / 100 }] });
  const newest = [...s.people].filter((x) => !x.founder).sort((x, y) => (y.hired ?? 0) - (x.hired ?? 0))[0];
  if (newest) out.push({ l: "let go " + newest.role, a: [{ t: "letGo", id: newest.id }] });
  if (!s.termSheet) out.push({ l: "pitch", a: [{ t: "pitch" }] });
  return out;
}
const equity = (s: GameState) => (s.company ? s.cash + mrr(s) * 12 * multiple(s) : -1e9);
function ceoDay(s: GameState, d: number) {
  ceoRoutine(s, d, act as Act);
  if (process.env.CEOLOG && d % 365 === 0)
    console.log(
      `y${year(s)} cash ${Math.round(s.cash)} burn ${Math.round(burn(s))} people ${s.people.length} products ${s.products.map((p) => `${p.cat}:${p.stage}:${Math.round(p.users)}u:€${Math.round(p.mrr)}`).join(" ")}`,
    );
  if (!s.company || d % 30 !== 15) return;
  const base = serialize(s);
  let best = { l: "nothing", a: [] as object[], v: -Infinity };
  for (const c of ceoCandidates(s, d)) {
    const x = deserialize(base);
    for (const a of c.a) engineAct(x, a as never);
    for (let k = 1; k <= CEO_H && x.company; k++) {
      ceoRoutine(x, d + k, engineAct as Act);
      tick(x);
    }
    const v = equity(x);
    if (v > best.v) best = { ...c, v };
  }
  for (const a of best.a) act(s, a as never);
  if (process.env.CEOLOG && best.a.length) console.log(`d${d} ${best.l} (equity in ${CEO_H} days ${Math.round(best.v)})`);
}
const dumps: string[] = [];
for (const seed of seeds) {
  R = seed * 7919;
  // each seed starts in its own city (the same one every run), Barcelona being only the game's default; CITY=id picks one
  const city = process.env.CITY ?? CITIES[(seed * 2654435761) % CITIES.length].id;
  const s: GameState = FRESH ? newGame(seed, city) : veteran(newGame(seed, city));
  console.log(`seed ${seed} starts in ${CITIES.find((c) => c.id === city)?.l ?? city}`);
  full.length = 0;
  snap = null;
  cur = s;
  const issues0 = issues.size;
  // [bot] a player takes more space only when the desks run short (or now and then, to keep leasing tested)
  const needDesks = () => {
    const cap = s.offices.reduce((a, o) => a + officeCap(s, o), 0),
      used = s.offices.reduce((a, o) => a + desksUsed(s, o), 0);
    return !s.offices.length || cap - used < 3 || rnd() < 0.03;
  };
  if (!FRESH) {
    s.savings += 3000;
    registerNow(s, "Monkey", "llc");
    s.cash = 300000;
    act(s, { t: "bank" });
    act(s, { t: "cowork" });
  }
  if (!FRESH && s.offices[0]) s.offices[0].desks = Math.max(s.offices[0].desks, 8); // the setup's 6 hires need desks
  for (let i = 0; i < (FRESH || CEO ? 0 : 6); i++) {
    const p = makePerson(
      s,
      { name: `M${i} Y`, cc: ["ES", "PL", "EE"][i % 3], sk: [50, 40, 40, 50], techs: ["PHP", "MySQL"], trait: "Calm" },
      ROLES[i] as never,
      2000,
    );
    p.hired = s.day - 200;
    s.people.push(p);
    s.teams[0].members.push(p.id);
  }
  const counts: Record<string, number> = {};
  for (let d = 0; d < years * 365; d++) {
    const A: (() => unknown)[] = [
      // a new team once the others average three people or more (or now and then, to keep it tested)
      () =>
        (s.people.length >= 3 * s.teams.length || rnd() < 0.05) &&
        act(s, { t: "newTeam", name: pick(["Finance", "People", "Growth", "Support", "Platform", "Core"])! }),
      () => {
        const t = pick(s.teams.slice(1));
        if (t) act(s, { t: "deleteTeam", id: t.id });
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder)),
          t = pick(s.teams);
        if (p && t) act(s, { t: "moveMember", person: p.id, team: t.id });
      },
      () => {
        const t = pick(s.teams);
        if (t) act(s, { t: "renameTeam", id: t.id, name: pick(["Alpha", "Finance", "Ops crew", "People"])! });
      },
      // hiring like a growing company: market pay (±20%), and more often while there's a year of costs in the bank
      ...[0, 1, 2].map(() => () => {
        const t = pick(s.teams),
          months = s.cash / Math.max(1, burn(s));
        if (!t || (months < 12 && rnd() < 0.8)) return;
        const role = pick([...ROLES])!,
          lvl = Math.floor(rnd() * 4),
          remote = pick(["onsite", "hybrid", "remote"] as const)!,
          office = pick(s.offices)?.id;
        act(s, {
          t: "postJob",
          role,
          lvl,
          sal: Math.round(jobMarket(s, { lvl, remote, role, office }) * (0.8 + rnd() * 0.4)),
          remote,
          lang: "en",
          chan: "board",
          team: t.id,
          office,
        } as never);
      }),
      () => {
        const j = pick(s.jobs),
          a = j && pick(j.apps);
        if (j && a)
          act(s, {
            t: rnd() < 0.5 ? "interview" : "hire",
            job: j.id,
            app: a.id,
            salary: a.ask * (0.8 + rnd() * 0.6),
            eng: rnd() < 0.5 ? undefined : pick(["employee", "eor", "contractor", "freelance"] as const),
          } as never);
      },
      // [M128] second-hand computers
      // [M134] markets: index funds, picking an exchange, and (once listed, or forced listed now and then) trading
      () =>
        act(s, {
          t: "investIndex",
          ex: pick(["nasdaq", "ibex", "dax", "ftse"])!,
          amt: rnd() < 0.6 ? Math.round(rnd() * 3000) : -Math.round(rnd() * 3000),
        }),
      () => act(s, { t: "ipoEx", ex: pick(["nasdaq", "ibex", "dax", "ftse"])! }),
      () => {
        if (s.company && !s.stock && rnd() < 0.05) {
          if (s.company.form !== "corp") registerNow(s, s.company.name, "corp"); // [#151] only a corporation can list
          s.cap ??= [{ n: "You", pct: 100, color: "#fff" }];
          if (!s.cap.some((x) => x.n === "Public shareholders")) {
            s.cap = s.cap.map((x) => ({ ...x, pct: x.pct * 0.85 }));
            s.cap.push({ n: "Public shareholders", pct: 15, color: "#5ad49a" });
          }
          listCompany(s, 2e8, "ES");
        }
      },
      () => {
        if (s.stock) {
          const r = rnd();
          if (r < 0.25) act(s, { t: "sellShares", pct: rnd() * 0.2 });
          else if (r < 0.5) act(s, { t: "buyback", amt: Math.round(s.cash * rnd() * 0.2) });
          else if (r < 0.75) act(s, { t: "offering", amt: Math.round(marketCap(s) * rnd() * 0.2) });
          else act(s, { t: "dividend", v: pick([0, 0.1, 0.25])! });
        }
      },
      () => {
        const u = usedPCs(s);
        if (u.length) act(s, { t: "buyUsed", id: u[Math.floor(rnd() * u.length)].g.id, who: pick(s.people)?.id });
      },
      // [M125] estate agents
      () =>
        act(s, {
          t: rnd() < 0.5 ? "homeBrief" : "officeBrief",
          ag: pick(["barrio", "cardinal", "atlas", "relocate", "pisoya", "brickdata"])!,
          deal: pick(["buy", "rent"] as const)!,
          cc: pick(["ES", "DE", "PL"])!,
          city: pick([undefined, "bcn", "ber"]),
          max: pick([undefined, 900, 2500, 300000]),
          minSize: pick([undefined, 8, 60]),
          minCond: pick([undefined, 50]),
          w: { price: 2, morale: 1, cond: 1, size: 1 },
        }),
      () => {
        const b = pick((s.briefs ?? []).filter((x) => !x.done));
        if (b) act(s, { t: "cancelBrief", id: b.id });
      },
      () => {
        const l = pick((s.homeMarket ?? []).filter((x) => x.via));
        if (l) act(s, { t: "moveHome", id: l.type, buy: l.sale, lid: l.id });
      },
      () => {
        const l = pick(s.officeMarket.filter((x) => x.via));
        if (l && needDesks()) act(s, { t: "leaseOffice", id: l.id });
      },
      // [M123] employment: entities, EOR plans, contract changes
      () => act(s, { t: "openEntity", cc: pick(["DE", "PL", "FR", "US", "PT", "RO"])! }),
      () => {
        const e = pick((s.entities ?? []).filter((x) => x.kind === "sub"));
        if (e) act(s, { t: "closeEntity", cc: e.cc });
      },
      () =>
        act(s, {
          t: "eorPlan",
          id: pick(["meridian", "globehire", "borderless", "anywhere", "lowfee"])!,
          plan: pick(["monthly", "annual", "close"] as const)!,
        }),
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "setEng", id: p.id, eng: pick(["employee", "eor", "contractor", "freelance"] as const)! });
      },
      () => {
        const p = pick(s.people.filter((x) => x.eng === "freelance"));
        if (p) act(s, { t: "renewFreelance", id: p.id });
      },
      () => {
        const p = pick(s.people.filter((x) => x.eng === "contractor"));
        if (p) act(s, { t: "setCman", id: p.id, provider: pick([undefined, "borderless", "anywhere"]) });
      },
      () => {
        const j = pick(s.jobs);
        if (j) act(s, { t: "closeJob", id: j.id });
      },
      () => {
        const a = pick(s.inbound),
          t = pick(s.teams);
        if (a && t) act(s, { t: "hireInbound", id: a.id, team: t.id, salary: a.ask * 1.2 } as never);
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        // let people go mostly when money is short (under six months of costs), now and then otherwise
        if (p && s.people.length > 9 && rnd() < (s.cash < 6 * burn(s) ? 0.5 : 0.03)) act(s, { t: "letGo", id: p.id });
      },
      () => {
        // [#81] acquisitions: buy (merged or kept), cut a subsidiary's staff, review people who came with one
        const r = rnd(),
          d = pick(s.world?.deals ?? []),
          x = pick(s.subs ?? []),
          p = pick(s.people.filter((q) => q.acquired != null && !q.acqKept));
        if (r < 0.3 && d && s.cash > d.price * 2) act(s, { t: "buyCompany", id: d.id, merge: rnd() < 0.5 });
        else if (r < 0.5 && x) act(s, { t: "trimSub", id: x.id, n: 1 + Math.floor(rnd() * x.heads * 0.3) });
        else if (r < 0.6 && x) act(s, { t: "mergeSub", id: x.id });
        else if (p) act(s, rnd() < 0.7 ? { t: "keepAcquired", id: p.id } : { t: "letGo", id: p.id });
      },
      () => {
        // [#118] other accounts: open, transfer, choose what they pay, close
        const ac = s.paccts ?? [],
          ids = ["main", ...ac.map((x) => x.id)],
          r = rnd();
        if (r < 0.25) {
          const c = pick(openable(s));
          const b = c && pick(c.banks);
          if (c && b) act(s, { t: "openAcct", bank: b.id, cc: c.cc });
        } else if (r < 0.6 && ac.length) act(s, { t: "transfer", from: pick(ids)!, to: pick(ids)!, amt: Math.round(rnd() * 3000) });
        else if (r < 0.9 && ac.length)
          act(s, {
            t: "setRoute",
            what: pick(["pay", "living", ...((s.props ?? []) as { id: string }[]).map((p) => p.id)])!,
            id: pick(ids)!,
          });
        else if (ac.length) act(s, { t: "closeAcct", id: pick(ac)!.id });
      },
      () => {
        const pr = pick((s.props ?? []) as { id: string }[]);
        if (pr) act(s, { t: pick(["letProp", "stopLetting", "moveIntoProp", "payPropLoan"] as const)!, id: pr.id } as never);
      },
      () => {
        const l = pick((s.homeMarket ?? []).filter((x) => x.sale));
        if (l)
          act(s, {
            t: "buyToLet",
            type: l.type,
            down: 0.3 + rnd() * 0.7,
            years: 25,
            lid: l.id,
            use: rnd() < 0.5 ? "let" : "empty",
          } as never);
      },
      () => {
        const l = pick(s.officeMarket ?? []);
        if (l && needDesks()) act(s, { t: rnd() < 0.6 ? "leaseOffice" : "buyOffice", id: l.id, desks: 6 } as never);
      },
      () => {
        // like a player: give up an office nobody sits in before one people use
        const rest = s.offices.filter((x) => x.id !== s.hq),
          empty = rest.filter((x) => !desksUsed(s, x));
        const o = pick(empty.length ? empty : rest);
        if (o) act(s, { t: "leaveOffice", id: o.id });
      },
      () => {
        const o = pick(s.offices);
        if (o) act(s, { t: "makeHQ", id: o.id });
      },
      () => {
        const p = pick(s.people),
          o = pick(s.offices);
        if (p && o) act(s, { t: "assignOffice", person: p.id, office: o.id });
      },
      () => {
        const a = pick(s.offices),
          b = pick(s.offices);
        if (a && b && a !== b) act(s, { t: "moveEveryone", from: a.id, to: b.id });
      },
      () => {
        const o = pick(s.offices);
        if (o) act(s, { t: "sublet", office: o.id, who: "X", desks: 2, rent: 500, months: 12 } as never);
      },
      () => {
        const o = pick(s.offices.filter((x) => x.sublet));
        if (o) act(s, { t: "endSublet", id: o.id });
      },
      () => {
        const o = pick(s.offices);
        if (o) act(s, { t: "setDesks", id: o.id, n: Math.floor(rnd() * 20) });
      },
      () => act(s, { t: "agentSearch", cc: pick(["ES", "PL", "EE", "UA", "DE"])! }),
      () => {
        const k = pick(Object.keys(s.budget?.lines ?? {}));
        if (k) act(s, { t: "budgetLine", k, v: rnd() * 20000 });
      },
      () =>
        act(s, {
          t: "delegate",
          key: pick([
            "vacation",
            "promotions",
            "headcount",
            "budget",
            "payreview",
            "retention",
            "hiring",
            "probation",
            "employment",
          ] as const)!,
          v: rnd() < 0.7,
        }),
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "workMode", id: p.id, mode: pick(["onsite", "hybrid", "remote"] as const)! });
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "promote", id: p.id, salary: p.salary * 1.1 } as never);
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "toManagement", id: p.id });
      },
      () => {
        const t = pick(s.teams);
        if (t)
          act(s, { t: "teamDuties", team: t.id, duties: [pick(["build", "support", "growth", "ops", "finance", "people"])!] } as never);
      },
      () => {
        const f = pick(s.feed.filter((x) => x.choices && !x.done));
        if (f) act(s, { t: "resolve", feed: f.id, choice: Math.floor(rnd() * f.choices!.length) });
      },
      () => {
        const f = pick(s.feed.filter((x) => x.mail));
        if (f) act(s, { t: "readMail", id: f.id });
      },
      () => {
        if (s.products.length < 3)
          act(s, {
            t: "newProduct",
            name: "P" + d,
            cat: pick(["saas", "community", "shop"] as const)!,
            model: "sub",
            stack: { backend: "php", frontend: "ssr", client: "none", db: "mysql", host: "closet" },
            features: ["Invoicing"],
            team: s.teams[0].id,
          } as never);
      },
      () => {
        const p = pick(s.products.filter((x) => x.stage === "beta"));
        if (p) act(s, { t: "launch", id: p.id });
      },
      () => {
        const o = pick(s.offers),
          t = pick(s.teams);
        if (o && t && s.contracts.length < 3) act(s, { t: "takeOffer", id: o.id, team: t.id, share: 0.5 });
      },
      () => {
        const p = pick(s.products);
        if (p && rnd() < 0.1) act(s, { t: "shutDown", id: p.id });
      },
      () => {
        const t = pick(s.teams),
          pr = pick(s.products);
        if (t && pr) act(s, { t: "setAlloc", team: t.id, alloc: [{ target: { kind: "product", id: pr.id }, share: 1 }] } as never);
      },
      () => {
        const t = pick(s.teams);
        if (t) act(s, { t: "teamMode", team: t.id, manual: rnd() < 0.5 });
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "raise", id: p.id, pct: Math.round(rnd() * 15) });
      },
      () => {
        const L = pick(LENDERS);
        if (L) act(s, { t: "applyLoan", lid: L.id, amt: L.min + rnd() * (L.max - L.min) * 0.3, term: L.terms[0] });
      },
      () => {
        const l = pick(s.loans);
        if (l) act(s, { t: "repayLoan", id: l.id });
      },
      () => {
        const p = pick(s.people),
          g = pick(GEAR);
        if (p && g) act(s, { t: "buyGear", who: p.id, id: g.id });
      },
      () => {
        const g = pick(PERKS);
        if (g) act(s, { t: "buyPerk", id: g.id });
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "train", id: p.id, kind: pick(["books", "course", "conf"] as const)!, sk: Math.floor(rnd() * 4) });
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder)),
          o = pick(s.offices);
        if (p && o) act(s, { t: "relocate", id: p.id, office: o.id, salary: p.salary * (0.8 + rnd() * 0.5) });
      },
      () => {
        const p = pick(s.people.filter((x) => x.notice != null));
        if (p) act(s, { t: "retain", id: p.id, pct: 10 + rnd() * 20 });
      },
      () => act(s, { t: "closure", from: s.day + 10, days: 5 + Math.floor(rnd() * 10) }),
      () => act(s, { t: "myVacation", days: 5 }),
      () => act(s, { t: "mySalary", v: Math.round(rnd() * 4000) }),
      () => act(s, { t: rnd() < 0.5 ? "invest" : "withdraw", amt: rnd() * 5000 }),
      () => {
        const r = pick(s.receivables);
        if (r) act(s, { t: "remindInvoice", id: (r as { id: string }).id });
      },
      () => {
        const p = pick(s.products);
        if (p) act(s, { t: "priorities", id: p.id, features: rnd(), bugs: rnd(), debt: rnd() });
      },
      () => {
        const p = pick(s.products.filter((x) => x.stage === "live"));
        if (p && rnd() < 0.1) act(s, { t: "sellProduct", id: p.id });
      },
      () => {
        const o = pick(s.offices);
        if (o) act(s, { t: "renovate", id: o.id, k: pick(["light", "full"] as const)! });
      },
      () => act(s, { t: "founderLead", v: rnd() < 0.6 }),
      () => act(s, { t: "promoRounds", months: pick([[], [2], [2, 8], [0, 3, 6, 9]])! }),
      () => {
        const t = pick(TECHS);
        if (t) act(s, { t: "research", id: t.id });
      },
      () => {
        const p = pick(s.people);
        if (p) act(s, { t: "setRd", id: p.id, on: Math.random() < 0.6 });
      },
      () => act(s, { t: "payReview", budget: Math.round(rnd() * 8) }),
      () => {
        const h = pick(HOMES);
        if (h) act(s, { t: "moveHome", id: h.id, buy: rnd() < 0.3, years: 25, down: 0.2 } as never);
      },
      () => act(s, { t: "sched", days: pick(["wk", "six", "all"] as const), hours: 6 + Math.floor(rnd() * 5) }),
      () => act(s, { t: "prospect" }),
      () => act(s, { t: "register", name: "Fresh Co", form: pick(["sole", "llc"] as const)! }),
      () => act(s, { t: "bank" }),
      () => needDesks() && act(s, { t: "cowork" }),
      () => needDesks() && act(s, { t: "office" }),
      () => act(s, { t: pick(["acceptJob", "counterJob", "declineJob", "quitJob"] as const)! }),
      () => {
        const o = pick(s.jobBoard ?? []);
        if (o) act(s, { t: "applyJob", id: (o as { id: string }).id } as never);
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder));
        if (p) act(s, { t: "poach", id: p.id, sal: p.salary * 1.2 });
      },
      () => {
        const p = pick(s.people.filter((x) => !x.founder)),
          m = pick(s.people);
        if (p && m && p !== m) act(s, { t: "mentor", id: p.id, mentor: m.id } as never);
      },
    ];
    const n = CEO ? 1 : rnd() < 0.3 ? 1 + Math.floor(rnd() * 3) : 0;
    for (let i = 0; i < n; i++) {
      const k = CEO ? -1 : Math.floor(rnd() * A.length);
      counts[k] = (counts[k] ?? 0) + 1;
      try {
        const pre = new Set(checks(s));
        const r = audited(s, "action #" + k, seed, () => (CEO ? ceoDay(s, d) : A[k]()));
        for (const i of checks(s))
          if (!pre.has(i))
            note(
              "AFTER ACTION #" + k + ": " + i,
              `seed ${seed} day ${s.day} → ${String(r ?? "")}${detail(s, i)} | hq ${s.hq} offices ${s.offices.map((o) => o.id + ":" + o.kind + ":" + officeCap(s, o)).join(",")} | in it: ${s.people.filter((p) => p.office === s.offices.at(-1)?.id).length} explicit, ${s.people.filter((p) => !p.office).length} unset`,
            );
        log.push(`d${s.day}#${k}:${String(r ?? "").slice(0, 40)}`);
        if (log.length > 50) log.shift();
      } catch (e) {
        note("ACTION CRASH #" + k + " " + (e as Error).message, `seed ${seed} day ${s.day} ${(e as Error).stack?.split("\n")[1]}`);
      }
    }
    if (!CEO && s.company && s.cash < 30000) s.cash += 100000;
    if (!CEO && !s.company && s.savings < 500 && d % 60 === 0) s.savings += 3000;
    if (process.env.BROKE && d === 300 && s.company) {
      s.cash -= 5e6;
      windUp(s);
    } // force a wind-up, to test the game after it
    if (!s.company && Math.abs(s.cash) > 0.01) note("pre-company cash not 0", `seed ${seed} day ${s.day}: ${s.cash}`);
    if (s.savings < -0.01 && !s.company && !s.pastCos?.length)
      /* a sole trader answers for a wound-up company's debts */ note(
        "savings went negative before a company",
        `seed ${seed} day ${s.day}: ${s.savings.toFixed(0)}`,
      );
    try {
      audited(s, "tick", seed, () => tick(s));
    } catch (e) {
      note("TICK CRASH " + (e as Error).message, `seed ${seed} day ${s.day} ${(e as Error).stack?.split("\n").slice(1, 3).join(" ")}`);
      break;
    }
    if (d === 0) for (const p of s.people) if (p.office) p.mode = "remote";
    {
      const pre = d % 15 === 0 ? new Set<string>() : null;
      void pre;
    }
    if (d % 15 === 0) for (const i of checks(s)) note(i, `seed ${seed} day ${s.day}${detail(s, i)}`);
    if (d % 400 === 0) {
      try {
        const t = deserialize(serialize(s));
        if (!t || t.day !== s.day) note("save roundtrip", `seed ${seed}`);
      } catch (e) {
        note("save crash " + (e as Error).message, "");
      }
    }
  }
  dumps.push(serialize(s));
  if (process.env.BOTLOG) {
    const fs = await import("node:fs");
    fs.mkdirSync(process.env.BOTLOG, { recursive: true });
    fs.writeFileSync(`${process.env.BOTLOG}/seed${seed}-actions.log`, full.join("\n") + "\n");
    if (snap && issues.size > issues0) fs.writeFileSync(`${process.env.BOTLOG}/seed${seed}-state-at-first-issue.json`, snap);
    fs.writeFileSync(`${process.env.BOTLOG}/seed${seed}-end-state.json`, serialize(s));
    // what the bot found (empty when the seed is clean), so the archive says why it failed
    fs.writeFileSync(`${process.env.BOTLOG}/seed${seed}-issues.txt`, [...issues].map(([k, v]) => `${k} → ${v}`).join("\n") + "\n");
    console.log(`bot log for seed ${seed} in ${process.env.BOTLOG}/`);
  }
  console.log(
    `seed ${seed}: ${s.people.length} people, ${s.teams.length} teams, ${s.offices.length} offices, ${s.products.length} products, mail ${s.feed.filter((f) => f.mail).length}, cash ${Math.round(s.cash)}, savings ${Math.round(s.savings)}, rep ${s.rep.toFixed(2)}, wound up ${s.pastCos?.length ?? 0} ${JSON.stringify(s.pastCos?.map((c) => c.form + ":" + c.debt) ?? [])}, insolvent now ${s.insolv?.deadline ? "yes" : "no"}`,
  );
}
console.log("ISSUES:");
for (const [k, v] of issues) console.log(" ", k, "→", v);
console.log("cash mismatches:", cashN);
if (process.env.DUMP) {
  const fs = await import("node:fs"); // + a fresh game outside Spain: the pre-company screens (registration, Paperwork, Personal → Equipment) for the UI and axe sweeps
  fs.writeFileSync(process.env.DUMP, "window.STATES = " + JSON.stringify([serialize(newGame(7, "lis")), ...dumps]) + ";");
}
// STRICT=1 (CI): fail the run on any issue or cash mismatch
if (process.env.STRICT && (issues.size || cashN)) process.exit(1);
