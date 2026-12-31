import { vacAllow } from "./vacation";
import { sv } from "./data/skills";
import { tr } from "../i18n/core";
import { hqCountry } from "./ledger";
import { priceLevel } from "./data/offices";
// Client work. Offers arrive on a market (gigs for anyone, bigger projects for companies with a
// team). Any team can take a contract and split its time with products. Finished work becomes an
// invoice; satisfied clients come back, and very rarely one offers you a full-time job.
import { placedMap } from "./placements";
import type { Client, Contract, GameState, Offer, Person, TaskKind } from "./types";
import { BIG_CLIENTS, BIG_TYPES, CLIENTS, GIG_KINDS, NC_FIRST, NC_PLACE, NC_SUR, PROJECT_KINDS, dayRate, type GigKind } from "./data/gigs";
import { STACKS, TECH } from "./data/tech";
import { fmt$, founder, isSolo, rng, uid, year } from "./core";
import { adbudg, clamp, logistic } from "./models";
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
import { TOP_MGR, roleOf } from "./data/people";
import { core, SCHED_DAYS } from "./people";
import { TECH_K, techLevel } from "./work";
import { taskFit, canDo, paceOn, rate, switchKeep, projectsOf, nextJobShare } from "./work";
import { remindInvoice } from "./collections";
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
export const contractPct = (c: Contract) =>
  (100 * c.tasks.reduce((a, t) => a + t.done, 0)) /
  Math.max(
    0.01,
    c.tasks.reduce((a, t) => a + t.total, 0),
  );
export const owedTotal = (s: GameState) => s.receivables.reduce((a, i) => a + i.amt, 0);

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
