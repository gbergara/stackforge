import { vacAllow } from "./vacation";
import { sv } from "./data/skills";
import { tr } from "../i18n/core";
import { priceLevel } from "./data/offices";
// Client work. Offers arrive on a market (gigs for anyone, bigger projects for companies with a
// team). Any team can take a contract and split its time with products. Finished work becomes an
// invoice; satisfied clients come back, and very rarely one offers you a full-time job.
import { placedMap } from "./placements";
import type { Contract, GameState, Offer, Person, TaskKind } from "./types";
import { BIG_TYPES, dayRate } from "./data/gigs";
import { fmt$, year } from "./core";
import { adbudg, clamp } from "./models";
import { fnv } from "./rng";
import { demand } from "./macro";
import { TOP_MGR, roleOf } from "./data/people";
import { SCHED_DAYS } from "./people";
import { TECH_K, techLevel } from "./work";
import { taskFit, canDo, paceOn, rate, switchKeep, projectsOf, nextJobShare } from "./work";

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
const RELIAB = { clockwork: 0.98, normal: 0.85, slow: 0.6 };
export const knowsClient = (s: GameState, n: string) => !!s.clients[n];
export const reliability = (s: GameState, n: string) =>
  clamp(RELIAB[profile(s, n).pay] + ((fnv(n + "r" + s.seed) % 100) / 100 - 0.5) * 0.06, 0.5, 0.99);

/** Offer arrival rates per weekday. Gigs: reputation and prospecting. Projects: a company with a team, driven by sales effort. */
export const gigLambda = (s: GameState) =>
  s.employment
    ? 0
    : demand(s) * Math.min(0.9, 0.3 + s.rep / 100) * (s.prospectUntil > s.day ? 3 : 1) * (1 + adbudg(s.today.bizdev, 0, 1.5, 1.2, 0.6));
export const projectLambda = (s: GameState) =>
  !s.company || s.people.length < 3 || s.employment ? 0 : demand(s) * (0.015 + adbudg(s.today.bizdev, 0, 0.25, 1.3, 1) + s.rep / 4000);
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
