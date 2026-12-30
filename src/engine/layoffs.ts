// [#355] Staff cuts: a plan with its real price. Who goes, what the law asks for, how much longer the money lasts, and
// what it does to the people who stay. Nobody in the company can do this for you: the CFO proposes, you decide.
import type { GameState, Person } from "./types";
import { dateOf, expireDecisions, feed, fmt$ } from "./core";
import { clamp } from "./models";
import { feedMsg } from "../i18n/messages";
import { tr } from "../i18n/core";
import { employerSS, isContractor, spend, workCountry } from "./ledger";
import { severance } from "./labour";
import { cashPace, EASY_MONTHS, SAFE_MONTHS } from "./runway";
import { ceoOf, costCuts, isCLevel, seatHolder } from "./exec";
import { keepValue } from "./leadership";
import { dropRefs, localMarket, onProbation, quitHazard } from "./people";
import { recordExit } from "./exits";
import { hrRetention } from "./hr";
import { EEA_FROM } from "./data/permits";

/** A round of cuts already made: people let go, out of how many, by country of work. */
export interface LayoffRound {
  d: number;
  n: number;
  of: number;
  care?: boolean;
  by?: Record<string, number>;
}
/** Cuts announced and waiting for the legal consultation to end. */
export interface LayoffNotice {
  ids: string[];
  care?: boolean;
  day: number;
  due: number;
}

// ── what it does to those who stay ──
/** Days the memory of a round lasts: it fades evenly over a year. */
export const MEMORY = 365;
const WAITING = 15;
/** Morale points a round costs everyone who stays: 8, plus 0.9 for each percent of the staff that goes, 35 at most.
 * Handled with care (told in person, a month's extra pay) it hurts a third less. */
export const layoffHit = (share: number, care = false) => Math.min(35, 8 + 90 * share) * (care ? 0.67 : 1);
/** What past and announced cuts take off everyone's morale today. */
export function layoffMorale(s: GameState): number {
  let v = s.layoffNotice ? WAITING : 0;
  for (const r of s.layoffs ?? []) {
    const age = s.day - r.d;
    if (age < MEMORY) v += layoffHit(r.n / Math.max(1, r.of), r.care) * (1 - age / MEMORY);
  }
  return -Math.min(45, v);
}
/** No new posts by your leads while cuts are announced, or within three months of a round. */
export const hiringFreeze = (s: GameState) => !!s.layoffNotice || (s.layoffs ?? []).some((r) => s.day - r.d < 90);

// ── the law ──
export interface LayoffRule {
  cc: string;
  n: number;
  staff: number;
  days: number;
}
/** Cutting this many at once needs a consultation first. EU: Directive 98/59/EC art. 1 and 4 (10 of 21–99 staff, 10% of
 * 100–299, 30 from 300, within 30 days; no exit before 30 days). Spain counts 90 days and starts below 20 staff
 * (Estatuto de los Trabajadores art. 51); the UK counts 20 people in 90 days. US: WARN Act (29 USC 2101), 60 days. */
export function layoffRule(s: GameState, people: Person[]): LayoffRule | null {
  const by = new Map<string, number>();
  for (const p of people) if (!isContractor(s, p)) by.set(workCountry(s, p), (by.get(workCountry(s, p)) ?? 0) + 1);
  const out: LayoffRule[] = [];
  for (const [cc, now] of by) {
    const past = (days: number) => (s.layoffs ?? []).filter((r) => s.day - r.d < days).reduce((a, r) => a + (r.by?.[cc] ?? 0), 0),
      here = s.people.filter((p) => !p.founder && !isContractor(s, p) && workCountry(s, p) === cc).length;
    if (cc === "US") {
      const n = now + past(30),
        staff = here + past(30);
      if (staff >= 100 && n >= 50 && (n >= staff / 3 || n >= 500)) out.push({ cc, n, staff, days: 60 });
      continue;
    }
    const d = dateOf(s),
      since = EEA_FROM[cc],
      eu = cc === "GB" || (since != null && d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() >= since);
    if (!eu) continue;
    const win = cc === "ES" || cc === "GB" ? 90 : 30,
      n = now + past(win),
      staff = here + past(win),
      min = cc === "GB" ? 20 : staff >= 300 ? 30 : staff >= 100 ? Math.ceil(staff / 10) : cc === "ES" || staff > 20 ? 10 : Infinity;
    if (n >= min) out.push({ cc, n, staff, days: 30 });
  }
  return out.sort((a, b) => b.days - a.days)[0] ?? null;
}

// ── the plan ──
/** Who a cut can reach: not you, not C-levels, not anyone already leaving or serving in the armed forces. */
export const layoffPool = (s: GameState) =>
  s.people.filter((p) => !p.founder && !isCLevel(p) && !p.notice && p.service == null && p.internUntil == null);
const saves = (s: GameState, p: Person) => p.salary * (1 + employerSS(s, p));
const leaveCost = (s: GameState, p: Person, care: boolean) =>
  severance(s, p, onProbation(s, p), cashPace(s).net < 0).amt + (care ? p.salary : 0);

/** One person's line in the plan. */
export const personCut = (s: GameState, p: Person, care = false) => ({
  saves: Math.round(saves(s, p)),
  cost: Math.round(leaveCost(s, p, care)),
  only: s.people.filter((x) => !x.founder && x.role === p.role).length === 1,
});
/** [#361] Extra annual voluntary turnover among survivors, from Trevor & Nyberg (2008), AMJ 51(2): 13.0% after
 * downsizing 0.5% of staff, 14.1% at 2%, 14.9% at 5% and 15.5% at 10%, against 10.4% for non-downsizers. Their
 * log-log elasticity is 0.058; the care multiplier is a game setting (fair handling buffers turnover). */
export const layoffQuitRate = (share: number, care = false) => {
  if (share <= 0) return 0;
  const rate = 0.13 * Math.pow(share / 0.005, 0.058) - 0.104;
  return Math.max(0, rate) * (care ? 0.67 : 1);
};
/** Annual extra quit risk from rounds still in their 12-month memory, plus an optional proposed round. Rounds combine independently. */
export function layoffQuitAnnual(s: GameState, extra?: { share: number; care?: boolean }): number {
  let survive = 1;
  for (const r of s.layoffs ?? []) {
    if (s.day - r.d >= MEMORY) continue;
    survive *= 1 - layoffQuitRate(r.n / Math.max(1, r.of), !!r.care);
  }
  if (extra) survive *= 1 - layoffQuitRate(extra.share, !!extra.care);
  return 1 - survive;
}
/** Raise a monthly hazard so its 12-month probability rises by `extra` over the base. */
export function layoffQuitRisk(base: number, extra: number): number {
  if (extra <= 0) return base;
  return Math.min(0.99, 1 - Math.pow(Math.max(0, Math.pow(1 - base, 12) - extra), 1 / 12));
}
/** Morale points everyone gets back when announced cuts are called off. */
export const cancelMorale = (s: GameState) => (s.layoffNotice ? WAITING : 0);
/** The order a CFO would go in: whoever costs the company least to lose for each euro a month saved (Dantzig 1957: the
 * greedy rule for the knapsack problem). What you lose = replacing them, three times that for the only one in a role,
 * plus their severance. */
export function layoffOrder(s: GameState, care = false): Person[] {
  const left = new Map<string, number>();
  for (const p of s.people) if (!p.founder) left.set(p.role, (left.get(p.role) ?? 0) + 1);
  const pool = layoffPool(s).map((p) => ({ p, keep: keepValue(s, p), sev: leaveCost(s, p, care), m: Math.max(1, saves(s, p)) })),
    out: Person[] = [];
  while (pool.length) {
    const cost = (x: (typeof pool)[number]) => (x.keep * ((left.get(x.p.role) ?? 1) <= 1 ? 3 : 1) + x.sev) / x.m,
      best = pool.reduce((a, x) => (cost(x) < cost(a) ? x : a));
    out.push(best.p);
    left.set(best.p.role, (left.get(best.p.role) ?? 1) - 1);
    pool.splice(pool.indexOf(best), 1);
  }
  return out;
}

export interface LayoffPlan {
  people: Person[];
  /** saved a month by the people, and by the plan's other cuts */
  saves: number;
  other: number;
  /** paid once */
  cost: number;
  now: number;
  after: number;
  /** morale points everyone who stays loses */
  hit: number;
  /** more people expected to quit in the next six months */
  quits: number;
  /** what those who stay get done, against today (1 = the same) */
  output: number;
  rule: LayoffRule | null;
}
/** What a cut would do. Runway counts the severance and the other cuts already on the table. */
export function layoffPlan(s: GameState, ids: string[], care = false): LayoffPlan {
  const pick = new Set(ids),
    people = layoffPool(s).filter((p) => pick.has(p.id)),
    pace = cashPace(s),
    other = otherCuts(s),
    save = people.reduce((a, p) => a + saves(s, p), 0),
    cost = Math.round(people.reduce((a, p) => a + leaveCost(s, p, care), 0)),
    net = pace.net + save + other,
    staff = s.people.filter((p) => !p.founder),
    stay = staff.filter((p) => !pick.has(p.id)),
    hit = people.length ? layoffHit(people.length / Math.max(1, staff.length), care) : 0,
    ret = hrRetention(s);
  let quits = 0,
    was = 0,
    is = 0;
  const extra = { share: people.length / Math.max(1, staff.length), care };
  for (const p of stay) {
    const m = clamp(p.morale - hit, 1, 100),
      six = (h: number) => 1 - Math.pow(1 - Math.min(0.99, h), 6);
    quits += six(quitHazard(s, p, ret, extra)) - six(quitHazard(s, p, ret));
    was += Math.min(1.15, p.morale / 75);
    is += Math.min(1.15, m / 75);
  }
  return {
    people,
    saves: Math.round(save),
    other,
    cost,
    now: pace.months,
    after: net >= 0 ? (pace.cash > cost ? Infinity : 0) : Math.max(0, pace.cash - cost) / -net,
    hit: Math.round(hit),
    quits,
    output: was > 0 ? is / was : 1,
    rule: layoffRule(s, people),
  };
}
/** Cuts that cost nobody their job, counted before anyone is let go. */
export const otherCuts = (s: GameState) =>
  costCuts(s)
    .slice(0, 4)
    .reduce((a, c) => a + (c.save ?? 0), 0);
/** The smallest cut that gives a year of money after the other cuts, at most half the staff; if none does, the one that
 * makes the money last longest. None when no cut buys at least WORTH months: people aren't
 * let go for a few weeks of money. */
export const WORTH = 3;
export function suggestLayoff(s: GameState, care = false): string[] {
  const order = layoffOrder(s, care),
    max = Math.floor(order.length / 2),
    pace = cashPace(s);
  if (pace.net >= 0) return [];
  let net = pace.net + otherCuts(s),
    cash = pace.cash;
  const start = Math.max(0, cash) / -Math.min(-1e-9, net);
  let best = start,
    k = 0;
  for (let i = 0; i < max && best < EASY_MONTHS && net < 0; i++) {
    net += saves(s, order[i]);
    cash -= leaveCost(s, order[i], care);
    if (cash < 0) break;
    const m = net >= 0 ? Infinity : cash / -net;
    if (m > best) {
      best = m;
      k = i + 1;
    }
  }
  if (best < Math.min(EASY_MONTHS, start + WORTH)) return [];
  return order.slice(0, k).map((p) => p.id);
}
/** Who brings the plan: the CFO, else a hired CEO, else nobody (you look at it yourself). */
export function cutsBy(s: GameState): Person | null {
  const cfo = seatHolder(s, "finance");
  return (!cfo.you && cfo.who) || ceoOf(s) || null;
}
/** Is it time to talk about it? Under a year of money and shrinking, with staff to consider. */
export const cutsOnTable = (s: GameState) => {
  const pace = cashPace(s);
  return !!s.company && pace.net < 0 && pace.months < EASY_MONTHS && layoffPool(s).length > 1;
};

// ── doing it ──
export function announceLayoff(s: GameState, ids: string[], care = false): string {
  if (s.layoffNotice) return tr("Job cuts are already announced.");
  const plan = layoffPlan(s, ids, care);
  if (!plan.people.length) return tr("Choose who goes first.");
  if (s.cash < plan.cost) return tr("Severance would cost {{v0}}. Your business has {{v1}}.", { v0: fmt$(plan.cost), v1: fmt$(s.cash) });
  s.jobs = []; // nobody hires and lets go at the same time
  const list = plan.people.map((p) => p.id);
  if (!plan.rule) return carryOut(s, list, care);
  s.layoffNotice = { ids: list, care: care || undefined, day: s.day, due: s.day + plan.rule.days };
  feed(
    s,
    "bad",
    feedMsg("Job cuts announced: {{n}} people", { n: list.length }),
    feedMsg("The law asks for {{days}} days of consultation first. Everyone is waiting to hear who goes, and morale falls meanwhile.", {
      days: plan.rule.days,
    }),
  );
  return tr("Announced. They leave in {{days}} days, unless you call it off.", { days: plan.rule.days });
}
export function cancelLayoff(s: GameState): string {
  if (!s.layoffNotice) return "";
  s.layoffNotice = undefined;
  feed(s, "good", feedMsg("Job cuts called off"), feedMsg("Everyone keeps their job. It will take a while before they stop worrying."));
  return tr("Called off.");
}
function carryOut(s: GameState, ids: string[], care: boolean): string {
  const people = layoffPool(s).filter((p) => ids.includes(p.id)),
    of = s.people.filter((p) => !p.founder).length;
  s.layoffNotice = undefined;
  if (!people.length) return "";
  const prevCuts = layoffMorale(s);
  const by: Record<string, number> = {},
    mates = new Set<string>(),
    cost = people.map((p) => leaveCost(s, p, care)), // before anyone leaves: the law looks at today's company
    total = cost.reduce((a, x) => a + x, 0);
  people.forEach((p, i) => {
    for (const t of s.teams) if (t.members.includes(p.id)) for (const id of t.members) mates.add(id);
    if (!isContractor(s, p)) by[workCountry(s, p)] = (by[workCountry(s, p)] ?? 0) + 1;
    if (cost[i]) spend(s, "Salaries|Severance", cost[i], `Severance for ${p.name}`);
    recordExit(s, p, "let go", { pay: p.salary / Math.max(1, localMarket(s, p)) });
    s.exits!.at(-1)!.replaced = true; // the job is gone: nothing to replace
  });
  const gone = new Set(people);
  s.people = s.people.filter((p) => !gone.has(p));
  for (const p of people) dropRefs(s, p);
  expireDecisions(s);
  const hit = layoffHit(people.length / Math.max(1, of), care);
  for (const p of s.people)
    if (!p.founder) {
      const mate = mates.has(p.id) ? 5 : 0;
      p.morale = clamp(p.morale - hit * 0.6 - mate, 1, 100);
      p.cut = (p.cut ?? prevCuts) - hit * 0.6 - mate;
    }
  (s.layoffs ??= []).push({ d: s.day, n: people.length, of, care: care || undefined, by });
  if (s.layoffs.length > 12) s.layoffs.shift();
  feed(
    s,
    "bad",
    feedMsg("{{n}} people let go", { n: people.length }),
    feedMsg("{{names}}. Severance: {{v0}}. The people who stay are shaken: expect slower work and some to leave for good.", {
      names: people.map((p) => p.name).join(", "),
      v0: fmt$(total),
    }),
  );
  return tr("{{n}} people have left.", { n: people.length });
}

/** Daily: announced cuts take effect when the consultation ends; every quarter in trouble, the CFO brings the plan. */
export function layoffTick(s: GameState) {
  if (s.layoffNotice && s.day >= s.layoffNotice.due) carryOut(s, s.layoffNotice.ids, !!s.layoffNotice.care);
  if (s.day % 30 !== 20 || s.layoffNotice || s.day - (s.layoffAsk ?? -999) < 90 || hiringFreeze(s)) return;
  const by = cutsBy(s);
  if (!by || !cutsOnTable(s) || cashPace(s).months >= SAFE_MONTHS) return;
  const ids = suggestLayoff(s);
  if (!ids.length) return;
  s.layoffAsk = s.day;
  const plan = layoffPlan(s, ids);
  feed(
    s,
    "decision",
    feedMsg("{{v0}}: we need to talk about staff cuts", { v0: by.name.split(" ")[0] }),
    feedMsg(
      "The money lasts {{now}} months. Letting {{n}} people go saves {{save}} a month and costs {{cost}} once. It would hit morale hard: about {{hit}} points for everyone who stays. More income or a funding round would avoid it. Nothing happens unless you decide it (Company → Leadership).",
      { now: plan.now.toFixed(1), n: plan.people.length, save: fmt$(plan.saves), cost: fmt$(plan.cost), hit: plan.hit },
    ),
    [
      ...(s.jobs.length
        ? [{ label: feedMsg("Close the open posts first"), action: { t: "closeJobs", ids: s.jobs.map((j) => j.id) } as never }]
        : []),
      { label: feedMsg("Not now"), action: { t: "noop" } as never },
    ],
  );
}
