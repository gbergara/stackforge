import { CITIES } from "../src/engine/data/offices";
import { CATS } from "../src/engine/data/categories";
import { hypeFactor, stackQuality } from "../src/engine/products";
import { migrationOptions, qualityWith } from "../src/engine/migration";
import type { StackGroup } from "../src/engine/data/tech";
import { year } from "../src/engine/core";
import { multiple } from "../src/engine/funding";
import { mrr } from "../src/engine/ledger";
import { gigPayFor, offerEta, teamMeetsBar } from "../src/engine/contracts";
import { registerNow } from "../src/engine/incorporation";
import { checks } from "./invariants";
import { listCompany, marketCap } from "../src/engine/market";
import { usedPCs } from "../src/engine/gear";
import { burn } from "../src/engine/ledger";
import { windUp } from "../src/engine/insolvency";
import { TECHS } from "../src/engine/research";
import { openable } from "../src/engine/accounts";
import { advise, playKey } from "../src/engine/advice";
import { ceoOf, ceoSkill, hasExecTeam, mySeat } from "../src/engine/exec";
import { canLeadStrategy, csoPay, review, reviewFee, REVIEWS, strategist } from "../src/engine/strategist";
import { TOP_MGR, topRole } from "../src/engine/data/people";
// Monkey test: random valid actions every day + invariant checks. Bug hunting only.
import { act as engineAct, dateStr, newGame, tick, type GameState } from "../src/engine";
import { veteran } from "../src/engine/state";
import { jobMarket, makePerson } from "../src/engine/hiring";
import { deskNeed, roomIn } from "../src/engine/offices";
import { serialize, deserialize } from "../src/engine/state";
import { desksUsed, officeCap } from "../src/engine/offices";
import { GEAR, PERKS } from "../src/engine/data/gear";
import { lendersNow } from "../src/engine/finance";
import { HOMES } from "../src/engine/data/life";
import { setLang } from "../src/i18n";
import { ShadowWorkforceMonitor } from "../src/engine/workforceShadow";
import { FEATURES } from "../src/engine/features";
// LANG=es plays in Spanish: the game must come out exactly the same in every language
if (process.env.SF_LANG) setLang(process.env.SF_LANG);
if (process.env.CUTOVER) FEATURES.workforceCutover = true;
const log: string[] = [];
// [bot log] every action the bot takes, by name and arguments, so a failure can be traced and replayed. BOTLOG=dir
// writes, per seed, the full action log and the game state at the first issue (CI attaches them to a failed run).
const full: string[] = [];
let cur: GameState | null = null,
  snap: string | null = null;
// DZYGAR=1: the same game on Dzygar, compared after every action and every day
const duo = process.env.DZYGAR ? await import("./dzygarTwin") : null;
// RULES=dzygar: the bot plays as the screens do, on Dzygar alone (its own shortcuts are taken into account)
const rules = process.env.RULES === "dzygar" ? await import("../src/ui/rules") : null;
await rules?.startRules();
if (rules && rules.rulesOn() !== "Dzygar") throw new Error("the rules on Dzygar aren't built: npm run build:rules");
const act = (s: GameState, a: Parameters<typeof engineAct>[1]) => {
  rules?.changedByHand();
  const r = rules ? rules.play(s, a) : duo ? duo.both(s, a, () => engineAct(s, a) ?? "") : engineAct(s, a);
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
  "pm",
  "security",
  "sre",
  "dba",
  "mobile",
  "coo",
  "cso",
  "ceo",
] as const;
const shadow = process.env.SHADOW ? new ShadowWorkforceMonitor("float64") : null;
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
//    luck (common random numbers). The score is equity value: cash + a year's revenue × the year's revenue multiple (the
//    game's own valuation), minus a large penalty if the company went under. The best candidate is played for real.
const CEO = process.env.BOT === "ceo",
  CEO_H = +(process.env.CEO_H ?? 180);
type Act = (s: GameState, a: never) => unknown;
/** Hybrid when head office has a desk for them, counting the posts already hiring (the game's own check in postJob),
 *  remote when it doesn't: don't post a job the game will refuse. */
const deskMode = (s: GameState) => {
  const hq = s.offices.find((o) => o.id === s.hq);
  return !s.offices.length || (hq && roomIn(s, hq) >= deskNeed("hybrid")) ? "hybrid" : "remote";
};
function ceoRoutine(s: GameState, d: number, A: Act) {
  // after a wind-up, start again: a new company from the founder's savings, as a player would
  if (!s.company) {
    if (d % 30 === 0 && s.savings > 5000 && !s.incorp) {
      registerNow(s, "Phoenix " + year(s), "llc");
      A(s, { t: "bank" } as never);
      A(s, { t: "invest", amt: Math.round(s.savings * 0.6) } as never);
      A(s, { t: "cowork" } as never);
    }
    return;
  }
  const months = s.cash / Math.max(1, burn(s));
  for (const p of s.products.filter((x) => x.stage === "beta" && s.day - (x.betaDay ?? 0) > 45)) A(s, { t: "launch", id: p.id } as never);
  if (s.termSheet) A(s, { t: "termSheet", a: "accept" } as never);
  if (d % 7) return;
  for (const j of s.jobs) {
    for (const a of j.apps.filter((x) => x.signal == null).slice(0, 3)) A(s, { t: "interview", job: j.id, app: a.id } as never);
    const best = [...j.apps].filter((x) => x.signal != null).sort((x, y) => y.signal! - x.signal!)[0];
    if (best && j.apps.length >= 3) A(s, { t: "hire", job: j.id, app: best.id, salary: best.counter ?? best.ask } as never);
  }
  let ct = s.teams.find((t) => t.name === "Client work");
  if (!ct && s.people.length >= 3) {
    A(s, { t: "newTeam", name: "Client work" } as never);
    ct = s.teams.find((t) => t.name === "Client work");
  }
  // an empty client-work team (made before there were engineers, or after they left) gets two
  if (ct && !ct.members.length) {
    const spare = (x: { id: string }) => {
      const t = s.teams.find((k) => k.members.includes(x.id));
      return (
        !t?.alloc.some((a) => a.target.kind === "product") ||
        t.members
          .filter((m) => m !== x.id)
          .some((m) => ["backend", "frontend", "fullstack"].includes(s.people.find((q) => q.id === m)?.role ?? ""))
      );
    };
    for (const p of s.people.filter((x) => !x.founder && ["backend", "frontend", "fullstack"].includes(x.role) && spare(x)).slice(0, 2))
      if (ct) A(s, { t: "moveMember", person: p.id, team: ct.id } as never);
  }
  // with the sales autopilot on, it alone takes jobs (it checks the team's limit and other work's deadlines)
  if (!s.autoClients?.on && ct?.members.length && !s.contracts.some((c) => (c as { team?: string }).team === ct!.id)) {
    const team = ct.id,
      ok = s.offers
        .filter((o) => teamMeetsBar(s, team, o).ok && offerEta(s, o, team, 1) <= o.dl)
        .sort((x, y) => gigPayFor(s, y) / y.d - gigPayFor(s, x) / x.d)[0];
    if (ok) A(s, { t: "takeOffer", id: ok.id, team, share: 1 } as never);
  }
  // someone left: a product team or the client-work team without an engineer advertises for one straight away
  {
    const isEng = (id: string) => ["backend", "frontend", "fullstack"].includes(s.people.find((q) => q.id === id)?.role ?? "");
    const need = s.teams.find(
      (t) => (t.name === "Client work" || t.alloc.some((x) => x.target.kind === "product")) && !t.members.some(isEng),
    );
    const open = s.jobs.some((j) => ["backend", "frontend", "fullstack"].includes(j.role)),
      waiting = (s.permits ?? []).some((x) => x.kind === "hire");
    if (need && !open && !waiting && s.jobs.length < 3 && s.cash > 3 * burn(s))
      A(s, {
        t: "postJob",
        role: "fullstack",
        lvl: 1,
        sal: Math.round(jobMarket(s, { lvl: 1, remote: "hybrid", role: "fullstack", office: s.hq })),
        remote: deskMode(s),
        lang: "en",
        chan: "board",
        team: need.id,
        office: s.hq,
      } as never);
  }
  if (d % 30) return;
  // people ready for promotion for half a year get it while there's cash for the raise (one a month)
  const ready = s.people.find((q) => !q.founder && q.readySince != null && d - q.readySince > 180);
  if (ready && s.cash > 6 * burn(s)) A(s, { t: "promote", id: ready.id } as never);
  // a product whose team has no engineer left (people left, or only sales and support remain) gets one from the biggest team; teams left empty are closed
  for (const p of s.products.filter((x) => !x.closing)) {
    const ts = s.teams.filter((t) => t.alloc.some((x) => (x.target as { id?: string }).id === p.id));
    const isEng = (id: string) => ["backend", "frontend", "fullstack"].includes(s.people.find((q) => q.id === id)?.role ?? "");
    if (ts.length && ts.every((t) => !t.members.some(isEng))) {
      const donor = [...s.teams]
          .filter((t) => t.members.length > 2 && t.name !== "Client work")
          .sort((x, y) => y.members.length - x.members.length)[0],
        eng =
          donor &&
          s.people.find((q) => donor.members.includes(q.id) && !q.founder && ["backend", "frontend", "fullstack"].includes(q.role));
      if (eng) A(s, { t: "moveMember", person: eng.id, team: ts[0].id } as never);
    }
  }
  for (const t of s.teams.filter((x) => !x.members.length && x.name !== "Client work" && s.teams.length > 1))
    if (!t.alloc.some((x) => s.products.some((p) => p.id === (x.target as { id?: string }).id)))
      A(s, { t: "deleteTeam", id: t.id } as never);
  if (!s.autoClients?.on) A(s, { t: "autoClients", v: { on: true } } as never);
  for (const p of s.products.filter((x) => !x.autoPick)) A(s, { t: "autoPick", id: p.id, v: true } as never);
  if (!s.research?.auto) A(s, { t: "rdSettings", auto: true, time: 0.1 } as never);
  if (s.people.length >= 15 && d % 30 === 0) A(s, { t: "autoOrgs" } as never); // departments and directors, as teams grow (#348)
  if (s.products.length && s.people.length >= 15 && mySeat(s) === "exec" && !ceoOf(s)) A(s, { t: "mySeat", d: "product" } as never); // [#348] hold the CPO seat until a PM reaches Executive
  // [#374] strategic advice the three ways: a review while small, a promotion, a hire
  if (d % 45 === 0 && s.company && !strategist(s)) {
    const lead = s.people.filter(canLeadStrategy).sort((a, b) => ceoSkill(b) - ceoSkill(a))[0];
    if (lead && s.people.length >= 12) A(s, { t: "appointCso", id: lead.id } as never);
    else if (s.people.length >= 12 && s.cash > 12 * csoPay(s, s.people[0]) && !s.jobs.some((j) => j.role === "cso"))
      A(s, {
        t: "postJob",
        role: "cso",
        lvl: TOP_MGR,
        mgr: true,
        sal: csoPay(s, s.people[0]),
        remote: "remote",
        lang: "",
        chan: "board",
        team: "",
      } as never);
    else {
      const k = REVIEWS.filter((x) => reviewFee(s, x) < s.cash * 0.05).at(-1);
      if (k && !review(s)) A(s, { t: "buyReview", kind: k.id } as never);
    }
  }
  if (hasExecTeam(s) && !s.exec?.props.some((o) => o.kind === "advisor" && o.end == null)) A(s, { t: "advisorAdopt" } as never); // [#348] exercise the strategic advisor plan
  {
    const goal = s.exec?.props.find((o) => o.kind === "advisor" && o.end == null),
      step = goal?.steps?.find((st) => !st.done && st.act);
    if (goal && step) A(s, { t: "okrStep", okr: goal.id, step: step.id } as never);
  }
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
  // staffing by bottleneck: engineers build everything, so other roles are capped by how many engineers there are
  // (at most one salesperson per three engineers, one marketer or support person per two), and a new engineer
  // joins the product team that has none, else the client-work team
  const n = (r: string) => s.people.filter((p) => p.role === r).length,
    eng = n("fullstack") + n("backend") + n("frontend"),
    cap: Record<string, number> = {
      sales: Math.max(1, eng / 3),
      marketer: Math.max(1, eng / 2),
      support: Math.max(1, eng / 2),
      pm: Math.max(1, eng / 6),
      security: Math.max(1, eng / 6),
    },
    isEng = (id: string) => ["backend", "frontend", "fullstack"].includes(s.people.find((q) => q.id === id)?.role ?? ""),
    starved = s.teams.find((t) => t.alloc.some((x) => x.target.kind === "product") && !t.members.some(isEng) && t.name !== "Client work"),
    engTeam = (starved ?? s.teams.find((t) => t.name === "Client work") ?? s.teams[0]).id;
  if (s.jobs.length < 2)
    for (const role of ["fullstack", "sales", "support", "marketer", "pm", "security"].filter((r) => r === "fullstack" || n(r) < cap[r]))
      out.push({
        l: "hire " + role,
        a: [
          {
            t: "postJob",
            role,
            lvl: 1,
            sal: Math.round(jobMarket(s, { lvl: 1, remote: "hybrid", role, office: s.hq })),
            remote: deskMode(s),
            lang: "en",
            chan: "board",
            team: role === "fullstack" ? engTeam : s.teams[0].id,
            office: s.hq,
          },
        ],
      });
  if (!s.products.some((p) => p.stage !== "live") && s.cash > 9 * burn(s)) {
    const yr = year(s),
      cats = (Object.keys(CATS) as (keyof typeof CATS)[]).filter(
        (c) => (CATS[c] as { from?: number }).from! <= yr && CATS[c].features?.length,
      );
    // the two markets with the most demand now: size × the year's hype (a bubble that has burst ranks low)
    const top = [...cats].sort((x, y) => CATS[y].M * hypeFactor(s, y) - CATS[x].M * hypeFactor(s, x)).slice(0, 2);
    for (const cat of top)
      out.push({
        l: "product " + cat,
        a: [
          {
            t: "ceoProduct",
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
  // equipment: this year's mid-priced computer as the kit for new hires, and for the three people with the oldest ones
  const yr = year(s),
    pcs = GEAR.filter((g) => g.cat === "pc" && g.id !== "nopc" && g.from <= yr && g.to >= yr).sort((x, y) => x.price - y.price),
    pc = pcs[Math.floor(pcs.length / 2)];
  if (pc) {
    const old = [...s.people]
      .filter((q) => q.gear.pc !== pc.id)
      .sort((x, y) => (GEAR.find((g) => g.id === x.gear.pc)?.from ?? 0) - (GEAR.find((g) => g.id === y.gear.pc)?.from ?? 0))
      .slice(0, 3);
    if (old.length)
      out.push({
        l: "equipment " + pc.id,
        a: [{ t: "setKit", cat: "pc", id: pc.id }, ...old.map((q) => ({ t: "buyGear", who: q.id, id: pc.id }))],
      });
  }
  // management: a manager for a big team, a split when it's too big, someone to keep the books and later a CFO
  const big = [...s.teams].sort((x, y) => y.members.length - x.members.length)[0],
    inBig = s.people.filter((q) => big?.members.includes(q.id) && !q.founder);
  if (big && big.members.length >= 6 && !inBig.some((q) => q.track === "mgr")) {
    const lead = [...inBig].sort((x, y) => y.level - x.level || (x.hired ?? 0) - (y.hired ?? 0))[0];
    if (lead) out.push({ l: "manager " + big.name, a: [{ t: "toManagement", id: lead.id }] });
  }
  if (big && big.members.length >= 9) out.push({ l: "split " + big.name, a: [{ t: "splitTeam", id: big.id }] });
  const acct = s.people.find((q) => q.role === "accountant"),
    coming = (r: string) =>
      (s.permits ?? []).some((x) => x.kind === "hire" && (x.hire as { role?: string } | undefined)?.role === r) ||
      s.jobs.some((j) => j.role === r); // accepted and waiting for a permit, or already advertised
  if (!acct && !coming("accountant") && s.people.length >= 6 && s.jobs.length < 2)
    out.push({
      l: "hire accountant",
      a: [
        {
          t: "postJob",
          role: "accountant",
          lvl: 1,
          sal: Math.round(jobMarket(s, { lvl: 1, remote: "hybrid", role: "accountant", office: s.hq })),
          remote: deskMode(s),
          lang: "en",
          chan: "board",
          team: s.teams[0].id,
          office: s.hq,
        },
      ],
    });
  if (acct && acct.track !== "mgr" && s.people.length >= 12) out.push({ l: "CFO", a: [{ t: "promote", id: acct.id, track: "mgr" }] });
  // [#348] a PM team and a CPO: the PM moves to management and climbs to Executive when ready
  const pm = s.people.find((q) => q.role === "pm" && !q.founder);
  if (pm && pm.track !== "mgr" && s.people.length >= 18) out.push({ l: "PM manager", a: [{ t: "toManagement", id: pm.id }] });
  else if (pm && pm.track === "mgr" && pm.level < TOP_MGR) out.push({ l: "promote PM", a: [{ t: "promote", id: pm.id }] });
  // technology: for each live product, the layer whose newer option would raise code quality the most
  for (const p of s.products.filter((x) => x.stage === "live" && !x.mig)) {
    const q0 = stackQuality(p.stack);
    let bestM: { g: StackGroup; v: string; q: number } | undefined;
    for (const g of ["backend", "frontend", "db", "host"] as StackGroup[])
      for (const o of migrationOptions(s, p, g)) {
        const q = qualityWith(p, g, o.v);
        if (q > q0 + 2 && (!bestM || q > bestM.q)) bestM = { g, v: o.v, q };
      }
    if (bestM) out.push({ l: `migrate ${p.name} ${bestM.g}→${bestM.v}`, a: [{ t: "migrate", id: p.id, g: bestM.g, to: bestM.v }] });
    // marketing: more of the product's time on growth
    if ((p.focus?.marketing ?? 1) < 2) out.push({ l: `marketing ${p.name}`, a: [{ t: "prodFocus", id: p.id, duty: "marketing", v: 2 }] });
  }
  // a perk: the cheapest one this office allows that isn't there yet
  const perk = PERKS.filter((k) => k.from <= yr && !s.perks.includes(k.id)).sort(
    (x, y) => x.price + 12 * x.monthly - y.price - 12 * y.monthly,
  )[0];
  if (perk) out.push({ l: "perk " + perk.id, a: [{ t: "buyPerk", id: perk.id }] });
  const newest = [...s.people].filter((x) => !x.founder).sort((x, y) => (y.hired ?? 0) - (x.hired ?? 0))[0];
  if (newest) out.push({ l: "let go " + newest.role, a: [{ t: "letGo", id: newest.id }] });
  if (!s.termSheet) out.push({ l: "pitch", a: [{ t: "pitch" }] });
  return out;
}
// equity value: cash + a year of revenue × the year's revenue multiple; the revenue is what the books show for the last
// 12 months (or the current MRR × 12 if higher), so one-off sales and ads count as well as subscriptions
const equity = (s: GameState) =>
  s.company
    ? s.cash +
      Math.max(
        mrr(s) * 12,
        s.monthly.slice(-12).reduce((a, m) => a + m.rev, 0),
      ) *
        multiple(s)
    : -1e9;
// utility scores (Mark 2009, Behavioral Mathematics for Game AI, ch. 9–12: response curves): how much each kind of
// decision is worth looking at now, 0–1, from a logistic curve over one measure of the state. Only candidates scoring
// at least CEO_U are searched, which keeps the search cheap and the reasons explicit.
const logistic = (x: number) => 1 / (1 + Math.exp(-x));
const CEO_U = 0.25;
function utility(s: GameState, l: string) {
  const b = Math.max(1, burn(s)),
    months = s.cash / b,
    last3 = s.monthly.slice(-3),
    rev = last3.length ? last3.reduce((a, m) => a + m.rev, 0) / last3.length : 0,
    pay = jobMarket(s, { lvl: 1, remote: "hybrid", role: "fullstack", office: s.hq }) * 1.3;
  if (l.startsWith("hire")) return logistic((6 * (rev + s.cash / 36 - b - pay)) / b); // room in the budget for one more
  if (l.startsWith("let go")) return logistic(6 - months); // short runway
  if (l.startsWith("pitch")) return logistic((12 - months) / 3); // under a year of cash
  if (l.startsWith("product")) return logistic(months - 9); // money to carry a product to launch
  if (l.startsWith("manager") || l.startsWith("split") || l === "CFO" || l.startsWith("PM")) return 0.6; // structure: always worth a look once due
  if (l === "hire accountant") return logistic(months - 6);
  if (l.startsWith("migrate")) return logistic(months - 6); // a rewrite needs a cushion
  if (l.startsWith("equipment")) return logistic(months - 6); // money to spare for computers
  if (l.startsWith("perk")) return logistic(months - 9); // perks cost every month: only with a cushion
  return 0.5; // prices, and doing nothing: always worth a look
}
/** Run one decision's action. "ceoProduct" is a CEO macro: a team of its own for the new product (two engineers from
 * the biggest team other than client work, or the founder's team while it's small), then the product itself. */
function ceoApply(x: GameState, a: object, A: Act) {
  const o = a as { t: string; name?: string; team?: string };
  if (o.t !== "ceoProduct") return A(x, a as never);
  const name = "Team " + o.name,
    pool = [...x.teams]
      .filter((t) => t.name !== "Client work" && t.name !== "Support")
      .sort((p, q) => q.members.length - p.members.length)[0];
  let team = pool?.id ?? x.teams[0].id;
  if (pool && pool.members.length >= 4) {
    A(x, { t: "newTeam", name } as never);
    const t = x.teams.find((y) => y.name === name);
    if (t) {
      const eng = x.people.filter(
        (q) => pool.members.includes(q.id) && !q.founder && ["backend", "frontend", "fullstack"].includes(q.role),
      );
      for (const q of eng.slice(0, 2)) A(x, { t: "moveMember", person: q.id, team: t.id } as never);
      if (t.members.length) team = t.id;
    }
  }
  return A(x, { ...o, t: "newProduct", team } as never);
}
/** Play a copy of the game h days ahead after the actions, with the routine, and value the result. */
function rollout(base: string, acts: object[], d: number, h: number) {
  const x = deserialize(base);
  for (const a of acts) ceoApply(x, a, engineAct as Act);
  for (let k = 1; k <= h && x.company; k++) {
    ceoRoutine(x, d + k, engineAct as Act);
    tick(x);
  }
  return equity(x);
}
let lastYear = 0;
const CEO_MARGIN = 0.005; // a change must beat doing nothing by 0.5%, more than the noise between rollouts
function ceoDay(s: GameState, d: number) {
  ceoRoutine(s, d, act as Act);
  if (process.env.CEOLOG && year(s) !== lastYear) {
    lastYear = year(s);
    console.log(
      `y${year(s)} day ${s.day} ${dateStr(s)} cash ${Math.round(s.cash)} burn ${Math.round(burn(s))} people ${s.people.length} products ${s.products.map((p) => `${p.cat}:${p.stage}:${Math.round(p.users)}u:€${Math.round(p.mrr)}:★${(p.rating ?? 0).toFixed(1)}:bugs${Math.round(p.bugs)}:team${s.teams.filter((t) => t.alloc.some((x) => (x.target as { id?: string }).id === p.id)).length}`).join(" ")}`,
    );
  }
  if (!s.company || d % 30 !== 15) return;
  const base = serialize(s),
    cands = ceoCandidates(s, d).filter((c) => c.l === "nothing" || utility(s, c.l) >= CEO_U),
    // products pay off later than six months: they're compared with doing nothing over eighteen
    long = cands.some((c) => c.l.startsWith("product") || c.l.startsWith("migrate")) ? rollout(base, [], d, 3 * CEO_H) : 0,
    none = rollout(base, [], d, CEO_H);
  let best = { l: "nothing", a: [] as object[], gain: 0 };
  for (const c of cands) {
    if (c.l === "nothing") continue;
    const isLong = c.l.startsWith("product") || c.l.startsWith("migrate"),
      ref = isLong ? long : none,
      v = rollout(base, c.a, d, isLong ? 3 * CEO_H : CEO_H),
      gain = (v - ref) / Math.max(1, Math.abs(ref));
    if (gain > CEO_MARGIN && gain > best.gain) best = { ...c, gain };
  }
  for (const a of best.a) ceoApply(s, a, act as Act);
  if (process.env.CEOLOG && best.a.length) console.log(`d${d} ${best.l} (+${(best.gain * 100).toFixed(1)}%)`);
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
        const L = pick(lendersNow(s));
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
        if (p) act(s, { t: "setRd", id: p.id, on: rnd() < 0.6 });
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
      // [#348] strategy advisor, executive plan, seats and events
      () => act(s, { t: "advisorAdopt" }),
      () => act(s, { t: "buyReview", kind: pick(REVIEWS)!.id }),
      () => act(s, { t: "appointCso", id: pick(s.people)!.id }),
      () => {
        if (rnd() < 0.2) act(s, { t: "returnCso" });
      },
      () => {
        const p = pick(s.products),
          ad = p ? advise(s, p) : null,
          play = pick((ad?.items ?? []).flatMap((i) => i.plays).filter((x) => x.act && x.k));
        if (p && play?.act && play.k) act(s, { t: "advicePlay", key: playKey(p, play), act: play.act } as never);
      },
      () => act(s, { t: "execMeet" }),
      () => {
        const e = s.exec;
        if (!e?.props.length) return;
        const ids = e.props
          .filter(() => rnd() < 0.6)
          .slice(0, 5)
          .map((o) => o.id);
        if (!ids.length) ids.push(e.props[0].id);
        act(s, { t: "execPick", ids } as never);
      },
      () => {
        if (s.exec) act(s, { t: "execDelegate", v: rnd() < 0.5 } as never);
      },
      () => act(s, { t: "execReplan" }),
      () => {
        const o = pick(s.exec?.props ?? []),
          st = pick((o?.steps ?? []).filter((x) => !x.done && x.act));
        if (o && st) act(s, { t: "okrStep", okr: o.id, step: st.id } as never);
      },
      () => {
        const o = pick(s.exec?.props ?? []),
          st = pick((o?.steps ?? []).filter((x) => x.act));
        if (o && st) act(s, { t: "okrMark", okr: o.id, step: st.id, v: rnd() < 0.5 } as never);
      },
      () =>
        act(s, {
          t: "mySeat",
          d: pick([null, "exec", "eng", "marketing", "sales", "finance", "people", "legal", "product", "coo", "cso", "security"]),
        } as never),
      () => act(s, { t: "postAsks" } as never),
      () => act(s, { t: "holdEvent", k: pick(["lunch", "offsite", "party", "hackathon", "allhands"]), team: pick(s.teams)?.id } as never),
      () => {
        const id = pick(s.perks);
        if (id) act(s, { t: "dropPerk", id } as never);
      },
      () =>
        act(s, {
          t: "family",
          a: pick(["look", "stopLook", "moveIn", "tryMe", "tryPartner", "stopTry", "takeLeave", "skipLeave"]),
        } as never),
      // [#348] organizations, CPO/product orgs and outsourcing subsidiaries
      () =>
        act(s, {
          t: "newOrg",
          duty: pick(["build", "product", "support", "growth", "ops", "security", "sre", "clients", "finance", "people", "legal"]),
        } as never),
      () => act(s, { t: "autoOrgs" }),
      () => {
        const o = pick(s.orgs ?? []),
          tm = pick(s.teams);
        if (o && tm) act(s, { t: "orgTeam", org: o.id, team: tm.id, on: rnd() < 0.7 } as never);
      },
      () => {
        const o = pick(s.orgs ?? []);
        if (o)
          act(s, { t: "orgScope", org: o.id, scope: rnd() < 0.5 ? "all" : s.products.filter(() => rnd() < 0.5).map((p) => p.id) } as never);
      },
      () => {
        const o = pick(s.orgs ?? []),
          who = pick(s.people.filter((p) => !p.founder));
        if (o) act(s, { t: "orgDirector", org: o.id, who: rnd() < 0.8 ? who?.id : undefined } as never);
      },
      () => {
        const o = pick(s.orgs ?? []);
        if (o) act(s, { t: "orgBalance", org: o.id } as never);
      },
      () => {
        const o = pick(s.orgs ?? []);
        if (o && rnd() < 0.3) act(s, { t: "deleteOrg", org: o.id } as never);
      },
      () => {
        const leader = (p: { founder?: boolean; role: string; track?: string; level: number }) =>
          p.founder || topRole(p.role) || (p.track === "mgr" && p.level >= TOP_MGR);
        let tm = pick(
          s.teams.filter(
            (t) =>
              !t.sub &&
              t.members.length > 0 &&
              t.members.every((id) => {
                const p = s.people.find((q) => q.id === id);
                return p && !leader(p);
              }) &&
              (t.focus === "clients" || t.duties?.includes("clients") || t.alloc.some((a) => a.target.kind === "contract")),
          ),
        );
        if (!tm) {
          const p = pick(s.people.filter((x) => !leader(x)));
          if (p) {
            act(s, { t: "newTeam", name: `Delivery ${s.day}` } as never);
            const nt = s.teams[s.teams.length - 1];
            if (nt) {
              act(s, { t: "moveMember", person: p.id, team: nt.id } as never);
              act(s, { t: "teamFocus", team: nt.id, clients: true } as never);
              tm = nt;
            }
          }
        }
        if (tm && rnd() < 0.4) act(s, { t: "spinOut", team: tm.id, name: `Outsource ${s.day}` } as never);
      },
      () => {
        const tm = pick(s.teams.filter((t) => !t.sub)),
          sub = pick((s.subs ?? []).filter((x) => x.kind === "outsourcing"));
        if (tm && sub) act(s, { t: "moveTeamToSub", team: tm.id, sub: sub.id } as never);
      },
      () => {
        const tm = pick(s.teams.filter((t) => t.sub));
        if (tm) act(s, { t: "returnTeam", team: tm.id } as never);
      },
      () => {
        const sub = pick((s.subs ?? []).filter((x) => x.kind === "outsourcing"));
        if (sub) act(s, { t: "outSubAuto", id: sub.id, v: rnd() < 0.5 } as never);
      },
      // [#350] run the company by hand: prices, director, requests, seats and early exits
      () => {
        const sub = pick((s.subs ?? []).filter((x) => x.kind === "outsourcing"));
        if (!sub) return;
        const crew = s.teams.filter((v) => v.sub === sub.id).flatMap((v) => v.members),
          req = pick(sub.requests ?? []),
          deal = pick(sub.deals ?? []);
        act(s, {
          t: "armSet",
          id: sub.id,
          stance: pick(["value", "market", "premium"]),
          md: rnd() < 0.3 ? (pick(crew) ?? "") : undefined,
        } as never);
        if (req) act(s, rnd() < 0.8 ? { t: "armSign", id: sub.id, req: req.id } : { t: "armDecline", id: sub.id, req: req.id });
        if (deal) {
          act(s, { t: "armSeat", id: sub.id, deal: deal.id, person: pick(crew) ?? "", on: rnd() < 0.6 });
          if (rnd() < 0.1) act(s, { t: "armEnd", id: sub.id, deal: deal.id });
        }
      },
      () => {
        const sub = pick((s.subs ?? []).filter((x) => x.kind === "outsourcing"));
        if (sub && rnd() < 0.25) act(s, { t: "dissolveSub", id: sub.id } as never);
      },
      () => {
        const sub = pick((s.subs ?? []).filter((x) => !x.kind));
        if (sub) act(s, { t: "sellSub", id: sub.id } as never);
      },
      () => {
        const d = pick(s.world?.deals ?? []);
        if (d) act(s, { t: "dueDiligence", id: d.id } as never);
      },
      // [#348] client/collections policy, legal and team controls
      () =>
        act(s, {
          t: "clientPolicy",
          v: {
            maxJobs: Math.floor(rnd() * 6),
            maxShare: 0.4 + rnd() * 0.6,
            risk: pick(["strict", "balanced", "bold"]),
            spread: pick(["even", "fill"]),
            neg: { price: rnd() < 0.5, time: rnd() < 0.5, pay: rnd() < 0.5 },
          },
        } as never),
      () =>
        act(s, {
          t: "collectionsPolicy",
          v: {
            enabled: rnd() < 0.8,
            remindAfter: Math.floor(rnd() * 35),
            demandAfter: Math.floor(rnd() * 35),
            escalateAfter: Math.floor(rnd() * 70),
            escalateTo: pick(["court", "agency"]),
            minAmount: Math.floor(rnd() * 500),
            writeOffAfter: Math.floor(rnd() * 300),
          },
        } as never),
      () => {
        const r = pick(s.receivables);
        if (r) act(s, { t: "chase", id: r.id, stage: pick(["letter", "court", "agency"] as const)! } as never);
      },
      () => {
        const o = pick(s.offers);
        if (o) act(s, { t: "clause", id: o.id, kind: pick(["late", "keep", "settle"] as const)! } as never);
      },
      () => {
        const x = pick((s.suits ?? []).filter((v) => v.done == null && v.ends == null));
        if (x) act(s, { t: "suit", id: x.id, a: rnd() < 0.5 ? "settle" : "fight" } as never);
      },
      () => act(s, { t: "exploreSale" }),
      () => {
        const tm = pick(s.teams);
        if (tm) act(s, { t: "teamFocus", team: tm.id, clients: rnd() < 0.5 } as never);
      },
      () => {
        const tm = pick(s.teams);
        if (tm) act(s, { t: "teamMobileOnly", team: tm.id, on: rnd() < 0.5 } as never);
      },
      () => {
        const tm = pick(s.teams);
        if (tm) act(s, { t: "teamJobShare", team: tm.id, v: 0.1 + rnd() * 0.8 } as never);
      },
      () => {
        const tm = pick(s.teams);
        if (tm) act(s, { t: "teamKeep", team: tm.id, keep: rnd() * 0.5 } as never);
      },
      () =>
        act(s, {
          t: "hiringPref",
          cc: pick(["ES", "PL", "DE", "FR", "US", "PT", "RO", "EE"]),
          pref: pick(["prefer", "avoid", ""] as const),
        } as never),
      () => {
        const a = pick(s.inbound);
        if (a) act(s, { t: rnd() < 0.5 ? "interviewInbound" : "dismissInbound", id: a.id } as never);
      },
      () => act(s, { t: "closeDupJobs" }),
      () => act(s, { t: "closeStaleJobs" }),
      () => {
        const p = pick(s.products);
        if (p) act(s, { t: "freeze", id: p.id, on: p.frozen == null } as never);
      },
      () => {
        const p = pick(s.products);
        if (p) act(s, { t: "sunsetLegacy", id: p.id } as never);
      },
      () => {
        const p = pick(s.products),
          f = pick((p?.features ?? []).filter((x) => x.status === "todo"));
        if (p && f) act(s, { t: "pickFeature", id: p.id, feature: f.id } as never);
      },
      () => act(s, { t: "setClauses", nc: Math.floor(rnd() * 12), ip: rnd() < 0.5, conf: rnd() < 0.5 } as never),
      () => act(s, { t: "updateClauses" } as never),
      () => {
        const p = pick(s.products);
        if (p) act(s, { t: "ebPolicy", id: p.id, on: rnd() < 0.5 } as never);
      },
      () => {
        const p = pick(s.products);
        if (p) act(s, { t: "slo", id: p.id, v: pick([null, 0.99, 0.995, 0.999]) } as never);
      },
      () => {
        const h = pick(s.relocHolds ?? []);
        if (h) act(s, { t: "relocHold", id: h.id, op: pick(["wait", "cancel"] as const) } as never);
      },
      () => FEATURES.cfoRelocationAdvice && act(s, { t: "relocReview", op: "skip" } as never),
      () => FEATURES.cfoFootprintReview && act(s, { t: "footprintReview", op: "skip" } as never),
      () => act(s, { t: "applyEres" }),
      () => act(s, { t: "bankAuto" }),
      () => act(s, { t: "ipClaim", name: "Former contractor", amt: Math.round(rnd() * 5000), fight: rnd() < 0.5 } as never),
      () => {
        const p = pick(s.products);
        if (p) act(s, { t: "prodFocus", id: p.id, duty: pick(["build", "support", "marketing", "sales"]), v: pick([0.5, 1, 2]) } as never);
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
      audited(s, "tick", seed, () => {
        rules?.changedByHand();
        if (rules) rules.pass(s, 1);
        else if (duo) duo.both(s, null, () => (tick(s), ""));
        else tick(s);
      });
    } catch (e) {
      note("TICK CRASH " + (e as Error).message, `seed ${seed} day ${s.day} ${(e as Error).stack?.split("\n").slice(1, 3).join(" ")}`);
      break;
    }
    if (shadow) {
      const errors = shadow.check(s);
      if (errors.length) note(`SHADOW WORKFORCE: ${errors[0]}`, `seed ${seed} day ${s.day}: ${errors.join(" | ").slice(0, 360)}`);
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
if (shadow) console.log(shadow.summary());
for (const [k, v] of issues) console.log(" ", k, "→", v);
console.log("cash mismatches:", cashN);
if (duo) console.log("Dzygar:", JSON.stringify(duo.twin));
if (process.env.DUMP) {
  const fs = await import("node:fs"); // + a fresh game outside Spain: the pre-company screens (registration, Paperwork, Personal → Equipment) for the UI and axe sweeps
  fs.writeFileSync(process.env.DUMP, "window.STATES = " + JSON.stringify([serialize(newGame(7, "lis")), ...dumps]) + ";");
}
// STRICT=1 (CI): fail the run on any issue or cash mismatch
if (process.env.STRICT && (issues.size || cashN || duo?.twin.different)) process.exit(1);
