import { feedMsg } from "../i18n/messages";
import { vacAllow } from "./vacation";
import { sv } from "./data/skills";
import { tr } from "../i18n/core";
import { calDaysFor } from "./holidays";
import { hqCountry } from "./ledger";
import { homeCityOf, priceLevel } from "./data/offices";
// Client work. Offers arrive on a market (gigs for anyone, bigger projects for companies with a
// team). Any team can take a contract and split its time with products. Finished work becomes an
// invoice; satisfied clients come back, and very rarely one offers you a full-time job.
import { placedMap } from "./placements";
import type { Client, Contract, GameState, Offer, Person, TargetRef, Task, TaskKind } from "./types";
import { BIG_CLIENTS, BIG_TYPES, CLIENTS, GIG_KINDS, NC_FIRST, NC_PLACE, NC_SUR, PROJECT_KINDS, dayRate, type GigKind } from "./data/gigs";
import { STACKS, TECH } from "./data/tech";
import { dow, feed, fmt$, founder, isSolo, repAdd, rng, uid, year } from "./core";
import { adbudg, clamp, ewma, logistic } from "./models";
import { earn, logTx } from "./ledger";
import { fnv } from "./rng";
import { localFirms } from "./localNames";
/** [#89] the client lists where you work: Spain's originals, or local names in the local language */
const lists = (s: GameState) => {
  const cc = hqCountry(s);
  if (cc === "ES") return { small: CLIENTS, big: BIG_CLIENTS, local: false };
  const f = localFirms(cc);
  return { small: f.small, big: f.big, local: true };
};
import { demand } from "./macro";
import { informalIncome } from "./tax";
import { TOP_MGR, jobTitle, marketPay, payDraw, roleOf } from "./data/people";
import { cvEnd, cvStart, levelIn, rangeTop } from "./career";
import { core, SCHED_DAYS, workday } from "./people";
import { TECH_K, techLevel } from "./work";
import { salaryStr, payday } from "./life";
import {
  taskFit,
  canDo,
  paceOn,
  addAlloc,
  addJobFixed,
  targetValid,
  releaseContract,
  rate,
  switchKeep,
  projectsOf,
  nextJobShare,
} from "./work";
import { collectionsAutoTick, collectionsPolicy } from "./collectionsPolicy";
import { collectionsTick, logCollection, remindInvoice } from "./collections";
export { remindInvoice };

// ---------- client personalities: 5 fixed traits derived from the name and the game seed ----------
const TRAITS_C = {
  price: ["tough", "normal", "normal", "generous"],
  pat: ["hurry", "normal", "normal", "patient"],
  dep: ["happy", "normal", "normal", "never"],
  net: ["strict", "normal", "normal", "flex"],
  pay: ["clockwork", "normal", "normal", "slow"],
} as const;
export type Profile = { [K in keyof typeof TRAITS_C]: (typeof TRAITS_C)[K][number] };
export function profile(s: GameState, name: string): Profile {
  const h = fnv(name + "|" + s.seed);
  const o: Record<string, string> = {};
  Object.entries(TRAITS_C).forEach(([k, v], i) => (o[k] = v[(h >>> (i * 5)) % v.length]));
  return o as Profile;
}
export const TRAIT_LABEL: Record<string, Record<string, string>> = {
  price: { tough: "Tough negotiator", generous: "Generous budget" },
  pat: { hurry: "Always in a hurry", patient: "Very patient" },
  dep: { happy: "Happy to pay upfront", never: "Never pays upfront" },
  net: { strict: "Strict payment terms", flex: "Flexible about payment" },
  pay: { clockwork: "Pays like clockwork", slow: "Slow payer" },
};
export const TRAIT_GOOD = new Set(["generous", "patient", "happy", "flex", "clockwork"]);
const PRICE_PREM = { tough: 0.03, normal: 0.15, generous: 0.3 },
  PATIENCE = { hurry: 0.1, normal: 0.45, patient: 0.85 },
  RELIAB = { clockwork: 0.98, normal: 0.85, slow: 0.6 };
export const knowsClient = (s: GameState, n: string) => !!s.clients[n];
export const reliability = (s: GameState, n: string) =>
  clamp(RELIAB[profile(s, n).pay] + ((fnv(n + "r" + s.seed) % 100) / 100 - 0.5) * 0.06, 0.5, 0.99);

// ---------- offers ----------
function gigTech(s: GameState, k: GigKind): string | null {
  const r = rng(s),
    yr = year(s);
  if (!k.tech) return null;
  if (k.tech === "lang") return r.pick(["PHP", "Perl", "Python", "JavaScript", "Java"].filter((l) => TECH[l].y <= yr));
  const o = STACKS[k.tech].filter((x) => x.v !== "none" && x.yr <= yr);
  return o.length ? r.pick(o).skill : null;
}
/** [M15] returning clients: preferential attachment with initial attractiveness (Dorogovtsev et al. 2000) */
const cliWeight = (s: GameState, c: Client) =>
  (1 + Math.log(1 + c.gigs)) *
  Math.pow(c.sat / 100, 2) *
  (s.day < c.courted ? 3 : 1) *
  (s.day - c.last < 21 ? 0.15 : 1) *
  (s.day - c.lastOffer < 14 ? 0.2 : 1);

function newClientName(s: GameState): [string, string] {
  const r = rng(s),
    L = lists(s);
  if (L.local) {
    const fresh = L.small.filter((c) => !s.clients[c[1]] && !s.offers.some((o) => o.client === c[1]));
    return r.pick(fresh.length ? fresh : L.small);
  }
  const types: [string, () => string][] = [
    ["café", () => `Café ${r.pick(NC_PLACE)}`],
    ["law firm", () => `${r.pick(NC_SUR)} & ${r.pick(NC_SUR)} Advocats`],
    ["bakery", () => `Forn ${r.pick(NC_FIRST)}`],
    ["architect", () => `${r.pick(NC_SUR)} Arquitectes`],
    ["shop", () => `Botiga ${r.pick(NC_FIRST)}`],
    ["consultancy", () => `${r.pick(NC_SUR)} Consulting`],
    ["hotel", () => `Hotel ${r.pick(NC_PLACE)}`],
    ["accountant", () => `Gestoria ${r.pick(NC_SUR)}`],
  ];
  for (let i = 0; i < 20; i++) {
    const [t, f] = r.pick(types);
    const n = f();
    if (!s.clients[n] && !s.offers.some((o) => o.client === n)) return [t, n];
  }
  return r.pick(CLIENTS);
}
export function pickClient(s: GameState, big: boolean, force?: string): [string, string] {
  const r = rng(s);
  if (force) return [s.clients[force].type, force];
  const known = Object.entries(s.clients).filter(([, c]) => c.big === big && !c.sued);
  const W = known.reduce((a, [, c]) => a + cliWeight(s, c), 0);
  if (known.length && r.chance(Math.min(0.35, W / (W + 8)))) {
    const [n, c] = r.weighted(known, ([, c]) => cliWeight(s, c));
    return [c.type, n];
  }
  const L = lists(s);
  if (big) {
    const fresh = L.big.filter((c) => !s.clients[c[1]] && !s.offers.some((o) => o.client === c[1]));
    return fresh.length ? r.pick(fresh) : r.pick(L.big);
  }
  const fresh = L.small.filter((c) => !s.clients[c[1]] && !s.offers.some((o) => o.client === c[1]));
  return fresh.length && r.chance(0.6) ? r.pick(fresh) : newClientName(s);
}

/** [M14] a new offer: kind and client by weighted choice, size and pay lognormal around typical values */
export function makeOffer(s: GameState, kind: "gig" | "project", force?: string): Offer | null {
  const r = rng(s),
    yr = year(s);
  const list = (kind === "gig" ? GIG_KINDS : PROJECT_KINDS).filter(
    (k) => yr >= k.from && yr < k.to && s.rep >= (kind === "gig" ? k.rep || 0 : (k.rep || 0) * 0.5),
  );
  if (!list.length) return null;
  // [M14] solo, clients mostly come to you with work you can do (word of mouth matches people to jobs)
  const me = core(founder(s)),
    solo = kind === "gig" && isSolo(s);
  const k = r.weighted(list, (x) => x.w * (!solo || me >= x.need * 0.9 ? 1 : 0.25));
  const big = kind === "project" || (force ? !!s.clients[force]?.big : false);
  const [ctype, client] = pickClient(s, big, force);
  const rel = s.clients[client];
  const pr = profile(s, client);
  const d = clamp(Math.round(r.lognormal((k.d[0] + k.d[1]) / 2, 0.25)), k.d[0], k.d[1]);
  const loyal = rel ? 1 + (rel.sat - 60) / 200 : 1;
  const markup = kind === "project" ? 1.35 : 1;
  // clients abroad pay more than local ones: half the work is priced locally, half on the Spanish market
  const pay =
    Math.round((dayRate(yr) * (0.5 + 0.5 * priceLevel(s)) * d * (1 + (k.need - 20) / 80) * markup * r.lognormal(1, 0.2) * loyal) / 10) * 10;
  const titleOpts = [`${k.t} ${client}${k.tail || ""}`, ...k.alt.map((a) => a.replace("{c}", client))];
  const crew = kind === "project" ? 3 : 1;
  const patF = { hurry: 1.25, normal: 1.6, patient: 2.1 }[pr.pat];
  const dep =
    pr.dep === "never"
      ? 0
      : r.weighted(
          [0, 0.25, 0.5],
          (x) => (pr.dep === "happy" ? { 0: 1, 0.25: 2, 0.5: 3 } : { 0: 6, 0.25: 3, 0.5: 1.5 })[x as 0] * (x > 0 && pay > 1500 ? 1.5 : 1),
        );
  const net = r.weighted(
    [0, 15, 30, 60],
    (x) =>
      (pr.net === "flex"
        ? { 0: 6, 15: 3, 30: 1, 60: 0.2 }
        : pr.net === "strict" || BIG_TYPES.has(ctype)
          ? { 0: 0.5, 15: 2, 30: 4, 60: 2.5 }
          : { 0: 5, 15: 3, 30: 2, 60: 0.5 })[x as 0],
  );
  if (rel) rel.lastOffer = s.day;
  return {
    id: uid(s, "o"),
    key: k.t + "|" + client,
    client,
    ctype,
    big,
    kind,
    title: r.pick(titleOpts),
    desc: k.desc,
    d,
    need: k.need,
    tech: gigTech(s, k),
    mix: k.mix,
    pay,
    res: pay * Math.exp(r.gauss(PRICE_PREM[pr.price], 0.06)) * (rel ? 1 + (rel.sat - 60) / 300 : 1),
    patience: clamp(PATIENCE[pr.pat] + r.gauss(0, 0.1), 0, 1),
    exp: s.day + 7 + r.int(0, 7) + (kind === "project" ? 10 : 0),
    dl: Math.ceil((d / crew) * 1.2 * patF * (k.need <= 2 ? 2.5 : 1)) + 2,
    /* [M109] working days, plus usual client slack; beginner jobs are for relaxed local clients */ dep,
    net,
    rep: k.rep || 0,
    arr: s.day,
    replies: [],
    neg: {},
  };
}

/** Offer arrival rates per weekday. Gigs: reputation and prospecting. Projects: a company with a team, driven by sales effort. */
export const gigLambda = (s: GameState) =>
  s.employment
    ? 0
    : demand(s) * Math.min(0.9, 0.3 + s.rep / 100) * (s.prospectUntil > s.day ? 3 : 1) * (1 + adbudg(s.today.bizdev, 0, 1.5, 1.2, 0.6));
export const projectLambda = (s: GameState) =>
  !s.company || s.people.length < 3 || s.employment ? 0 : demand(s) * (0.015 + adbudg(s.today.bizdev, 0, 0.25, 1.3, 1) + s.rep / 4000);

export function offerMarket(s: GameState) {
  const r = rng(s);
  s.offers = s.offers.filter((o) => o.exp > s.day);
  const weekend = dow(s) === 0 || dow(s) === 6;
  const f = weekend ? 0.1 : 1;
  for (let k = r.poisson(gigLambda(s) * f); k > 0 && s.offers.filter((o) => o.kind === "gig").length < 6; k--) {
    const o = makeOffer(s, "gig");
    if (o) s.offers.push(o);
  }
  for (let k = r.poisson(projectLambda(s) * f); k > 0 && s.offers.filter((o) => o.kind === "project").length < 3; k--) {
    const o = makeOffer(s, "project");
    if (o) {
      s.offers.push(o);
      feed(
        s,
        "",
        feedMsg("{{client}} sent a request for proposal", { client: o.client }),
        feedMsg("{{title}}: about {{d}} person-days, {{v2}}. See Client work.", { title: o.title, d: o.d, v2: fmt$(o.pay) }),
      );
    }
  }
  // brand marketing slowly builds reputation, with diminishing returns
  if (s.today.brand > 0) repAdd(s, 0.04 * s.today.brand * (1 - s.rep / 120), "Brand marketing");
}

// ---------- negotiation [M16]: the client has a hidden maximum price and a hidden patience ----------
export function negotiate(s: GameState, id: string, kind: "p10" | "p25" | "t" | "dep" | "net"): string {
  const r = rng(s);
  const g = s.offers.find((x) => x.id === id);
  if (!g) return "";
  const c = s.clients[g.client];
  const say = (m: string) => {
    g.replies.push(m);
    return m;
  };
  if (kind === "t") {
    if (g.neg.t) return "";
    g.neg.t = true;
    const extra = Math.ceil(g.dl * 0.5);
    if (g.patience > 0.45) {
      g.dl += extra;
      return say(`“Fine, take ${g.dl} days.”`);
    }
    if (g.patience > 0.2) {
      g.dl += Math.ceil(extra / 2);
      return say(`“We can give you ${Math.ceil(extra / 2)} more days, not more.”`);
    }
    return say("“We need it on time, sorry.”");
  }
  const pr = profile(s, g.client);
  if (kind === "dep") {
    if (g.neg.d) return "";
    g.neg.d = true;
    const p = pr.dep === "never" ? 0 : { happy: 0.9, normal: 0.35 }[pr.dep] + (c ? (c.sat - 60) / 300 : 0);
    if (r.chance(p)) {
      g.dep = 0.5;
      return say("“OK, half upfront.”");
    }
    if (g.dep < 0.25 && r.chance({ happy: 1, normal: 0.4, never: 0 }[pr.dep])) {
      g.dep = 0.25;
      return say("“We can do 25% upfront, not more.”");
    }
    return say(
      pr.dep === "never" ? "“We never pay before the work is done. Company policy.”" : "“We'd rather keep the terms as they are.”",
    );
  }
  if (kind === "net") {
    if (g.neg.n || !g.net) return "";
    g.neg.n = true;
    const p =
      (pr.net === "strict" ? 0.02 : { flex: 0.85, normal: 0.3 }[pr.net]) -
      (BIG_TYPES.has(g.ctype) ? 0.1 : 0) +
      (c ? (c.sat - 60) / 300 : 0);
    if (r.chance(p)) {
      g.net = 0;
      return say("“Fine, we'll pay on delivery.”");
    }
    if (g.net > 15 && r.chance({ flex: 1, normal: 0.4, strict: 0.05 }[pr.net])) {
      g.net = 15;
      return say("“Net 15 is the best we can do.”");
    }
    return say(`“Our accounts department pays Net ${g.net}. No exceptions.”`);
  }
  if (g.neg.p) return "";
  g.neg.p = true;
  const ask = Math.round((g.pay * (kind === "p25" ? 1.25 : 1.1)) / 10) * 10;
  if (ask <= g.res) {
    g.pay = ask;
    return say(`Accepted ${fmt$(ask)}.`);
  }
  if (r.chance(logistic(ask / g.res - 1, 12, 0.15))) {
    s.offers = s.offers.filter((x) => x !== g);
    if (c) c.sat = Math.max(0, c.sat - 5);
    return tr("{{client}} withdrew the offer. They found someone cheaper.", { client: g.client });
  }
  g.pay = Math.round(g.res / 10) * 10;
  return say(`Countered: ${fmt$(g.pay)} is as high as they go.`);
}

// ---------- contracts ----------
export const contractById = (s: GameState, id: string) => s.contracts.find((c) => c.id === id);
export const gigPayFor = (s: GameState, o: Offer) => Math.round(o.pay * (s.referral && o.kind === "gig" ? 1.25 : 1));

/** The technology a task of this kind uses on this job (design and testing use none). */
export const taskTech = (o: { tech: string | null }, k: TaskKind) =>
  k === "Design" || k === "QA"
    ? null
    : k === "Ops"
      ? ["Linux", "Cloud VMs", "Serverless"].includes(o.tech ?? "")
        ? o.tech
        : o.tech
          ? "Linux"
          : null
      : k === "Frontend" && !o.tech
        ? "HTML/CSS"
        : o.tech;
/** What a job is made of, and what the best person on the team would learn: [M57] practice gain = (100 − level)·(1 − (1 − k)^(person-days)). */
export function jobNeeds(s: GameState, o: Offer, teamId = "t0") {
  const t = s.teams.find((x) => x.id === teamId),
    ppl = s.people.filter((p) => t?.members.includes(p.id));
  return (Object.entries(o.mix) as [TaskKind, number][])
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([kind, w]) => {
      const tech = taskTech(o, kind),
        days = o.d * w;
      const best = tech ? Math.max(0, ...ppl.map((p) => techLevel(p, tech))) : null;
      return {
        kind,
        share: w,
        tech,
        level: best,
        gain: tech && best != null ? Math.round((100 - best) * (1 - Math.pow(1 - TECH_K, days))) : 0,
      };
    });
}
export function tasksFor(s: GameState, o: Offer): Task[] {
  const pts = o.d * 0.9;
  return (Object.entries(o.mix) as [TaskKind, number][])
    .filter(([, w]) => w > 0)
    .map(([k, w]) => ({
      id: uid(s, "t"),
      kind: k,
      tech: taskTech(o, k),
      total: Math.max(0.5, Math.round(pts * w * 2) / 2),
      done: 0,
      who: [],
    }));
}

/** Can this team take the offer? The best person must meet the skill bar on the main task. */
export function teamMeetsBar(s: GameState, teamId: string, o: Offer): { ok: boolean; best: number } {
  const t = s.teams.find((x) => x.id === teamId);
  const main = (Object.entries(o.mix) as [TaskKind, number][]).sort((a, b) => b[1] - a[1])[0][0];
  const away = t?.sub ? placedMap(s) : null;
  const best = Math.max(
    0,
    ...(t?.members || []).map((id) => {
      const p = s.people.find((x) => x.id === id);
      return p && !away?.has(id) ? taskFit(p, main, null) : 0;
    }),
  );
  return { ok: best >= o.need * 0.9, best };
}

/** Liquidated damages: a fixed share of the fee per day late, capped. Big clients write stricter contracts. */
export const PEN_CAP = 0.25;
export const penRate = (c: { big?: boolean; client: string }) => ((c.big ?? BIG_TYPES.has(c.client)) ? 0.02 : 0.01);
export const latePenalty = (c: { big?: boolean; client: string }, daysLate: number) => Math.min(PEN_CAP, penRate(c) * daysLate);
/** A client you work for the first time joins your client list. */
export function ensureClient(s: GameState, o: Pick<Offer, "client" | "ctype" | "big">) {
  if (!s.clients[o.client])
    s.clients[o.client] = {
      cc: hqCountry(s),
      city: homeCityOf(s),
      name: o.client,
      type: o.ctype,
      big: o.big,
      gigs: 0,
      paid: 0,
      days: 0,
      onTime: 0,
      late: 0,
      latePay: 0,
      sat: 60,
      since: s.day,
      last: -99,
      lastOffer: s.day,
      asked: -999,
      courted: -1,
    };
}
export function takeOffer(s: GameState, id: string, teamId: string, share: number): string {
  const o = s.offers.find((x) => x.id === id);
  const t = s.teams.find((x) => x.id === teamId);
  if (!o || !t) return tr("That offer is gone.");
  if (s.employment) return tr("You work full time for {{client}}. Quit first to take client work.", { client: s.employment.client });
  if (o.kind === "project" && !s.company) return tr("Projects need a registered company.");
  if (o.big && !s.company)
    return tr("{{client}} only works with suppliers who can issue a proper invoice. Register as self-employed first.", {
      client: o.client,
    });
  if (o.big && !s.bank) return tr("{{client}} pays larger invoices through a business bank account. Open one first.", { client: o.client });
  if (!teamMeetsBar(s, teamId, o).ok) return tr("{{name}} isn't skilled enough for this one yet.", { name: t.name });
  const pay = gigPayFor(s, o);
  const c: Contract = {
    id: uid(s, "c"),
    big: o.big,
    key: o.key,
    client: o.client,
    ctype: o.ctype,
    kind: o.kind,
    title: o.title,
    tech: o.tech,
    pay,
    tasks: tasksFor(s, o),
    start: s.day,
    dl: calDaysFor(s, s.day, o.dl, hqCountry(s)),
    wdl: o.dl,
    dep: o.dep,
    paidDep: 0,
    net: o.net,
    rep: o.rep,
    cl: o.cl,
    sub: t.sub,
  };
  s.contracts.push(c);
  s.offers = s.offers.filter((x) => x !== o);
  if (o.kind === "gig") s.referral = false;
  if (c.dep) {
    c.paidDep = Math.round(pay * c.dep);
    earn(s, "Client work|Deposits", c.paidDep, `Deposit (${Math.round(c.dep * 100)}%): ${c.title}`, c.sub, c.client);
  }
  // the team splits its time: the contract gets `share`, existing work keeps the rest
  t.alloc = t.alloc.filter((a) => targetValid(s, a.target));
  // [#220] with fixed percentages, the team's own split for client jobs wins over the one-size default
  if (!(share >= 0.999 && addJobFixed(t, { kind: "contract", id: c.id }))) addAlloc(t, { kind: "contract", id: c.id }, share);
  ensureClient(s, o);
  s.clients[o.client].paid += c.paidDep ?? 0; // [#178] what a client paid is cash received: the deposit now, invoices when paid
  return "";
}
export const contractPct = (c: Contract) =>
  (100 * c.tasks.reduce((a, t) => a + t.done, 0)) /
  Math.max(
    0.01,
    c.tasks.reduce((a, t) => a + t.total, 0),
  );

/** Finished contracts: invoice, client satisfaction, reputation, maybe a job offer. */
export function contractsTick(s: GameState) {
  const r = rng(s);
  for (const c of s.contracts.slice()) {
    if (!c.tasks.every((t) => t.done >= t.total)) {
      paceDay(s, c);
      lateAhead(s, c);
      continue;
    }
    const took = s.day - c.start,
      late = took > c.dl,
      daysLate = Math.max(0, took - c.dl),
      penPct = latePenalty(c, daysLate);
    const pay = Math.round(c.pay * (1 - penPct));
    informalIncome(s, c.client, pay);
    const owed = Math.max(0, pay - c.paidDep),
      rel = reliability(s, c.client);
    const cl0 = s.clients[c.client],
      kc = c.cl ?? {};
    const delay = r.chance(rel) ? 0 : Math.round(r.exponential(20) * (kc.late ? 0.6 : 1)) + 3; // [M18]; late fees make them pay sooner [M65]
    const badP = (1 - rel) * 0.15 * ((cl0?.unpaid ?? 0) > 0 ? 2 : 1) * (kc.keep ? 0.3 : 1) * (kc.late ? 0.7 : 1);
    if (owed > 0)
      s.receivables.push({
        id: uid(s, "inv"),
        client: c.client,
        title: c.title,
        amt: owed,
        issued: s.day,
        due: s.day + c.net,
        pays: s.day + c.net + delay,
        bad: r.chance(badP),
        cl: c.cl,
        note: `${c.title}${late ? ` · ${Math.round(penPct * 100)}% late penalty` : ""}`,
        sub: c.sub,
      });
    // [M78] good work moves reputation toward a ceiling set by the size of the work (partial adjustment):
    // small gigs alone make you known locally (≈35), projects regionally (≈65), big-client work nationally (≈85)
    const ceil = c.kind === "project" ? (c.big ? 85 : 65) : pay >= 2000 ? 45 : 35,
      gain = (c.kind === "project" ? 4 : pay >= 2000 ? 2 : 1) * Math.max(0, (ceil - s.rep) / ceil);
    repAdd(
      s,
      late ? -Math.min(2, 0.3 + daysLate / 14) : gain,
      late ? `Delivered late to ${c.client}` : `Delivered ${c.kind === "project" ? "a project" : "a gig"} on time for ${c.client}`,
    );
    s.gigsDone++;
    for (const x of s.people)
      if (x.activities.some((a) => a.target?.kind === "contract" && a.target.id === c.id))
        x.rec["Contracts delivered"] = (x.rec["Contracts delivered"] || 0) + 1;
    const cl = s.clients[c.client];
    cl.gigs++; // [#178] the pay comes in as the deposit and the invoice, counted when each is paid
    cl.days += Math.max(1, took);
    if (late) cl.late++;
    else cl.onTime++;
    cl.sat = clamp(ewma(cl.sat, late ? Math.max(10, 55 - daysLate * 3) : 85, 0.4), 0, 100);
    cl.last = s.day;
    const team = s.teams.find((t) => t.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id));
    s.gigHist.push({
      title: c.title,
      client: c.client,
      pay,
      penalty: Math.round(c.pay) - pay,
      late,
      day: s.day,
      team: team?.name || "",
      kind: c.kind,
      ctype: c.ctype,
      big: !!c.big,
      took: Math.max(1, took),
      pd: Math.round(c.tasks.reduce((a, t) => a + t.total, 0)),
      auto: c.auto,
      tech: c.tech ?? undefined,
      sub: c.sub,
    });
    if (s.gigHist.length > 600) s.gigHist.shift();
    // a gig can teach the people who did it the technology
    if (c.tech)
      for (const t of c.tasks)
        for (const pid of new Set(t.who)) {
          const p = s.people.find((x) => x.id === pid);
          if (p && !p.techs.includes(c.tech) && r.chance(0.5)) p.techs.push(c.tech);
        }
    s.contracts = s.contracts.filter((x) => x !== c);
    releaseContract(s, c.id);
    feed(
      s,
      "good",
      feedMsg("Delivered: {{title}}", { title: c.title }),
      feedMsg("{{client}} will pay {{v1}}{{v2}}{{v3}}.", {
        client: c.client,
        v1: fmt$(pay),
        v2: late
          ? feedMsg(" ({{daysLate}} days late: −{{v1}}% penalty)", { daysLate, v1: Math.round(penPct * 100) })
          : feedMsg(" ({{took}} of {{dl}} days)", { took, dl: c.dl }),
        v3: c.net ? feedMsg(", Net {{net}}", { net: c.net }) : "",
      }),
    );
    maybeJobOffer(s, cl);
  }
  // overdue contracts: the client gets impatient
  for (const c of s.contracts.slice()) {
    const over = s.day - c.start - c.dl;
    if (over === 1)
      feed(
        s,
        "bad",
        feedMsg("{{title}} is late", { title: c.title }),
        feedMsg("{{client}} expected it by now. The penalty clause costs {{v1}}% of the fee per day, up to {{v2}}%.", {
          client: c.client,
          v1: Math.round(penRate(c) * 100),
          v2: Math.round(PEN_CAP * 100),
        }),
      );
    // very late: the client walks away and pays half of what's been done
    if (over > Math.max(10, c.dl * 0.5)) {
      const pct = contractPct(c) / 100,
        pay = Math.round(c.pay * pct * 0.5);
      s.contracts = s.contracts.filter((x) => x !== c);
      releaseContract(s, c.id);
      if (pay > c.paidDep)
        s.receivables.push({
          id: uid(s, "inv"),
          client: c.client,
          title: c.title,
          amt: pay - c.paidDep,
          issued: s.day,
          due: s.day + 30,
          pays: s.day + 45,
          bad: false,
          note: `${c.title} · cancelled, partial payment`,
          sub: c.sub,
        });
      const cl = s.clients[c.client];
      if (cl) {
        cl.sat = Math.max(0, cl.sat - 40);
        cl.cancelled = (cl.cancelled ?? 0) + 1; // not delivered: it isn't a late delivery too
      }
      repAdd(s, -3, `${c.client} cancelled a late job`);
      feed(
        s,
        "bad",
        // [#179] the job's title often names the client already: say it once
        c.title.includes(c.client)
          ? feedMsg("Cancelled: {{title}}", { title: c.title })
          : feedMsg("{{client}} cancelled: {{title}}", { client: c.client, title: c.title }),
        feedMsg("{{over}} days past the deadline. They'll pay half of the {{v1}}% that was done{{v2}}.", {
          over,
          v1: Math.round(pct * 100),
          v2: c.paidDep ? feedMsg(", minus the deposit") : "",
        }),
      );
    }
  }
}

export function receivablesTick(s: GameState) {
  collectionsTick(s);
  collectionsAutoTick(s);
  const pol = collectionsPolicy(s);
  s.receivables = s.receivables.filter((inv) => {
    const over = s.day - inv.due;
    const c = s.clients[inv.client];
    if (inv.bad && pol.writeOffAfter > 0 && over >= pol.writeOffAfter) {
      logTx(s, "Client work|Bad debts", 0, `Written off: ${inv.client} never paid ${fmt$(inv.amt)}`);
      if (c) {
        c.latePay++;
        c.sat = Math.max(0, c.sat - 20);
      }
      logCollection(s, inv, "writeOff", { auto: true, byRole: "rule", result: "writtenOff", amount: inv.amt });
      feed(
        s,
        "bad",
        feedMsg("{{client}} never paid", { client: inv.client }),
        feedMsg("{{v0}} written off after {{days}} days. Next time, ask for money upfront.", {
          v0: fmt$(inv.amt),
          days: over,
        }),
      );
      return false;
    }
    if (!inv.bad && s.day >= inv.pays) {
      earn(
        s,
        "Client work|Invoices",
        inv.amt,
        s.day > inv.due ? `${inv.note} · paid ${s.day - inv.due} days late` : inv.note,
        inv.sub,
        inv.client,
      );
      if (c) c.paid += inv.amt; // [#178] cash received
      if (s.day > inv.due && c) c.latePay++;
      logCollection(s, inv, "paid", { result: "paid", amount: inv.amt });
      feed(
        s,
        s.day > inv.due ? "bad" : "good",
        s.day > inv.due
          ? feedMsg("{{client}} paid {{v1}} days late", { client: inv.client, v1: s.day - inv.due })
          : feedMsg("{{client}} paid their invoice", { client: inv.client }),
        feedMsg("{{v0}} for {{title}}.", { v0: fmt$(inv.amt), title: inv.title }),
      );
      return false;
    }
    // collections: someone in finance chasing an overdue invoice brings payment forward
    if (over > 0 && !inv.bad && s.today.finance > 0 && rng(s).chance(Math.min(0.5, 0.12 * s.today.finance)))
      inv.pays = Math.min(inv.pays, s.day + 1);
    if (over === 1)
      feed(
        s,
        "bad",
        feedMsg("{{client}}'s invoice is overdue", { client: inv.client }),
        feedMsg("{{v0}} was due yesterday.", { v0: fmt$(inv.amt) }),
      );
    return true;
  });
}
export const owedTotal = (s: GameState) => s.receivables.reduce((a, i) => a + i.amt, 0);

// ---------- full-time job offers [M30]: a discrete-time hazard per delivered contract ----------
export function jobOfferChance(s: GameState, c: Client): number {
  if (!isSolo(s) || s.employment || s.jobOffer || c.offeredJob != null || c.gigs < 2 || c.sat < 70) return 0;
  return 0.035 * (c.big ? 2.5 : 1) * Math.pow(c.sat / 100, 2) * Math.min(1, c.gigs / 4);
}
function maybeJobOffer(s: GameState, c: Client) {
  const r = rng(s);
  if (!r.chance(jobOfferChance(s, c))) return;
  c.offeredJob = s.day;
  // they offer the going rate for your level, a bit more if they're big and keen
  const me = founder(s),
    track = me.sk.indexOf(core(me)),
    raw = Math.min(4, levelIn(me.sk[track])),
    intern = raw < 0,
    lvl = Math.max(0, raw);
  const salary = Math.round((marketPay(lvl, year(s)) * priceLevel(s) * (intern ? 0.5 : 1) * payDraw(r, lvl) * (c.big ? 1.1 : 1)) / 50) * 50;
  s.jobOffer = {
    id: uid(s, "jo"),
    client: c.name,
    ctype: c.type,
    salary,
    expires: s.day + 10,
    sideShare: 0.15,
    lvl,
    intern,
    track,
    role: jobTitle(track, lvl, intern, year(s)),
  };
  feed(
    s,
    "decision",
    feedMsg("{{name}} wants to hire you full time", { name: c.name }),
    feedMsg(
      "They loved your work and offer a permanent job: {{v0}}, steady, no invoices to chase. You'd stop freelancing; your own products only get your evenings.",
      { v0: salaryStr(salary, s) },
    ),
    [
      { label: feedMsg("Accept ({{v0}}/yr)", { v0: fmt$(salary * 12) }), action: { t: "acceptJob" } },
      { label: feedMsg("Ask for 15% more"), action: { t: "counterJob" } },
      { label: feedMsg("Decline"), action: { t: "declineJob" } },
    ],
    c.name,
  );
}
const me0 = (s: GameState) => s.people.find((p) => p.founder)!;
export function acceptJob(s: GameState): string {
  const o = s.jobOffer;
  if (!o || s.day > o.expires) return tr("That offer has expired.");
  if (!isSolo(s)) return tr("You have employees. You can't take a job and leave them.");
  if (s.contracts.length) return tr("Finish your client work first: you can't leave a client halfway.");
  if (s.employment) {
    payday(s, true);
    cvEnd(s, `Left for ${o.client}`);
  }
  s.employment = {
    client: o.client,
    salary: o.salary,
    since: s.day,
    sideShare: o.sideShare,
    raiseAt: s.day + 365,
    lvl: o.lvl ?? 1,
    role: o.role ?? "Web developer",
    reviews: 0,
    intern: o.intern,
    track: o.track ?? 0,
    techs: o.techs,
    remote: o.remote,
    city: o.city ?? homeCityOf(s),
  };
  if (o.intern) s.employment.raiseAt = s.day + 182;
  me0(s).vacUsed = 0; // a new job, a new holiday count
  cvStart(s, o.client, o.ctype, o.role ?? "Web developer", { city: s.employment.city, remote: !!o.remote });
  s.jobOffer = null;
  s.offers = [];
  const me = founder(s),
    was = me.salary;
  me.salary = 0;
  feed(
    s,
    "good",
    feedMsg("You joined {{client}}", { client: o.client }),
    feedMsg(
      "Full time, {{v0}}, paid into your own account monthly. You stopped paying yourself from the business (was {{v1}}); change it on the Life screen. Your products get your evenings ({{v2}}% of your time). Quit any time from the Client work screen.",
      { v0: salaryStr(o.salary, s), v1: fmt$(was), v2: Math.round(o.sideShare * 100) },
    ),
    undefined,
    o.client,
  );
  return "";
}
export function counterJob(s: GameState): string {
  const o = s.jobOffer;
  if (!o) return "";
  const r = rng(s);
  const c = s.clients[o.client],
    more = Math.min(Math.round((o.salary * 1.15) / 50) * 50, rangeTop(s, o)); // [#389] up to the top of their pay range
  if (r.chance(0.25 + (c ? (c.sat - 70) / 100 : 0)) && more > o.salary) {
    o.salary = more;
    feed(
      s,
      "decision",
      feedMsg("{{client}} agreed to {{v1}} a year", { client: o.client, v1: fmt$(o.salary * 12) }),
      feedMsg("The offer stands for a few more days."),
      [
        { label: feedMsg("Accept ({{v0}}/mo)", { v0: fmt$(o.salary) }), action: { t: "acceptJob" } },
        { label: feedMsg("Decline"), action: { t: "declineJob" } },
      ],
      o.client,
    );
    return tr("{{client}} agreed to {{v1}}.", { client: o.client, v1: fmt$(o.salary) });
  }
  if (r.chance(0.3)) {
    s.jobOffer = null;
    return tr("{{client}} withdrew the offer. They hired someone else.", { client: o.client });
  }
  feed(
    s,
    "decision",
    feedMsg("{{client}} can't go higher", { client: o.client }),
    feedMsg("{{v0}} is their best offer.", { v0: salaryStr(o.salary, s) }),
    [
      { label: feedMsg("Accept ({{v0}}/yr)", { v0: fmt$(o.salary * 12) }), action: { t: "acceptJob" } },
      { label: feedMsg("Decline"), action: { t: "declineJob" } },
    ],
    o.client,
  );
  return tr("{{client}} can't go higher.", { client: o.client });
}
export function quitJob(s: GameState) {
  const e = s.employment;
  if (!e) return;
  const c = s.clients[e.client];
  if (c && s.day - e.since < 180) c.sat = Math.max(0, c.sat - 15);
  payday(s, true);
  s.employment = null;
  cvEnd(s, "Resigned");
  feed(
    s,
    "",
    feedMsg("You left {{client}}", { client: e.client }),
    feedMsg("Back to being your own boss after {{v0}} months. Clients will start calling again.", {
      v0: Math.round((s.day - e.since) / 30),
    }),
    undefined,
    e.client,
  );
}
export function employmentTick(s: GameState) {
  const e = s.employment;
  if (e && s.day >= e.raiseAt) {
    e.raiseAt += 365;
    e.reviews = (e.reviews ?? 0) + 1;
    e.salary = Math.round((e.salary * 1.03) / 10) * 10;
    feed(
      s,
      "good",
      feedMsg("{{client}} gave you a raise", { client: e.client }),
      feedMsg("Now {{v0}}.", { v0: salaryStr(e.salary, s) }),
      undefined,
      e.client,
    );
  }
  if (s.jobOffer && s.day > s.jobOffer.expires) {
    feed(
      s,
      "",
      feedMsg("{{client}}'s job offer expired", { client: s.jobOffer.client }),
      feedMsg("They found someone else."),
      undefined,
      s.jobOffer.client,
    );
    s.jobOffer = null;
  }
}

export function prospect(s: GameState): string {
  if (s.prospectUntil > s.day) return tr("You're already networking.");
  s.prospectUntil = s.day + 3;
  return tr("You call old contacts and visit businesses. Offers come three times as fast for 3 days.");
}
export function courtClient(s: GameState, name: string): string {
  const c = s.clients[name];
  if (!c || s.day - c.asked < 60 || c.sat < 50) return "";
  c.asked = s.day;
  c.courted = s.day + 30;
  if (rng(s).chance((c.sat / 100) * 0.5) && s.offers.length < 8) {
    const o = makeOffer(s, c.big ? "project" : "gig", name);
    if (o) {
      s.offers.push(o);
      return tr("{{name}} has something for you. Check the open offers.", { name });
    }
  }
  return tr("{{name}} will keep you in mind.", { name });
}
export const founderFitFor = (s: GameState, o: Offer) => {
  const main = (Object.entries(o.mix) as [TaskKind, number][]).sort((a, b) => b[1] - a[1])[0][0];
  return taskFit(founder(s), main, null);
};

/** Share of its team's time a contract gets today (normalised like the daily allocation). */
export function contractShare(s: GameState, c: Contract): { team: string; share: number } | null {
  const t = s.teams.find((x) => x.alloc.some((a) => a.target.kind === "contract" && a.target.id === c.id));
  if (!t) return null;
  const tot = t.alloc.reduce((a, x) => a + x.share, 0) || 1;
  return { team: t.id, share: t.alloc.find((a) => a.target.kind === "contract" && a.target.id === c.id)!.share / tot };
}
export const workLeft = (c: Contract) => c.tasks.reduce((a, t) => a + Math.max(0, t.total - t.done), 0);
/** Calendar days to finish at a given share of the team, from the pace observed so far (needs 3+ days of history). */
export function etaAt(s: GameState, c: Contract, share: number): number | null {
  // [#213] from the smoothed pace once it has 3 working days: each day's work at that day's share, so a share that
  // changed later, or a weekend, doesn't move it; then working days → calendar days on your schedule
  if (c.pace && (c.paceN ?? 0) >= 3) {
    const wd = workLeft(c) / Math.max(1e-3, c.pace * share),
      perWeek = SCHED_DAYS[s.sched.days].d.length;
    return Math.ceil((wd * 7) / perWeek);
  }
  const cur = contractShare(s, c),
    el = s.day - c.start,
    done = c.tasks.reduce((a, t) => a + t.done, 0);
  if (!cur || el < 3 || done <= 0) return null;
  const perShare = done / el / Math.max(0.05, cur.share);
  return Math.ceil(workLeft(c) / Math.max(1e-3, perShare * share));
}
/** Working days a job's pace is smoothed over (exponential smoothing, α = 2 ÷ (N + 1)). */
export const PACE_DAYS = 10;
/** [#213] Once a day: today's work on the job ÷ its share of the team today, smoothed over about two working weeks.
 *  Only scheduled working days count; a holiday or sick day on one is a real slow day and stays in. */
function paceDay(s: GameState, c: Contract) {
  const done = c.tasks.reduce((a, t) => a + t.done, 0),
    first = c.doneY == null, // the job's first day, or a save from before this
    d = done - (c.doneY ?? done);
  c.doneY = done;
  const cur = contractShare(s, c);
  if (first || !cur || !workday(s)) return;
  const obs = d / Math.max(0.05, cur.share),
    a = 2 / (PACE_DAYS + 1);
  c.pace = c.pace == null ? obs : c.pace + a * (obs - c.pace);
  c.paceN = (c.paceN ?? 0) + 1;
}
/** [#164] Once per job: at today's pace it will miss its deadline, while there's still time to do something about it. */
function lateAhead(s: GameState, c: Contract) {
  if (c.lateWarned || s.day % 7 !== 0) return;
  const cur = contractShare(s, c),
    left = c.dl - (s.day - c.start),
    eta = cur ? etaAt(s, c, cur.share) : null;
  if (eta == null || left < 5 || eta <= left) return;
  c.lateWarned = s.day;
  feed(
    s,
    "bad",
    feedMsg("{{title}} is heading for a late delivery", { title: c.title }),
    feedMsg(
      "At its current pace {{title}} for {{client}} needs about {{eta}} more days, and its deadline is in {{left}}. Give it more of its team's time (high priority), put more people on it, or ask the client for more time.",
      { title: c.title, client: c.client, eta, left },
    ),
  );
}
/** What happens to a team's other contracts if a new job takes `share` of its time. */
export function slowdown(s: GameState, teamId: string, share: number) {
  return s.contracts
    .map((c) => {
      const cur = contractShare(s, c);
      if (!cur || cur.team !== teamId) return null;
      const left = c.dl - (s.day - c.start);
      const now = etaAt(s, c, cur.share),
        after = etaAt(s, c, cur.share * (1 - share));
      return { c, left, now, after };
    })
    .filter(Boolean) as { c: Contract; left: number; now: number | null; after: number | null }[];
}

/** When a team is free again: the projected finish of the last contract it's working on. */
export function teamFreeIn(s: GameState, teamId: string): { days: number; committed: number } {
  const t = s.teams.find((x) => x.id === teamId);
  if (!t) return { days: 0, committed: 0 };
  const tot = t.alloc.reduce((a, x) => a + x.share, 0) || 1;
  const committed = t.alloc.filter((a) => a.target.kind === "contract").reduce((a, x) => a + x.share, 0) / tot;
  const days = Math.max(
    0,
    ...s.contracts.map((c) => {
      const cur = contractShare(s, c);
      if (!cur || cur.team !== teamId) return 0;
      return etaAt(s, c, cur.share) ?? Math.max(0, c.dl - (s.day - c.start));
    }),
  );
  return { days, committed };
}

/** Estimated calendar days for a team giving `share` of its time: each kind of work at its best person's real pace
 * (skill fit, morale, hours, gear, team overhead), in parallel up to the team's size, minus project switching (Weinberg). */
export function offerEta(s: GameState, o: Offer, teamId: string, share: number) {
  const t = s.teams.find((x) => x.id === teamId);
  if (!t) return Infinity;
  const away = t.sub ? placedMap(s) : null, // [#266] people at a client's office don't work on projects
    ppl = t.members.map((id) => s.people.find((p) => p.id === id)!).filter((p) => p && !away?.has(p.id));
  if (!ppl.length) return Infinity;
  const kinds = Object.entries(o.mix) as [TaskKind, number][];
  // [#350] each at the pace their role does that work; with nobody for it, the developers do it at half pace (as in the work itself)
  const paceFor = (p: Person, k: TaskKind) =>
    paceOn(p, k) || (!ppl.some((q) => canDo(q, k)) && (p.founder || roleOf(p.role).d === "eng") ? 0.5 : 0);
  const serial = kinds.reduce(
    (a, [k, w]) => a + (o.d * w) / Math.max(0.05, ...ppl.map((p) => rate(s, p, taskFit(p, k, o.tech) * paceFor(p, k)))),
    0,
  );
  const pace = (o.d / Math.max(1e-6, serial)) * Math.min(ppl.length, kinds.length) * switchKeep(projectsOf(t.alloc) + 1, "eng");
  // a team with other work keeps at least 10% for it (by workload)
  const sh =
    projectsOf(t.alloc) > 0 && !t.manual
      ? Math.min(share, 0.9, t.alloc.some((a) => a.target.kind === "product") ? 1 - (t.keep ?? 0) : 1)
      : share;
  // [#164] employees take their paid leave during the job; the founder only takes the holidays you book
  const avail = ppl.reduce((a, p) => a + availability(s, p), 0) / ppl.length;
  return Math.ceil(o.d / Math.max(0.02, pace * sh * avail)); // working days, like the deadline [M109]
}
/** [#164] Share of working days someone is at work: an employee is away for their yearly paid leave (vacAllow, the
 *  country's statutory minimum or your policy) out of ~252 working days; public holidays are already left out of the
 *  deadline's working days, and the founder takes holidays only when booked. */
export const availability = (s: GameState, p: Person) => (p.founder ? 1 : Math.max(0.75, 1 - vacAllow(s, p) / 252));

/** [M108] Your salesperson negotiates an offer. They read the client: an estimate of the hidden top price with error
 * σ = 30% × (1 − sales skill/100), and they only push to 95% of that estimate (never past +25%), so good sellers rarely
 * lose a deal. They ask for more time when the team's estimate is tight (over 85% of the deadline), and for a deposit and
 * faster payment when the client's habits allow it (what a good account manager knows). Bargaining against a hidden
 * reservation price with an informed first offer: Raiffa (1982), The Art and Science of Negotiation. */
export function salesNegotiate(
  s: GameState,
  id: string,
  teamId?: string,
  may: { price?: boolean; time?: boolean; pay?: boolean } = {},
): string[] {
  const ok = { price: may.price !== false, time: may.time !== false, pay: may.pay !== false };
  const g = s.offers.find((x) => x.id === id),
    sp = salesLead(s);
  if (!g || !sp) return [];
  const r = rng(s),
    skill = sv(sp, "sales") / 100,
    notes: string[] = [],
    who = sp.name.split(" ")[0];
  const t = teamId ?? clientTeam(s)?.id ?? s.teams[0]?.id;
  // time first: a deadline you'd miss is worth more than a few euros
  const eta = t ? offerEta(s, g, t, 1 / (1 + s.contracts.filter((c) => contractShare(s, c)?.team === t).length)) : 0;
  if (ok.time && !g.neg.t && eta > g.dl * 0.85) {
    const before = g.dl;
    g.patience = Math.min(1, g.patience + skill * 0.15);
    negotiate(s, id, "t");
    notes.push(g.dl > before ? `more time: ${before} → ${g.dl} days` : "asked for more time: no");
  }
  const pr = profile(s, g.client);
  if (ok.pay && !g.neg.d && g.dep < 0.5 && pr.dep !== "never" && skill > 0.35) {
    const before = g.dep;
    negotiate(s, id, "dep");
    notes.push(g.dep > before ? `deposit ${Math.round(g.dep * 100)}%` : "asked for a deposit: no");
  }
  if (ok.pay && !g.neg.n && g.net && pr.net !== "strict" && skill > 0.35) {
    const before = g.net;
    negotiate(s, id, "net");
    notes.push(g.net < before ? (g.net ? `paid in ${g.net} days` : "paid on delivery") : "asked for faster payment: no");
  }
  if (ok.price && !g.neg.p && s.offers.includes(g)) {
    const est = g.res * Math.exp(r.gauss(0, 0.3 * (1 - skill))),
      target = Math.min(g.pay * 1.25, est * 0.95);
    if (target > g.pay * 1.03) {
      g.neg.p = true;
      const ask = Math.round(target / 10) * 10,
        before = g.pay;
      if (ask <= g.res) {
        g.pay = ask;
        g.replies.push(`Accepted ${fmt$(ask)}.`);
        notes.push(`price ${fmt$(before)} → ${fmt$(ask)}`);
      } else if (r.chance(logistic(ask / g.res - 1, 12, 0.15) * (1 - skill * 0.5))) {
        s.offers = s.offers.filter((x) => x !== g);
        notes.push(`pushed the price too far: ${g.client} walked away`);
      } else {
        g.pay = Math.max(g.pay, Math.round(g.res / 10) * 10);
        g.replies.push(`Countered: ${fmt$(g.pay)} is as high as they go.`);
        notes.push(`price ${fmt$(before)} → ${fmt$(g.pay)} (their top)`);
      }
    } else notes.push("price: no room, kept it");
  }
  if (s.offers.includes(g)) g.replies.push(`${who} negotiated: ${notes.join("; ")}.`);
  return notes.map((n) => n);
}

/** [M105] Sales autopilot: your best salesperson takes suitable client work for the client team, by your rules.
 * Each weekday, among open offers the team qualifies for: pay per person-day ≥ the floor, the team finishes before the
 * deadline (offerEta), and taking it doesn't make a job in progress late (slowdown). The best pay per day is taken,
 * at most one a day and up to the job limit. Greedy selection by value density (pay ÷ effort): the classic heuristic
 * for knapsack-style job selection (Dantzig 1957). */
export interface AutoClients {
  on: boolean;
  minDay: number;
  maxJobs: number;
  neg?: { price?: boolean; time?: boolean; pay?: boolean };
}
export const salesLead = (s: GameState): Person | undefined => {
  let best: Person | undefined,
    most = Number.NEGATIVE_INFINITY;
  for (const p of s.people) {
    if (roleOf(p.role).d !== "sales") continue;
    const skill = sv(p, "sales");
    if (skill > most) [best, most] = [p, skill];
  }
  return best;
};
export const clientTeam = (s: GameState) => s.teams.find((t) => t.focus === "clients");
/** [M120] Every team doing client work (an organization can have several). */
/** The parent's client teams: an outsourcing company's teams take their work from that company [#350]. */
export const clientTeams = (s: GameState) => s.teams.filter((t) => t.focus === "clients" && t.members.length && !t.sub);

/** [#275] Client work intake and capacity policy. Optional fields keep old saves loading; legacy autoClients minDay /
 * maxJobs / neg are the fallback until a policy is saved. */
export interface ClientPolicy {
  maxJobs?: number;
  maxShare?: number;
  minDay?: number;
  minDays?: number;
  maxDays?: number;
  risk?: "strict" | "balanced" | "bold";
  neg?: { price?: boolean; time?: boolean; pay?: boolean };
  teams?: string[];
  spread?: "even" | "fill";
  setBy?: string;
  setByName?: string;
  setByRole?: string;
  setDay?: number;
}
export interface EffectiveClientPolicy {
  maxJobs: number;
  maxShare: number;
  minDay: number;
  minDays: number;
  maxDays: number;
  risk: "strict" | "balanced" | "bold";
  neg: { price?: boolean; time?: boolean; pay?: boolean };
  teams: string[];
  spread: "even" | "fill";
  setBy?: string;
  setByName?: string;
  setByRole?: string;
  setDay?: number;
}
const defaultMinDay = (s: GameState) => Math.round((dayRate(year(s)) * priceLevel(s)) / 10) * 10;
/** [#275] Effective policy: saved policy over legacy autopilot defaults. */
export function clientPolicy(s: GameState): EffectiveClientPolicy {
  const p = s.clientPolicy ?? {},
    a = s.autoClients;
  const teams = (p.teams ?? []).filter((id) => s.teams.some((t) => t.id === id && t.focus === "clients"));
  return {
    maxJobs: Math.max(0, Math.min(30, Math.round(p.maxJobs ?? a?.maxJobs ?? 2))),
    maxShare: clamp(p.maxShare ?? 1, 0.1, 1),
    minDay: Math.max(0, p.minDay ?? a?.minDay ?? defaultMinDay(s)),
    minDays: Math.max(0, p.minDays ?? 0),
    maxDays: p.maxDays != null && p.maxDays > 0 ? Math.max(1, p.maxDays) : 9999,
    risk: p.risk ?? "balanced",
    neg: p.neg ?? a?.neg ?? { price: true, time: true, pay: true },
    teams,
    spread: p.spread ?? "even",
    setBy: p.setBy,
    setByName: p.setByName,
    setByRole: p.setByRole,
    setDay: p.setDay,
  };
}
/** [#275] Who tunes intake: the Client work organization's director, else the VP of Sales seat, else the best salesperson. */
export function clientPolicyActor(s: GameState): { id: string; name: string; role: string; skill: number } | null {
  const org = (s.orgs ?? []).find((o) => o.duty === "clients"),
    dir = org?.director ? s.people.find((p) => p.id === org.director) : undefined;
  const mk = (p: Person, role: string) => ({
    id: p.id,
    name: p.name,
    role,
    skill: Math.round(0.5 * (p.lead ?? 0) + 0.5 * p.sk[3]),
  });
  if (dir) return mk(dir, tr("Client work director"));
  const vp = s.people
    .filter((p) => !p.founder && roleOf(p.role).d === "sales" && p.track === "mgr" && p.level >= TOP_MGR)
    .sort((a, b) => (b.lead ?? 0) + b.sk[3] - (a.lead ?? 0) - a.sk[3])[0];
  if (vp) return mk(vp, tr("VP of Sales"));
  const lead = salesLead(s);
  return lead ? mk(lead, tr("Sales lead")) : null;
}
/** [#275] Save policy changes, clamped to safe limits, and keep the old autopilot fields in sync. */
export function setClientPolicy(s: GameState, patch: Partial<ClientPolicy>): string {
  const cur = clientPolicy(s),
    next: EffectiveClientPolicy = {
      ...cur,
      ...patch,
      neg: patch.neg ? { ...cur.neg, ...patch.neg } : cur.neg,
    };
  const actor = clientPolicyActor(s),
    founder = s.people.find((p) => p.founder);
  s.clientPolicy = {
    maxJobs: Math.max(0, Math.min(30, Math.round(next.maxJobs || 0))),
    maxShare: clamp(next.maxShare, 0.1, 1),
    minDay: Math.max(0, next.minDay),
    minDays: Math.max(0, next.minDays),
    maxDays: Math.max(next.minDays || 0, next.maxDays) || 9999,
    risk: next.risk,
    neg: next.neg,
    teams: next.teams.filter((id) => s.teams.some((t) => t.id === id && t.focus === "clients")),
    spread: next.spread,
    setBy: actor?.id ?? founder?.id,
    setByName: actor?.name ?? founder?.name,
    setByRole: actor?.role ?? tr("CEO"),
    setDay: s.day,
  };
  s.autoClients ??= { on: false, minDay: s.clientPolicy.minDay!, maxJobs: s.clientPolicy.maxJobs! };
  s.autoClients.minDay = s.clientPolicy.minDay!;
  s.autoClients.maxJobs = s.clientPolicy.maxJobs!;
  s.autoClients.neg = s.clientPolicy.neg;
  return tr("Client work intake policy updated.");
}
/** [#275] Whether an offer is allowed by the intake policy for a team (or for any allowed team). */
export function clientPolicyCheck(s: GameState, o: Offer, teamId?: string): { ok: boolean; reasons: string[]; teamId?: string } {
  const pol = clientPolicy(s),
    reasons: string[] = [];
  const payDay = gigPayFor(s, o) / Math.max(1, o.d),
    marketDay = Math.max(1, dayRate(year(s)) * priceLevel(s)),
    margin = 1 - marketDay / Math.max(1, payDay);
  if (payDay < pol.minDay)
    reasons.push(tr("Day rate {{v0}} is below the {{v1}} floor.", { v0: fmt$(Math.round(payDay)), v1: fmt$(Math.round(pol.minDay)) }));
  if (o.d < pol.minDays) reasons.push(tr("Job size {{v0}} person-days is below the minimum {{v1}}.", { v0: o.d, v1: pol.minDays }));
  if (o.d > pol.maxDays) reasons.push(tr("Job size {{v0}} person-days is above the maximum {{v1}}.", { v0: o.d, v1: pol.maxDays }));
  const ts = clientTeams(s).filter((t) => !pol.teams.length || pol.teams.includes(t.id));
  if (!ts.length) reasons.push(tr("No client team is allowed by the policy."));
  if (teamId) {
    const t = s.teams.find((x) => x.id === teamId);
    if (!t) reasons.push(tr("That team is gone."));
    else {
      if (pol.teams.length && !pol.teams.includes(t.id))
        reasons.push(tr("{{name}} is not allowed client work by the policy.", { name: t.name }));
      const mine = s.contracts.filter((c) => contractShare(s, c)?.team === t.id).length,
        lim = pol.maxJobs > 0 ? pol.maxJobs : Math.max(1, Math.ceil(t.members.length / 3)),
        committed = teamFreeIn(s, t.id).committed,
        nextShare = t.manual && nextJobShare(t) != null ? nextJobShare(t)! : Math.min(1 / (mine + 1), pol.maxShare);
      if (mine >= lim)
        reasons.push(
          tr("{{name}} already has {{v0}} job{{v1}} (limit {{v2}}).", { name: t.name, v0: mine, v1: mine === 1 ? "" : "s", v2: lim }),
        );
      if (pol.maxShare < 0.999 && (committed >= pol.maxShare - 0.01 || committed + nextShare > pol.maxShare + 0.05))
        reasons.push(
          tr("{{name}} is committed {{v0}}% to client work (limit {{v1}}%).", {
            name: t.name,
            v0: Math.round(committed * 100),
            v1: Math.round(pol.maxShare * 100),
          }),
        );
      const slack = pol.risk === "strict" ? 1 : pol.risk === "bold" ? 2 : pol.neg.time !== false ? 1.5 : 1;
      if (offerEta(s, o, t.id, nextShare) > o.dl * slack)
        reasons.push(tr("{{name}} can't finish {{title}} in time at this risk tolerance.", { name: t.name, title: o.title }));
      if (pol.minDays > 0 && margin < 0) reasons.push(tr("Expected margin is below the market day rate."));
    }
  }
  return { ok: !reasons.length, reasons, teamId };
}
/** Keep a workload-split team below the policy's maximum share of client work after auto-taking an offer. */
function enforceMaxShare(s: GameState, teamId: string, maxShare: number) {
  if (maxShare >= 0.999) return;
  const t = s.teams.find((x) => x.id === teamId);
  if (!t) return;
  const jobs = t.alloc.filter((a) => a.target.kind === "contract"),
    other = t.alloc.filter((a) => a.target.kind !== "contract");
  if (!jobs.length) return;
  const jtot = jobs.reduce((a, x) => a + x.share, 0) || 1;
  if (jtot <= maxShare + 0.001) return;
  const scaled = jobs.map((a) => ({ ...a, share: (a.share / jtot) * maxShare }));
  if (other.length) {
    const otot = other.reduce((a, x) => a + x.share, 0);
    if (otot > 0) t.alloc = [...scaled, ...other.map((a) => ({ ...a, share: (a.share / otot) * (1 - maxShare) }))];
    else {
      // [#348] other work exists but all at 0%: give the remainder to a bizdev entry instead of dropping it
      const rest = other.map((a) => ({ ...a, share: 0 })),
        bd = rest.find((a) => a.target.kind === "bizdev");
      if (bd) bd.share = 1 - maxShare;
      t.alloc = bd ? [...scaled, ...rest] : [...scaled, ...rest, { target: { kind: "bizdev" } as TargetRef, share: 1 - maxShare }];
    }
  } else t.alloc = [...scaled, { target: { kind: "bizdev" } as TargetRef, share: 1 - maxShare }];
}

/** [M120] Jobs a client team may run at once: the setting, or with "auto" (0) one per 3 people (at least 1). */
export const jobLimit = (s: GameState, t: { members: string[] }) => {
  const m = s.autoClients?.maxJobs ?? 2;
  return m > 0 ? m : Math.max(1, Math.ceil(t.members.length / 3));
};
const jobsOf = (s: GameState, id: string) => s.contracts.filter((c) => contractShare(s, c)?.team === id).length;
export function autoPick(s: GameState): { o: Offer; why: string; team?: string } | { o: null; why: string; team?: string } {
  const a = s.autoClients,
    sp = salesLead(s),
    pol = clientPolicy(s);
  if (!a?.on) return { o: null, why: "off" };
  if (!sp) return { o: null, why: tr("No salesperson: hire one to run it.") };
  const allTs = clientTeams(s),
    ts = allTs.filter((t) => !pol.teams.length || pol.teams.includes(t.id));
  if (!allTs.length) return { o: null, why: tr("No client team: make a team responsible for client work.") };
  if (!ts.length) return { o: null, why: tr("No client team is allowed by the policy.") };
  // the team with the most room against its limit takes the next job
  const room = ts
    .map((t, i) => ({ t, i, mine: jobsOf(s, t.id), lim: pol.maxJobs > 0 ? pol.maxJobs : Math.max(1, Math.ceil(t.members.length / 3)) }))
    .filter((x) => x.mine < x.lim)
    .sort((x, y) => (pol.spread === "fill" ? x.i - y.i : x.mine / x.lim - y.mine / y.lim));
  if (!room.length)
    return {
      o: null,
      why:
        ts.length === 1
          ? tr("{{name}} has {{v1}} job{{v2}}: the limit.", {
              name: ts[0].name,
              v1: jobsOf(s, ts[0].id),
              v2: jobsOf(s, ts[0].id) === 1 ? "" : "s",
            })
          : tr("All {{length}} client teams are at their limit.", { length: ts.length }),
    };
  const { t, mine } = room[0];
  const share = Math.min(pol.maxShare, t.manual && nextJobShare(t) != null ? nextJobShare(t)! : 1 / (mine + 1));
  const risk = pol.risk === "strict" ? 1 : pol.risk === "bold" ? 2 : 1.5;
  // deadlines up to 50% short are worth a try when negotiating more time is allowed; the pay floor may be met after negotiating
  const fits = (o: Offer, slack: number, pay: number) =>
    teamMeetsBar(s, t.id, o).ok &&
    pay / Math.max(1, o.d) >= pol.minDay &&
    o.d >= pol.minDays &&
    o.d <= pol.maxDays &&
    offerEta(s, o, t.id, share) <= o.dl * slack &&
    slowdown(s, t.id, share).every((x) => x.after == null || x.after <= x.left) &&
    clientPolicyCheck(s, o, t.id).ok;
  const may = { time: pol.neg.time !== false, price: pol.neg.price !== false };
  const ok = s.offers.filter(
    (o) => !o.skip && fits(o, o.neg.t || !may.time ? 1 : risk, gigPayFor(s, o) * (o.neg.p || !may.price ? 1 : 1.25)),
  );
  ok.sort((x, y) => gigPayFor(s, y) / y.d - gigPayFor(s, x) / x.d);
  if (ok[0]) return { o: ok[0], why: "", team: t.id };
  const blocked = s.offers.filter((o) => !o.skip && clientPolicyCheck(s, o, t.id).reasons.length);
  return {
    o: null,
    why: s.offers.length
      ? blocked.length
        ? blocked.length === 1
          ? tr("1 open offer blocked by the intake policy.")
          : tr("{{n}} open offers blocked by the intake policy.", { n: blocked.length })
        : tr("Nothing open fits the rules right now.")
      : tr("No offers open."),
  };
}
export function autoClientsTick(s: GameState) {
  if (!s.autoClients?.on || dow(s) === 0 || dow(s) === 6) return;
  const pick = autoPick(s);
  if (!pick.o) return;
  const o = pick.o,
    sp = salesLead(s)!,
    t = s.teams.find((x) => x.id === pick.team) ?? clientTeam(s)!;
  const pol = clientPolicy(s);
  const notes = salesNegotiate(s, o.id, t.id, pol.neg);
  if (!s.offers.includes(o)) {
    feed(
      s,
      "",
      feedMsg("{{client}} walked away", { client: o.client }),
      feedMsg("{{v0}} pushed the price too far on {{title}}.", { v0: sp.name.split(" ")[0], title: o.title }),
    );
    return;
  }
  // after negotiating: does it still fit the rules?
  const mine = s.contracts.filter((c) => contractShare(s, c)?.team === t.id).length,
    share = Math.min(pol.maxShare, t.manual && nextJobShare(t) != null ? nextJobShare(t)! : 1 / (mine + 1));
  if (!clientPolicyCheck(s, o, t.id).ok || offerEta(s, o, t.id, share) > o.dl) {
    o.skip = true;
    return;
  }
  const pay = gigPayFor(s, o);
  if (takeOffer(s, o.id, t.id, 1)) return;
  enforceMaxShare(s, t.id, pol.maxShare);
  const c = s.contracts[s.contracts.length - 1];
  if (c) c.auto = true;
  feed(
    s,
    "good",
    feedMsg("{{name}} signed {{client}}", { name: sp.name.split(" ")[0], client: o.client }),
    feedMsg(
      "{{title}}: {{v1}} for about {{d}} person-days ({{v3}} a day), due in {{dl}} days. {{name}} is on it.{{v6}}\n\nThe sales autopilot took it: it fits your rules (at least {{v7}} a day, up to {{maxJobs}} jobs at once, on time without delaying other work). Change the rules on Client work.",
      {
        title: o.title,
        v1: fmt$(pay),
        d: o.d,
        v3: fmt$(Math.round(pay / o.d)),
        dl: o.dl,
        name: t.name,
        v6: notes.length ? feedMsg("\n\nNegotiated: {{v0}}.", { v0: notes.join("; ") }) : "",
        v7: fmt$(pol.minDay),
        maxJobs: pol.maxJobs || "auto",
      },
    ),
  );
}
