import { CATS } from "./data/categories";
import { activity, type ProductWork, type TaskContext } from "./activity";
import { DUTY_SK, TASK_SK, skillMix, sv } from "./data/skills";
import { tr, kept } from "../i18n/core";
import { feedMsg, type FeedMessage } from "../i18n/messages";

import { legalActivity } from "./employment";
import { orgOf, applyOrg, focusOf } from "./orgs";
import { COLORS } from "./products";
import { feed, uid } from "./core";
import { employerHours, setHasCeo, setFounderSeat } from "./people";
import { mgmtBoost, deptBoost, outputBoost, isCLevel, clevelsOutOfTeams, founderTitle } from "./exec";
import { researchDay, techOf, rdNext, innovTime, rdSpeed } from "./research";
// Daily work allocation.
// 1. Each person's time is split across their team's allocations (products, contracts, new business).
// 2. Within a product, delivery time is split by the product's priorities into buckets
//    (features, bugs, tech debt, operations, support) the person's role can do.
// 3. Feature and contract tasks are matched to people with the Hungarian algorithm [M13].
// 4. Sales, marketing and support never write code: their time becomes go-to-market effort.
import { migrationTick } from "./migration";
import { stackOpt, ticketRate, FROZEN_KEEP } from "./products";
import { placedMap } from "./placements";
import type { Duty, Activity, Allocation, Contract, GameState, Person, Product, Sk, Task, Team, TaskKind, TargetRef } from "./types";
import { peopleById, person, rng, teamOf, year } from "./core";
import { channels, hungarian, hungarianSlots } from "./models";
import { roleOf, SIDE } from "./data/people";
import { TECH } from "./data/tech";
import { labor, leadShare, stressMult } from "./people";
import { JOB_W, jobTech } from "./data/people";
import { gearOutput } from "./gear";

export const DEBT_L = 0.008;

/** [M57] Effective proficiency: what they know of this tech, or of its base language (transfer), or nothing. */
export function techLevel(p: Person, tech: string): number {
  const own = p.tp?.[tech] ?? (p.techs.includes(tech) ? 60 : 0);
  const lang = TECH[tech]?.lang,
    base = lang ? (p.tp?.[lang] ?? (p.techs.includes(lang) ? 60 : 0)) : 0;
  return Math.max(own, base * 0.5);
}
/** Output multiplier: 0.45 knowing nothing, ≈0.95 at 60, 1.1 for a true expert (concave, power law of practice). */
export function techMult(p: Person, tech: string | null): number {
  if (!tech) return 1;
  return 0.45 + 0.65 * Math.sqrt(techLevel(p, tech) / 100);
}
/** Practice makes perfect: proficiency approaches 100 exponentially with time spent using it (Newell & Rosenbloom 1981). */
export const TECH_K = 0.0115;
/** fit(person, task) = Σ wₖ·skillₖ × tech familiarity; a founder counts as ≥ 75% of their main skill. */
export function taskFit(p: Person, kind: TaskKind, tech: string | null): number {
  // [#183] the task's named skills (TASK_SK)
  let base = skillMix(p, TASK_SK[kind]);
  if (p.founder) base = Math.max(base, 0.75 * Math.max(...p.sk));
  // founders muddle through anything, slowly: never below 5, even with no skill and an unknown tool
  return p.founder ? Math.max(5, base * techMult(p, tech)) : base * techMult(p, tech);
}
export const canDo = (p: Person, kind: TaskKind) => roleOf(p.role).tasks.includes(kind);
/** [M120] Pace on a kind of task: 1 for their own work, a side-skill share for nearby work (SIDE), else 0. */
export const paceOn = (p: Person, kind: TaskKind) => (p.founder || canDo(p, kind) ? 1 : (SIDE[p.role]?.[kind] ?? 0));

/** [M10]+[M26] Brooks/Ringelmann overhead for a team of n: max(0.45, 1 − κ·C(n)/n). */
export function teamOverhead(s: GameState, pid: string): number {
  const t = teamOf(s, pid);
  if (!t) return 1;
  // [M119] Brooks's channels among the people you actually share projects with; the rest of the team still meets
  // now and then (standups, reviews), counted at a quarter
  const mine = t.assign?.map[pid],
    N = t.members.length;
  const near = mine ? t.members.filter((id) => id === pid || (t.assign!.map[id] ?? []).some((k) => mine.includes(k))).length : N;
  const n = near + 0.25 * (N - near);
  let lead = 0;
  {
    const byId = peopleById(s);
    for (const id of t.members) {
      const p = byId.get(id);
      if (p && p.lead > lead && leadShare(p) > 0) lead = p.lead;
    }
  }
  // [M120] an organization's director coordinates too (at 70% of a team lead's effect: one step removed)
  const og = orgOf(s, t),
    dir = og?.director ? person(s, og.director) : undefined,
    lead2 = Math.max(lead, dir ? dir.lead * 0.7 : 0);
  const kappa = 0.1 - 0.06 * (lead2 / 100); // a good lead absorbs coordination
  return Math.max(0.45, 1 - (kappa * channels(n)) / Math.max(1, n));
}
const onboarding = (s: GameState, p: Person) => (p.founder ? 1 : Math.min(1, 0.5 + (s.day - p.hired) / 40));

/** Person-days of output today for one share of time on a task kind (before task specifics). */
export function rate(s: GameState, p: Person, fit: number): number {
  return (
    mgmtBoost(s) *
    deptBoost(s, p) *
    (0.3 + fit / 100) *
    Math.min(1.15, p.morale / 75) *
    labor(p) *
    teamOverhead(s, p.id) *
    onboarding(s, p) *
    gearOutput(s, p) *
    stressMult(s, p)
  );
}

export const targetKey = (t: TargetRef) => (t.kind === "product" || t.kind === "contract" ? `${t.kind}:${t.id}` : t.kind);
export function targetValid(s: GameState, t: TargetRef): boolean {
  if (t.kind === "product") return s.products.some((p) => p.id === t.id);
  if (t.kind === "contract") return s.contracts.some((c) => c.id === t.id);
  if (t.kind === "employer") return !!s.employment;
  return true;
}

const STAFF_TASK: Partial<Record<Person["role"], TaskKind>> = {
  backend: "Backend",
  frontend: "Frontend",
  fullstack: "Backend",
  mobile: "Mobile",
  designer: "Design",
  qa: "QA",
  ops: "Ops",
};
/** [M69] Weinberg (1992), Quality Software Management: time left for real work when juggling n projects
 * (1: 100%, 2: 80%, 3: 60%, 4: 40%, 5+: 25%). Go-to-market roles pool their queues and lose half as much; ops run one
 * platform (shared tooling, monitoring and one on-call rota) and lose a quarter. */
export const WEINBERG = [1, 1, 0.8, 0.6, 0.4, 0.25];
/** [M119] Each person looks after at most 2 of their team's products or client jobs (Weinberg: 2 projects keep 80%);
 * so a team can take 2 per member. */
export const PER_PERSON = 2;
/** teams that follow every product (support, marketing…) aren't capped: they take whatever you launch */
export const maxProducts = (t: Team) => (allProducts(t) ? Infinity : Math.max(PER_PERSON, PER_PERSON * t.members.length));
/** @deprecated kept for old callers: the smallest team's cap */
export const MAX_PRODUCTS_PER_TEAM = PER_PERSON * 2;
export const projectsOf = (shares: { target: TargetRef; share: number }[]) =>
  shares.filter((x) => (x.target.kind === "product" || x.target.kind === "contract") && x.share > 0.02).length;
export function switchKeep(n: number, d: string) {
  const w = WEINBERG[Math.min(5, n)];
  return d === "ops" ? 1 - (1 - w) / 4 : ["support", "sales", "marketing"].includes(d) ? 1 - (1 - w) / 2 : w;
}
const isFrozen = (s: GameState, t: TargetRef) => t.kind === "product" && s.products.find((x) => x.id === t.id)?.frozen != null;
// #238. Desktop, game and phone clients historically share the Mobile task kind.
// A rewrite uses the destination platform, even before the cutover.
const phoneClient = (client?: string | null) => !!client && CATS.mobile.need!.any.includes(client);
const unfinishedMobile = (task: Task) => task.kind === "Mobile" && task.done < task.total;
export function mobileWork(pr: Product) {
  const feature = phoneClient(pr.stack.client) && pr.ebHalt == null && !!pr.tasks?.some(unfinishedMobile);
  const migration = pr.mig?.g === "client" && phoneClient(pr.mig.to) && pr.mig.tasks.some(unfinishedMobile);
  return { feature, migration };
}
function mobileTarget(s: GameState, t: TargetRef) {
  if (t.kind === "contract") return s.contracts.find((c) => c.id === t.id)?.tasks.some(unfinishedMobile);
  if (t.kind !== "product") return false;
  const pr = s.products.find((p) => p.id === t.id);
  if (!pr || pr.frozen != null) return false;
  const { feature, migration } = mobileWork(pr);
  return feature || migration;
}
export function sharesOf(s: GameState, p: Person): { target: TargetRef; share: number }[] {
  const t = teamOf(s, p.id);
  // a frozen product gets no development: builders spend that time on the team's other work
  const builder = p.founder || !FROZEN_KEEP.includes(roleOf(p.role).d);
  let alloc = (t?.alloc || []).filter((a) => a.share > 0 && targetValid(s, a.target) && !(builder && isFrozen(s, a.target)));
  const mobile = p.role === "mobile" || t?.mobileOnly;
  if (mobile) alloc = alloc.filter((a) => mobileTarget(s, a.target));
  // [M119] with more than 2 projects, each person takes only the 1–2 the team assigned them
  if (t) {
    const mine = assignmentOf(s, mobile ? { ...t, alloc } : t)[p.id];
    if (mine) {
      const proj = alloc.filter((a) => isProj(a.target)),
        projTot = proj.reduce((q, a) => q + a.share, 0);
      const slots = new Map<string, number>();
      for (const k of mine) slots.set(k, (slots.get(k) ?? 0) + 1);
      const kept = proj.filter((a) => slots.has(targetKey(a.target))),
        n = mine.filter((k) => kept.some((a) => targetKey(a.target) === k)).length;
      if (kept.length && n)
        alloc = [
          ...alloc.filter((a) => !isProj(a.target)),
          ...kept.map((a) => ({ ...a, share: (projTot * slots.get(targetKey(a.target))!) / n })),
        ];
    }
  }
  const tot = alloc.reduce((a, x) => a + x.share, 0);
  let out = tot > 0 ? alloc.map((a) => ({ target: a.target, share: a.share / tot })) : [];
  if (p.founder && s.employment) {
    const job = p.hours > 0 ? Math.min(employerHours(s), p.hours) / p.hours : 0;
    s.today.jobShare = job;
    if (!job) return p.hours > 0 ? out : [];
    out = [{ target: { kind: "employer" } as TargetRef, share: job }, ...out.map((o) => ({ ...o, share: o.share * (1 - job) }))];
  }
  return out;
}

interface Pool {
  p: Person;
  share: number;
  duties?: Duty[];
}

/** Split a person's product time into buckets according to priorities and what their role can do. */
export function productBuckets(pr: Product, x: Person, mobileOnly = false): [string, number][] {
  if (x.role === "mobile" || mobileOnly) {
    if (!paceOn(x, "Mobile") || pr.frozen != null) return [];
    const { feature, migration } = mobileWork(pr);
    const buckets: [string, number][] = [];
    if (feature && pr.priorities.features > 0) buckets.push(["F", pr.priorities.features]);
    if (migration && (pr.priorities.mig ?? 0.5) > 0) buckets.push(["M", pr.priorities.mig ?? 0.5]);
    const total = buckets.reduce((n, [, w]) => n + w, 0);
    return buckets.map(([k, w]) => [k, w / total]);
  }
  const role = roleOf(x.role),
    live = pr.stage !== "dev";
  // [#132] security engineers and SREs do their own work most of the time, and side tasks in the rest (a small
  // company's specialist helps out); support staff help test
  const mix = (a: [string, number][], b: [string, number][], w: number): [string, number][] =>
    b.length ? [...a.map(([k, v]) => [k, v * w] as [string, number]), ...b.map(([k, v]) => [k, v * (1 - w)] as [string, number])] : a;
  if (role.d === "security") return mix([["Sec", 1]], baseBuckets(pr, x), 0.6);
  if (role.id === "sre" && live) return mix([["SRE", 1]], baseBuckets(pr, x), 0.5);
  if (role.d === "support" && live && (pr.tasks ?? []).some((t) => t.done < t.total && t.kind === "QA"))
    return [
      ["Support", 0.85],
      ["F", 0.15],
    ];
  return baseBuckets(pr, x);
}
function baseBuckets(pr: Product, x: Person): [string, number][] {
  const role = roleOf(x.role);
  if (role.d === "sales") return [["Sales", 1]];
  if (role.d === "marketing") return [["Marketing", 1]];
  if (role.d === "support") return pr.stage === "dev" ? [["Marketing", 1]] : [["Support", 1]];
  const open = (pr.tasks || []).filter((t) => t.done < t.total && paceOn(x, t.kind) > 0);
  const live = pr.stage !== "dev";
  const b: [string, number][] = [];
  // [#36] error budget spent: no feature work, reliability first (bugs, debt, keeping it running)
  const halt = pr.ebHalt != null;
  if (role.d === "ops") {
    if (open.length && pr.frozen == null && !halt) b.push(["F", 0.6]);
    // [#131] a DBA's first job is the database: a database move comes before keeping things running
    if (x.role === "dba" && pr.mig?.tasks.some((t) => t.db && t.done < t.total)) b.push(["M", 2]);
    if (live) b.push(["Run", 1]);
    if (halt && live) b.push(["SRE", 0.5]);
    if (pr.debt > 0.5 && pr.frozen == null && paceOn(x, "Refactor") > 0) b.push(["Refactor", pr.priorities.debt * 0.5]);
    if (pr.bugs >= 0.5 && paceOn(x, "Bugfix") > 0) b.push(["Bugfix", pr.priorities.bugs * 0.5]);
  } else {
    if (open.length && !halt) b.push(["F", pr.priorities.features]);
    // [#101] side skills count: a full-stack developer can move the hosting, more slowly than an ops engineer
    if (pr.mig?.tasks.some((t) => t.done < t.total && (paceOn(x, t.kind) > 0 || (t.db && x.role === "dba"))))
      b.push(["M", pr.priorities.mig ?? 0.5]);
    if (pr.bugs >= 0.5 && paceOn(x, "Bugfix") > 0) b.push(["Bugfix", halt ? Math.max(1, pr.priorities.bugs) : pr.priorities.bugs]);
    if (pr.debt > 0.5 && paceOn(x, "Refactor") > 0) b.push(["Refactor", halt ? Math.max(1, pr.priorities.debt) : pr.priorities.debt]);
    if (halt && live) b.push(["SRE", 0.5]);
    // [#101] keeping it running: the share you set, for any engineer who can (founder 8% by default). Without ops
    // skills they're slower at it (taskFit), so coverage stays lower: longer outages, more of them under load
    const opsW = pr.priorities.ops ?? (x.founder ? 0.08 : 0);
    if (live && opsW > 0 && paceOn(x, "Ops") > 0) b.push(["Run", opsW]);
    if (x.founder && live) b.push(["Support", 0.12]);
    // nothing to build that they can do (backlog cleared, or no task for their role): they help keep it running,
    // answering tickets while customers wait and looking after the servers (Kanban: idle hands pull the next work)
    if (
      (!open.length || halt) &&
      live &&
      ["eng", "qa", "design", "founder"].includes(role.d) &&
      !pr.mig?.tasks.some((t) => t.done < t.total && paceOn(x, t.kind) > 0)
    ) {
      if (pr.fx.backlog > 0.5) b.push(["Support", 0.6]);
      b.push(["Run", role.d === "design" ? 0.1 : 0.4]);
      if (role.d === "design") b.push(["Marketing", 0.5]);
    }
  }
  const tot = b.reduce((a, v) => a + v[1], 0);
  return tot > 0 ? b.map(([k, v]) => [k, v / tot]) : [];
}

/** Assign people to the open tasks of one job and advance them. Returns points done. */
function runTasks(
  s: GameState,
  tasks: Task[],
  pool: Pool[],
  target: TargetRef,
  context: TaskContext,
  debtF: number,
  onPoints?: (t: Task, w: number) => void,
): number {
  const r = rng(s);
  for (const t of tasks) t.who = [];
  const open = tasks.filter((t) => t.done < t.total);
  const ppl = pool.filter((x) => x.share > 0.001 && x.p.hours > 0);
  if (!open.length || !ppl.length) return 0;
  const slots: [Task, number][] = [];
  for (const t of open) {
    const k = Math.min(3, Math.ceil((t.total - t.done) / 3));
    for (let i = 0; i < k; i++) slots.push([t, [1, 0.8, 0.6][i]]);
  }
  // a task nobody here is hired for (design on a team of developers, QA with no tester) would block the job forever:
  // the engineers do it themselves, at half the pace (generalists in small teams; Brooks: specialists are faster, not required)
  const restricted = new Set(ppl.filter((x) => x.p.role === "mobile" || teamOf(s, x.p.id)?.mobileOnly).map((x) => x.p));
  const eligible = (p: Person, k: TaskKind) => !restricted.has(p) || k === "Mobile";
  const orphan = new Set(open.filter((t) => !ppl.some((x) => eligible(x.p, t.kind) && canDo(x.p, t.kind))).map((t) => t.kind));
  const may0 = (p: Person, k: TaskKind) =>
    eligible(p, k) && (paceOn(p, k) > 0 || (orphan.has(k) && (p.founder || roleOf(p.role).d === "eng")));
  const pace = (p: Person, k: TaskKind) => paceOn(p, k) || 0.5;
  // [#131] database work runs at the database skill: a DBA at full pace, anyone else at a side-skill half pace [M120]
  const fitOf = (p: Person, t: Task) =>
    t.db ? (p.db ?? 0) * techMult(p, t.tech) * (p.role === "dba" ? 1 : 0.5) : taskFit(p, t.kind, t.tech) * pace(p, t.kind);
  const mayT = (p: Person, t: Task) => may0(p, t.kind) || (!restricted.has(p) && !!t.db && p.role === "dba");
  const may = may0;
  const fast = ppl.length > 32,
    pick = fast
      ? hungarianSlots(ppl.map((x) => slots.map(([t, f]) => (mayT(x.p, t) ? fitOf(x.p, t) * f : 0))))
      : hungarian(ppl.map((x) => slots.map(([t, f]) => (mayT(x.p, t) ? -fitOf(x.p, t) * f : 0)).concat(ppl.map(() => 0))));
  let total = 0;
  const assigned = new Set<Person>();
  pick.forEach((j, i) => {
    if (j < 0 || j >= slots.length) return;
    const [t, f] = slots[j];
    const x = ppl[i];
    const fit = fitOf(x.p, t);
    if (!mayT(x.p, t) || fit < (canDo(x.p, t.kind) && !t.db ? 4 : 1)) return;
    const w = rate(s, x.p, fit) * x.share * f * debtF * Math.max(0, r.gauss(1, 0.2));
    t.who.push(x.p.id);
    assigned.add(x.p);
    t.done = Math.min(t.total, t.done + w);
    total += w;
    onPoints?.(t, w);
    x.p.activities.push({
      target,
      ...activity({
        kind: "task",
        context,
        task: t.kind,
        tech: t.tech,
        pace: canDo(x.p, t.kind) || x.p.founder ? undefined : Math.round(pace(x.p, t.kind) * 100),
      }),
      task: t.kind,
      tech: t.tech,
      share: x.share,
      output: w,
    });
  });
  // people who got no task still spent the time: record it so it shows as waiting
  for (const x of ppl)
    if (!assigned.has(x.p)) {
      const left = [...new Set(open.map((t) => t.kind))],
        theirs = left.filter((k) => may(x.p, k));
      x.p.activities.push({
        target: null,
        ...activity({ kind: "waiting", context, busy: !!theirs.length, tasks: theirs.length ? theirs : left }),
        share: x.share,
      });
    }
  return total;
}

/** Daily output for one product: features, bugs, debt, ops, and go-to-market effort. */
function workProduct(s: GameState, pr: Product, pool: Pool[]): number {
  const target: TargetRef = { kind: "product", id: pr.id };
  pr.gtm = { marketing: 0, sales: 0, support: 0, ops: 0, sre: 0, sec: 0 };
  const debtF = Math.exp(-DEBT_L * pr.debt) * rdSpeed(s, pr); // [M121] researched stack: faster
  const F: Pool[] = [],
    M: Pool[] = [];
  let pts = 0;
  for (const x of pool) {
    const mobile = x.p.role === "mobile" || teamOf(s, x.p.id)?.mobileOnly;
    const buckets = productBuckets(pr, x.p, mobile);
    for (const [b, w] of mobile ? buckets : dutyBuckets(buckets, x.duties)) {
      const share = x.share * w;
      if (b === "F") {
        F.push({ p: x.p, share });
        continue;
      }
      if (b === "M") {
        M.push({ p: x.p, share });
        continue;
      }
      const sk = x.p.sk;
      const eff = labor(x.p) * share * Math.min(1.15, x.p.morale / 75) * outputBoost(s, x.p);
      const act = (kind: ProductWork, task?: TaskKind, output?: number) =>
        x.p.activities.push({
          target,
          ...activity({ kind, product: pr.name }),
          task,
          tech: task === "Run" ? pr.tech.host : task === "Bugfix" || task === "Refactor" ? pr.tech.backend : null,
          share,
          output,
        });
      if (b === "Sales") {
        const e = eff * (0.3 + sk[3] / 100);
        pr.gtm.sales += e;
        act("sales", undefined, e);
      } else if (b === "Marketing") {
        const e = eff * (0.3 + (0.6 * sk[3] + 0.4 * sk[1]) / 100);
        pr.gtm.marketing += e;
        act("marketing", undefined, e);
      } else if (b === "Support") {
        const e = eff * supportQ(x.p); /* [M67] */
        pr.gtm.support += e;
        act("support", undefined, e);
      } else if (b === "Sec") {
        // [#130] at the pace of their security skill
        const e = rate(s, x.p, x.p.sec ?? 0) * share;
        pr.gtm.sec = (pr.gtm.sec ?? 0) + e;
        act("sec", undefined, e);
      } else if (b === "SRE") {
        // [#129] at the pace of their reliability skill: developers start slow and learn
        const e = rate(s, x.p, x.p.rel ?? 0) * share;
        pr.gtm.sre = (pr.gtm.sre ?? 0) + e;
        act("sre", undefined, e);
      } else if (b === "Run") {
        const e = rate(s, x.p, taskFit(x.p, "Run", pr.tech.host)) * share;
        pr.gtm.ops += e;
        act("ops", "Run", e);
      } else if (b === "Bugfix") {
        const w = rate(s, x.p, taskFit(x.p, "Bugfix", pr.tech.backend) * paceOn(x.p, "Bugfix")) * share * debtF;
        const fixed = Math.min(pr.bugs, w / (0.35 * (1 + pr.debt / 100)));
        pr.bugs -= fixed;
        x.p.rec["Bugs fixed"] = (x.p.rec["Bugs fixed"] || 0) + fixed;
        pr.bugsFixed += fixed;
        pr.debt = Math.min(100, pr.debt + fixed * 0.05); // quick fixes add a little debt
        pts += w;
        act("bugs", "Bugfix", w);
      } else if (b === "Refactor") {
        const w = rate(s, x.p, taskFit(x.p, "Refactor", pr.tech.backend) * paceOn(x.p, "Refactor")) * share;
        pr.debt = Math.max(0, pr.debt - w * 1.2);
        pts += w;
        act("refactor", "Refactor", w);
      }
    }
  }
  if (pr.mig) {
    const o = stackOpt(pr.mig.g, pr.mig.to);
    // [#171] QA tests the moved code: it starts once the rebuild is done
    const built = pr.mig.tasks.every((t) => t.kind === "QA" || t.done >= t.total),
      now = pr.mig.tasks.filter((t) => built || t.kind !== "QA");
    for (const t of pr.mig.tasks) if (!now.includes(t)) t.who = [];
    const w = runTasks(s, now, M, target, { product: pr.name, migration: o?.short ?? "" }, debtF);
    if (w > 0) pr.mig.moved = s.day;
    pts += w;
    migrationTick(s, pr);
  }
  if (pr.tasks) {
    const feature = pr.features.find((f) => f.status === "wip")?.name;
    pts += runTasks(s, pr.tasks, F, target, { product: pr.name, feature }, debtF, (t, w) => {
      if (t.kind === "QA") {
        pr.latent = Math.max(0, pr.latent - w * 0.6);
        pr.bugs = Math.max(0, pr.bugs - w * 0.3);
      }
    });
  }
  return pts;
}

function workContract(s: GameState, c: Contract, pool: Pool[]): number {
  const target: TargetRef = { kind: "contract", id: c.id };
  const delivery: Pool[] = [];
  for (const x of pool) {
    if ((x.p.role === "mobile" || teamOf(s, x.p.id)?.mobileOnly) && !paceOn(x.p, "Mobile")) continue;
    if (roleOf(x.p.role).tasks.length) delivery.push(x);
    else {
      // go-to-market people on a client account look after the client: account management
      const e = labor(x.p) * x.share * (0.3 + x.p.sk[3] / 100) * outputBoost(s, x.p);
      s.today.bizdev += e * 0.5;
      x.p.activities.push({ target, ...activity({ kind: "account", client: c.client }), share: x.share, output: e });
    }
  }
  return runTasks(s, c.tasks, delivery, target, { client: c.client }, 1);
}

/** Run the whole day's allocation. Returns points by product id (feature work), for defects. */
/** Bucket for the work record: what kind of contribution an activity was. */
export function recKey(a: Pick<Activity, "target" | "detail" | "task">): string {
  if (!a.target || a.target.kind === "employer") return "";
  const kind = a.detail?.kind;
  if (a.target.kind === "lead") return "Leading the team";
  if (a.target.kind === "contract") return kind === "account" ? "Account management" : "Client delivery";
  if (kind === "finance") return "Finance";
  if (a.target.kind === "bizdev") return kind === "brand" ? "Brand marketing" : "New business";
  switch (kind) {
    case "sales":
      return "Sales";
    case "marketing":
      return "Marketing";
    case "support":
      return "Customer support";
    case "ops":
      return "Running servers";
    case "sre":
      return "Reliability engineering";
    case "sec":
      return "Security";
    case "refactor":
      return "Refactoring";
    case "bugs":
      return "Bug fixing";
  }
  return a.task === "QA" ? "Testing" : a.task === "Design" ? "Design" : "Feature work";
}

/** [M72] Splitting a team's time by workload. Client deadlines come first, as in earliest-deadline-first scheduling
 * (Liu & Layland 1973): each job reserves the share it needs to finish on time, with 20% slack. The rest is shared
 * among products in proportion to priority × work waiting (proportional-share scheduling, Waldspurger & Weihl 1994):
 * the feature in progress and backlog, a move to new tech, open bugs, tech debt, support tickets and servers.
 * Work with nothing to do gets nothing, so the time flows to where it's needed. */
export function workloadShares(s: GameState, t: Team) {
  const ms = t.members.map((id) => s.people.find((p) => p.id === id)).filter((p): p is Person => !!p);
  const pts = Math.max(
    0.3,
    ms.reduce((a, p) => a + rate(s, p, 50), 0),
  ); // team points per working day
  const items = t.alloc.filter((a) => targetValid(s, a.target));
  const out = new Map<Allocation, { need: number; why: string; reserve: boolean }>();
  for (const a of items) {
    const pr = a.prio ?? 1,
      tg = a.target;
    if (t.mobileOnly && !mobileTarget(s, tg)) {
      out.set(a, { need: 0, why: kept("No open mobile tasks"), reserve: false });
      continue;
    }
    if (tg.kind === "contract") {
      const c = s.contracts.find((x) => x.id === tg.id)!,
        left = c.tasks.reduce((x, k) => x + Math.max(0, k.total - k.done), 0);
      // pace at full time from the people actually on it: each open task at its best person's rate, run in parallel up to the
      // number of people, minus the time lost switching between projects (Weinberg). 1.2 = safety margin (Parkinson / student syndrome).
      const open = c.tasks.filter((k) => k.total - k.done > 0.01);
      const serial = open.reduce(
        (x, k) => x + (k.total - k.done) / Math.max(0.05, ...ms.map((p) => rate(s, p, taskFit(p, k.kind, c.tech)))),
        0,
      );
      const pace = serial > 0 ? (left / serial) * Math.min(ms.length || 1, open.length || 1) * switchKeep(projectsOf(t.alloc), "eng") : pts;
      const days = Math.max(1, ((c.dl - (s.day - c.start)) * 5) / 7 - 2),
        need = Math.min(1, (1.25 * left) / days / Math.max(0.05, pace)) * (pr >= 2 ? 1.25 : pr <= 0.5 ? 0.8 : 1);
      out.set(a, {
        need: left > 0 ? Math.max(0.05, need) : 0,
        why: left > 0 ? `${Math.round(Math.min(1, need) * 100)}% keeps the deadline` : kept("done"),
        reserve: true,
      });
    } else if (tg.kind === "product") {
      const p = s.products.find((x) => x.id === tg.id)!;
      const feat =
        (p.tasks ?? []).reduce((x, k) => x + Math.max(0, k.total - k.done), 0) +
        6 * p.features.filter((f) => f.status === "todo").length * (p.autoPick ? 1 : 0);
      const mig = (p.mig?.tasks ?? []).reduce((x, k) => x + Math.max(0, k.total - k.done), 0);
      const live = p.stage !== "dev",
        sup = live ? ticketRate(p) / 22.5 : 0;
      const does = (d: Duty) => covers(t, d);
      const build =
        Math.min(4, feat / 20) + Math.min(2, mig / 20) + Math.min(1, p.bugs / 15) + (p.debt > 0.5 ? Math.min(0.6, p.debt / 40) : 0);
      const ops = live ? Math.min(1.5, 0.1 + p.users / 20000) : 0,
        grow = p.stage === "live" ? 0.5 + Math.min(1, p.users / 10000) : 0;
      // a general team (no duties) keeps the classic weights; a team with duties weighs only what it's responsible for
      // [M120] the product's priority for each kind of work (Products → settings) scales that part
      const fb = focusOf(p, "build"),
        fs = focusOf(p, "support"),
        fg = focusOf(p, "growth");
      const w = !t.duties?.length
        ? build * fb + Math.min(2, sup) * fs + (live ? 0.1 : 0)
        : (does("build") ? build * fb : 0) +
          (does("support") ? Math.min(2, sup) * fs : 0) +
          (does("ops") ? ops : 0) +
          (does("growth") ? grow * fg : 0) +
          (live ? 0.05 : 0);
      const parts = [
        does("build") && feat > 0 && kept("features"),
        does("build") && mig > 0 && kept("the move"),
        does("build") && p.bugs >= 0.5 && kept("bugs"),
        does("build") && p.debt > 0.5 && kept("debt"),
        does("support") && sup > 0.05 && kept("support"),
        t.duties?.length && does("ops") && ops > 0 && kept("servers"),
        t.duties?.length && does("growth") && grow > 0 && kept("users and sales"),
      ].filter(Boolean);
      out.set(a, {
        need: w * pr,
        why: parts.length ? parts.join(" · ") : live ? kept("running it") : kept("nothing to do"),
        reserve: false,
      });
    } else
      out.set(a, {
        need: (t.focus === "clients" && tg.kind === "bizdev" ? 3 : 0.3) * pr,
        why: tg.kind === "bizdev" ? kept("finding clients") : "",
        reserve: false,
      });
  }
  // [M86] a protected product share caps what client deadlines can take (when there's product work to protect)
  const prodWork = [...out.entries()].some(([a, x]) => a.target.kind === "product" && x.need > 0.05);
  const reserved = Math.min(
    prodWork ? 1 - (t.keep ?? 0) : 0.9,
    0.9,
    [...out.values()].filter((x) => x.reserve).reduce((a, x) => a + x.need, 0),
  );
  const rest = [...out.values()].filter((x) => !x.reserve),
    W = rest.reduce((a, x) => a + x.need, 0);
  // [#176] when the jobs need more than the team has, earliest deadline first (Liu & Layland 1973): the soonest gets
  // all it needs, then the next, so as few as possible are late, instead of all of them a little
  const left = (a: Allocation) => {
    const tg = a.target,
      c = tg.kind === "contract" ? s.contracts.find((x) => x.id === tg.id) : undefined;
    return c ? c.dl - (s.day - c.start) : 1e9;
  };
  let room = reserved;
  const got = new Map<Allocation, number>();
  for (const [a, x] of [...out.entries()].filter(([, x]) => x.reserve).sort((p, q) => left(p[0]) - left(q[0]))) {
    const g = Math.min(x.need, room);
    got.set(a, g);
    room -= g;
  }
  for (const [a, x] of out) {
    a.share = x.reserve ? (got.get(a) ?? 0) : W > 0 ? ((1 - reserved) * x.need) / W : 0;
    a.why = x.why;
  }
  const tot = items.reduce((a, x) => a + x.share, 0);
  if (tot > 0) for (const a of items) a.share /= tot;
  // [#176] the explanation follows the share it really gets
  for (const [a, x] of out)
    if (x.reserve && x.need > 0 && a.share < Math.min(1, x.need) - 0.005)
      a.why = `needs ${Math.round(Math.min(1, x.need) * 100)}% to keep the deadline, gets ${Math.round(a.share * 100)}%: it will be late`;
}
/** [M96] Who re-tunes a team's split of work, and every how many days. You do it daily in your own team; a lead does it
 * more often the better they lead (every 14·(1 − leadership/100) days, at least daily); a team with no lead adjusts at its
 * two-weekly retrospective (Scrum Guide: sprints of up to a month, retrospective at the end of each). */
export function balancer(s: GameState, t: Team): { who: Person | null; every: number; l: string } {
  const ms = t.members.map((id) => person(s, id)).filter((p): p is Person => !!p);
  const lead = ms.filter((p) => !p.founder && leadShare(p) > 0).sort((a, b) => b.lead - a.lead)[0];
  const me = ms.find((p) => p.founder);
  if (me && (!lead || me.lead >= lead.lead)) return { who: me, every: 1, l: "you, daily" };
  if (lead) {
    const every = Math.max(1, Math.round(14 * (1 - lead.lead / 100)));
    return { who: lead, every, l: `${lead.name.split(" ")[0]}, ${every === 1 ? "daily" : `every ${every} days`}` };
  }
  return { who: null, every: 14, l: "the team itself, every two weeks (no lead)" };
}
export function allocateDay(s: GameState): Record<string, number> {
  s.today = { bizdev: 0, brand: 0, jobShare: 0, finance: 0 };
  for (const t of s.teams) syncScope(s, t);
  for (const t of s.teams)
    if (!t.manual && t.alloc.length) {
      // new or finished work is split at once; otherwise the split is re-tuned at the balancer's pace
      if (
        (t.mobileOnly && t.alloc.some((a) => Boolean(mobileTarget(s, a.target)) !== Boolean(a.share > 0))) ||
        t.balN !== t.alloc.length ||
        s.day - (t.balanced ?? -999) >= balancer(s, t).every
      ) {
        workloadShares(s, t);
        t.balanced = s.day;
        t.balN = t.alloc.length;
      }
    }
  setHasCeo(s.people.some((p) => p.role === "ceo"));
  setFounderSeat(founderTitle(s));
  clevelsOutOfTeams(s);
  const pools = new Map<string, Pool[]>();
  if (s.research?.cur || s.research?.queue?.length || (s.research?.auto !== false && (s.research?.time || s.people.some((p) => p.rd))))
    rdNext(s); // [M121]
  const placed = placedMap(s);
  for (const p of s.people) {
    p.activities = [];
    if (!p.hours) continue;
    const at = placed.get(p.id);
    if (at) {
      // [#266] rented to a client by your outsourcing company: a full day at their office, on their work
      p.activities.push({
        target: { kind: "bizdev" },
        w: roleOf(p.role).w,
        ...activity({ kind: "placed", client: at.a.client }),
        task: STAFF_TASK[p.role],
        share: 1,
      });
      continue;
    }
    if (p.founder && s.paperUntil != null && s.day < s.paperUntil) {
      // [M147] filing the returns yourself
      p.activities.push({ target: { kind: "bizdev" }, w: [0, 0, 0.3, 0.7], ...activity({ kind: "paperwork" }), share: 1 });
      continue;
    }
    if (roleOf(p.role).d === "people") {
      p.activities.push({
        target: { kind: "bizdev" },
        w: [0, 0, 0.3, 0.7],
        ...activity({ kind: "hr", openings: s.jobs.length }),
        share: 1,
        output: labor(p) * outputBoost(s, p),
      });
      continue;
    }
    if (p.rd && s.research?.cur) {
      // [M103] full-time R&D
      const t = techOf(s.research.cur)!,
        e = researchDay(s, p);
      p.activities.push({
        target: { kind: "bizdev" },
        w: [1, 0, 0, 0],
        ...activity({ kind: "research", topic: t?.o.l }),
        share: 1,
        output: e,
      });
      continue;
    }
    if (roleOf(p.role).d === "exec") {
      // [M115] the CEO: strategy, the executive team, the plan
      const st = s.exec?.strategy;
      p.activities.push({
        target: { kind: "bizdev" },
        w: [0, 0.1, 0.3, 0.6],
        sk: DUTY_SK.strategy,
        ...activity({ kind: "strategy", title: st?.title }),
        share: 1,
      });
      continue;
    }
    if (roleOf(p.role).d === "legal") {
      // [M124] legal is company-wide: contracts, entities, compliance
      const e = labor(p) * Math.min(1.15, p.morale / 75) * (0.3 + skillMix(p, DUTY_SK.legal) / 100) * outputBoost(s, p);
      p.activities.push({
        target: { kind: "bizdev" },
        w: [0, 0, 0.4, 0.6],
        sk: DUTY_SK.legal,
        ...activity(legalActivity(s)),
        share: 1,
        output: e,
      });
      continue;
    }
    if (roleOf(p.role).d === "finance") {
      // finance is a company-wide function: books, forecasts, chasing invoices
      const e = labor(p) * Math.min(1.15, p.morale / 75) * (0.3 + (0.7 * p.sk[3] + 0.3 * p.sk[2]) / 100) * outputBoost(s, p);
      s.today.finance += e;
      p.activities.push({ target: { kind: "bizdev" }, w: [0, 0, 0.3, 0.7], ...activity({ kind: "finance" }), share: 1, output: e });
      continue;
    }
    if (isCLevel(p)) {
      // [M116] department heads run their department: no team, no project work
      const d = roleOf(p.role).d,
        n = s.people.filter(
          (x) =>
            x !== p &&
            !x.founder &&
            (["eng", "ops", "qa"].includes(d) ? ["eng", "ops", "qa"].includes(roleOf(x.role).d) : roleOf(x.role).d === d),
        ).length;
      p.activities.push({
        target: { kind: "lead" },
        ...activity({
          kind: "department",
          count: n,
          department:
            (
              {
                eng: "engineering",
                ops: "infrastructure",
                qa: "quality",
                design: "design",
                product: "product",
                sales: "sales",
                marketing: "marketing",
                support: "customer success",
              } as Record<string, string>
            )[d] ?? d,
        }),
        share: 1,
        w: leadPractice(p),
      });
      continue;
    }
    let shares = sharesOf(s, p);
    // [M69] context switching (Weinberg 1992): juggling projects eats time; support and sales pool their queues and lose half as much
    const n = projectsOf(shares),
      keep = switchKeep(n, roleOf(p.role).d);
    if (keep < 1) {
      shares = shares.map((x) => (x.target.kind === "product" || x.target.kind === "contract" ? { ...x, share: x.share * keep } : x));
      const lost =
        shares.filter((x) => x.target.kind === "product" || x.target.kind === "contract").reduce((a, x) => a + x.share, 0) * (1 / keep - 1);
      p.activities.push({ target: null, ...activity({ kind: "switch", count: n }), share: lost });
    }
    const ls = leadShare(p);
    if (ls > 0 && teamOf(s, p.id)) {
      p.activities.push({ target: { kind: "lead" }, ...activity({ kind: "lead", team: teamOf(s, p.id)!.name }), share: ls });
      shares = shares.map((x) => ({ ...x, share: x.share * (1 - ls) }));
      if (!shares.length) continue;
    }
    const it = innovTime(s, p); // [M121] innovation time
    if (it > 0 && shares.length) {
      const t = techOf(s.research!.cur!),
        e = researchDay(s, p, it);
      for (const x of p.activities) x.share *= 1 - it;
      p.activities.push({
        target: { kind: "bizdev" },
        w: [1, 0, 0, 0],
        ...activity({ kind: "innovation", topic: t?.o.l }),
        share: it,
        output: e,
      });
      shares = shares.map((x) => ({ ...x, share: x.share * (1 - it) }));
    }
    if (!shares.length) {
      if (p.founder && !s.employment && !teamOf(s, p.id)?.mobileOnly) {
        // a founder with nothing assigned goes looking for work
        const e = labor(p) * (0.3 + sv(p, "sales") / 100);
        s.today.bizdev += e;
        p.activities.push({ target: { kind: "bizdev" }, ...activity({ kind: "prospecting" }), share: 1, output: e });
      }
      continue;
    }
    for (const sh of shares) {
      if (sh.target.kind === "employer") {
        p.activities.push({
          target: sh.target,
          ...activity({ kind: "employer", client: s.employment!.client }),
          share: sh.share,
          w: JOB_W[s.employment!.track ?? 0].map((x) => x * (s.employment!.intern ? 1.25 : 1)) as Sk,
          tech: s.employment!.techs?.length
            ? s.employment!.techs[s.day % s.employment!.techs.length]
            : jobTech(s.employment!.track ?? 0, year(s), s.employment!.client),
        });
        continue;
      }
      if (sh.target.kind === "bizdev") {
        const d = roleOf(p.role).d;
        const e = labor(p) * sh.share * Math.min(1.15, p.morale / 75) * outputBoost(s, p);
        if (d === "marketing") {
          s.today.brand += e * (0.3 + skillMix(p, DUTY_SK.marketing) / 100);
          p.activities.push({ target: sh.target, ...activity({ kind: "brand" }), share: sh.share, output: e });
        } else {
          const x = e * (0.3 + sv(p, "sales") / 100) * (d === "sales" || d === "founder" ? 1 : 0.3);
          s.today.bizdev += x;
          p.activities.push({ target: sh.target, ...activity({ kind: "bizdev" }), share: sh.share, output: x });
        }
        continue;
      }
      const k = targetKey(sh.target);
      if (!pools.has(k)) pools.set(k, []);
      pools.get(k)!.push({ p, share: sh.share, duties: teamOf(s, p.id)?.duties });
    }
  }
  const pts: Record<string, number> = {};
  for (const pr of s.products) pts[pr.id] = workProduct(s, pr, pools.get(`product:${pr.id}`) || []);
  for (const c of s.contracts) workContract(s, c, pools.get(`contract:${c.id}`) || []);
  for (const p of s.people)
    if (p.hours) {
      p.workDays++;
      for (const a of p.activities) {
        const k = recKey(a);
        if (k) p.rec[k] = (p.rec[k] || 0) + (a.output ?? a.share);
      }
    }
  return pts;
}

/** Who is working on a target today (for the UI). */
export function peopleOn(s: GameState, t: TargetRef): { p: Person; a: Activity }[] {
  const k = targetKey(t);
  const out: { p: Person; a: Activity }[] = [];
  for (const p of s.people) for (const a of p.activities) if (a.target && targetKey(a.target) === k) out.push({ p, a });
  return out;
}

/** Give a team a new piece of work. "All our time" (100%) with other work running means an equal split, never
 * starving what's already there; a partial share scales the rest down to make room. */
/** Add a product to a team's work split without exceeding 100%: normalizes an all-zero or partial split first.
 *  The new product takes an equal share next to the existing entries (thawing a frozen product, a job hire). */
export function addProductAlloc(t: { alloc: Allocation[] }, target: TargetRef, why?: string) {
  const tot = t.alloc.reduce((a, x) => a + x.share, 0);
  if (tot > 0) for (const a of t.alloc) a.share /= tot;
  const n = t.alloc.length;
  if (!n) {
    t.alloc = [{ target, share: 1, ...(why ? { why } : {}) }];
    return;
  }
  if (tot <= 0) {
    for (const a of t.alloc) a.share = 0;
    t.alloc.push({ target, share: 1, ...(why ? { why } : {}) });
    return;
  }
  for (const a of t.alloc) a.share = (a.share * n) / (n + 1);
  t.alloc.push({ target, share: 1 / (n + 1), ...(why ? { why } : {}) });
}
export function addAlloc(t: { alloc: { target: TargetRef; share: number }[] }, target: TargetRef, share: number) {
  const others = t.alloc.filter((a) => JSON.stringify(a.target) !== JSON.stringify(target));
  if (!others.length) {
    t.alloc = [{ target, share: 1 }];
    return;
  }
  if (share >= 0.999) share = 1 / (others.length + 1);
  const tot = others.reduce((x, a) => x + a.share, 0);
  // the rest had no time (all at 0%): the new work gets all of it, not a fraction of a team that then sits idle
  if (tot <= 0) share = 1;
  t.alloc = [...others.map((a) => ({ ...a, share: tot > 0 ? (a.share / tot) * (1 - share) : 0 })), { target, share }];
}
/** [#220] With fixed percentages, the share you give client jobs (all of them together) is the team's setting. */
export function rememberJobShare(t: Team) {
  const tot = t.alloc.reduce((x, a) => x + a.share, 0),
    jobs = t.alloc.filter((a) => a.target.kind === "contract").reduce((x, a) => x + a.share, 0);
  if (tot > 0 && jobs > 0) t.jobShare = Math.min(1, jobs / tot);
}
/** [#220] The share a new client job gets on a team with fixed percentages (null: it has no setting yet). */
export function nextJobShare(t: Team): number | null {
  if (!t.manual || t.jobShare == null) return null;
  const jobs = t.alloc.filter((a) => a.target.kind === "contract"),
    used = jobs.reduce((x, a) => x + a.share, 0);
  return t.jobShare - used >= 0.05 ? t.jobShare - used : t.jobShare / (jobs.length + 1);
}
/** [#220] A new client job on a team with fixed percentages: client jobs together keep the share you set; the new
 *  one takes what the others don't use, or an equal part of it, and the rest of the team's work keeps the remainder. */
export function addJobFixed(t: Team, target: TargetRef): boolean {
  const want = t.jobShare;
  if (!t.manual || want == null) return false;
  const jobs = t.alloc.filter((a) => a.target.kind === "contract"),
    other = t.alloc.filter((a) => a.target.kind !== "contract");
  if (!other.length) return false;
  const used = jobs.reduce((x, a) => x + a.share, 0),
    mine = nextJobShare(t)!,
    jobsLeft = want - mine,
    otherTot = other.reduce((x, a) => x + a.share, 0);
  for (const a of jobs) a.share = used > 0 ? (a.share / used) * jobsLeft : 0;
  for (const a of other) a.share = otherTot > 0 ? (a.share / otherTot) * (1 - want) : (1 - want) / other.length;
  t.alloc = [...jobs, ...other, { target, share: mine }];
  return true;
}
/** Work left at 0% by older versions gets an equal share back. */
export function repairAlloc(t: { alloc: { target: TargetRef; share: number }[] }): TargetRef[] {
  const n = t.alloc.length,
    zero = t.alloc.filter((a) => a.share < 0.01);
  if (!n || !zero.length) return [];
  const rest = t.alloc.filter((a) => a.share >= 0.01),
    tot = rest.reduce((x, a) => x + a.share, 0),
    left = 1 - zero.length / n;
  for (const a of rest) a.share = (a.share / tot) * left;
  for (const a of zero) a.share = 1 / n;
  return zero.map((a) => a.target);
}

/** When a client job ends, the team's time goes back to the company: the remaining work is scaled back up to 100%;
 * with nothing left, the team works on your products (split evenly) or, without products, looks for new business. */
export function releaseContract(s: GameState, id: string) {
  for (const t of s.teams) {
    const had = t.alloc.some((a) => a.target.kind === "contract" && a.target.id === id);
    if (!had) continue;
    t.alloc = t.alloc.filter((a) => !(a.target.kind === "contract" && a.target.id === id) && targetValid(s, a.target));
    if ((t as Team).focus === "clients" && !t.alloc.some((a) => a.target.kind === "bizdev"))
      t.alloc.push({ target: { kind: "bizdev" }, share: 0 });
    if (!t.alloc.length) {
      const live = s.products;
      t.alloc = live.length
        ? live.map((p) => ({ target: { kind: "product", id: p.id } as TargetRef, share: 1 / live.length }))
        : [{ target: { kind: "bizdev" } as TargetRef, share: 1 }];
    }
    const tot = t.alloc.reduce((a, x) => a + x.share, 0);
    if (tot > 0) for (const a of t.alloc) a.share /= tot;
    else for (const a of t.alloc) a.share = 1 / t.alloc.length;
    if (!(t as Team).manual) workloadShares(s, t as Team);
  }
}

/** Dedicate a team to client work (or back to normal). A client team drops its products and finds clients between gigs. */
export function setTeamFocus(s: GameState, id: string, clients: boolean): string {
  const t = s.teams.find((x) => x.id === id);
  if (!t) return "";
  if (!clients) {
    t.focus = undefined;
    if (t.duties) {
      t.duties = t.duties.filter((d) => d !== "clients");
      if (!t.duties.length) t.duties = undefined;
    }
    return tr("{{name}} works on anything again.", { name: t.name });
  }
  // [#219] several teams can do client work (clientTeams): another team keeps its focus
  t.focus = "clients";
  if (t.duties?.length && !t.duties.includes("clients")) t.duties.push("clients");
  const dropped = t.alloc.filter((a) => a.target.kind === "product").length;
  t.alloc = t.alloc.filter((a) => a.target.kind !== "product");
  if (!t.alloc.some((a) => a.target.kind === "bizdev")) t.alloc.push({ target: { kind: "bizdev" }, share: t.alloc.length ? 0 : 1 });
  // [#348] dropping product work rescales what is left to 100% instead of leaving the old partial total
  const tot = t.alloc.reduce((a, x) => a + x.share, 0);
  if (tot > 0) for (const a of t.alloc) a.share /= tot;
  repairAlloc(t);
  if (!t.manual) workloadShares(s, t);
  return tr("{{name}} is your client team: new gigs go to it by default, and between gigs it looks for clients.{{v1}}", {
    name: t.name,
    v1: dropped
      ? tr(" It no longer works on {{v0}}: give {{v1}} another team.", {
          v0: dropped === 1 ? tr("a product") : `${dropped} products`,
          v1: dropped === 1 ? "it" : "them",
        })
      : "",
  });
}

/** [M67] Share of a top agent's pace someone answers tickets at: 0.3 for anyone, up to 1.0 with full support skill
 * (support 70%, sales 15%, code and ops 7.5% each). A top specialist answers 40 tickets a day (TICKETS_PER_DAY). */
export const TICKETS_PER_DAY = 40;
export const supportQ = (p: { care?: number; sk: number[] }) =>
  0.3 + 0.7 * Math.min(1, (0.7 * (p.care ?? 0) + 0.15 * p.sk[3] + 0.075 * p.sk[0] + 0.075 * p.sk[2]) / 100);

/** [M83] Team duties. A team covers any mix of: building (features, bugs, debt), support (tickets), growth (marketing
 * and sales), ops (servers) and client work. No duties = a general squad that does everything on its products.
 * Functional teams (no building) cover every live product by default; squads that build cover the products you choose.
 * Ownership follows the "you build it, you run it" / functional split debate (Skelton & Pais 2019, Team Topologies:
 * stream-aligned vs. platform/enabling teams). */
export const DUTIES: { id: Duty; l: string; d: string[]; tip: string }[] = [
  { id: "build", l: "Build", d: ["eng", "design", "qa", "founder"], tip: kept("Features, bugs, tech debt, migrations") },
  {
    id: "product",
    l: "Product",
    d: ["product"],
    tip: kept("Product discovery: testing backlog ideas on every product it covers before the team builds them"),
  },
  { id: "support", l: "Support", d: ["support"], tip: kept("Answer customers' tickets") },
  { id: "growth", l: "Sales & marketing", d: ["marketing", "sales"], tip: kept("Marketing brings users, sales closes deals") },
  { id: "ops", l: "Ops", d: ["ops"], tip: kept("Run the servers, keep it up") },
  {
    id: "security",
    l: "Security",
    d: ["security", "eng", "ops"],
    tip: kept("Security work on every product it covers: cheaper, shorter breaches"),
  },
  { id: "sre", l: "SRE", d: ["ops", "eng"], tip: kept("Reliability engineering: fewer failed releases, every live product") },
  {
    id: "clients",
    l: "Client work",
    d: ["eng", "design", "qa", "founder"],
    tip: kept("Takes new gigs by default; finds clients between them"),
  },
  { id: "finance", l: "Finance", d: ["finance"], tip: kept("Books, budgets, collections, the property desk. Company-wide, no products") },
  { id: "people", l: "People (HR)", d: ["people"], tip: kept("Recruiting, onboarding, reviews, holidays. Company-wide, no products") },
  { id: "legal", l: "Legal", d: ["legal"], tip: kept("Contracts, subsidiaries, compliance, disputes. Company-wide, no products") },
];
/** Back-office duties serve the whole company, not products. */
export const BACK_OFFICE: Duty[] = ["finance", "people", "legal"];
export const isBackOffice = (t: Team) => !!t.duties?.length && t.duties.every((d) => BACK_OFFICE.includes(d));
/** [M83] Duties guessed from a team's name, so "Support" doesn't end up covering everything. */
export function dutiesFromName(name: string, legacy = false): Duty[] {
  const n = name.toLowerCase(),
    out: Duty[] = [];
  if (/support|help ?desk|customer|success/.test(n)) out.push("support");
  if (/product (discovery|management)|discovery/.test(n)) out.push("product");
  if (/sales|marketing|growth|gtm|go.to.market|commercial|brand/.test(n)) out.push("growth");
  if (/\bops\b|devops|infra|operations/.test(n) || (legacy && n.includes("sre"))) out.push("ops");
  if (!legacy && /\bsre\b|reliability/.test(n)) out.push("sre");
  if (!legacy && /security|infosec|cyber/.test(n)) out.push("security");
  if (/agency|client|consult|services/.test(n)) out.push("clients");
  if (/financ|account|book|treasury|admin/.test(n)) out.push("finance");
  if (/\bhr\b|people|recruit|talent|human/.test(n)) out.push("people");
  if (!legacy && /legal|counsel|compliance/.test(n)) out.push("legal");
  if (/engineer|\bdev|product|build|core|platform|app|mobile|web|tech/.test(n) && !out.includes("ops")) out.push("build");
  return out;
}
export const covers = (t: Team, d: Duty) => !t.duties?.length || t.duties.includes(d);
export const allProducts = (t: Team) =>
  !isBackOffice(t) &&
  (t.scope === "all" || (t.scope == null && !!t.duties?.length && !t.duties.includes("build") && !t.duties.includes("clients")));
/** Teams covering every product follow the product list: new launches are added, sold ones dropped. */
export function syncScope(s: GameState, t: Team) {
  if (!allProducts(t) || orgOf(s, t)) return; // [M120] an organization decides what its teams cover
  const live = s.products.filter(
    (p) => (p.stage !== "dev" || covers(t, "build") || covers(t, "product")) && !(p.frozen != null && buildsOnly(s, t)),
  );
  let changed = false;
  for (const p of live)
    if (!t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id)) {
      t.alloc.push({ target: { kind: "product", id: p.id }, share: 0 });
      changed = true;
    }
  if (changed && t.manual) repairAlloc(t);
}
export function setTeamDuties(s: GameState, id: string, duties: Duty[], scope?: "all" | "chosen"): string {
  const t = s.teams.find((x) => x.id === id);
  if (!t) return "";
  t.duties = duties.length ? [...new Set(duties)] : undefined;
  if (scope !== undefined && !orgOf(s, t)) t.scope = scope;
  const clients = !!t.duties?.includes("clients");
  if (!clients && !covers(t, "build")) t.mobileOnly = undefined;
  if (clients && t.focus !== "clients") {
    setTeamFocus(s, id, true);
    t.duties = duties.length ? [...new Set(duties)] : undefined;
  } else if (!clients && t.focus === "clients") t.focus = undefined;
  // a team that no longer builds and doesn't cover everything keeps its chosen products; one that covers everything syncs
  syncScope(s, t);
  if (isBackOffice(t)) t.alloc = [];
  else if (!t.alloc.length) t.alloc = [{ target: { kind: "bizdev" }, share: 1 }];
  repairAlloc(t);
  if (!t.manual) workloadShares(s, t);
  const what = t.duties?.length ? t.duties.map((d) => tr(DUTIES.find((x) => x.id === d)!.l).toLowerCase()).join(", ") : tr("everything");
  return `${t.name}: ${what}${allProducts(t) ? tr(", on every product") : ""}.`;
}

const BUCKET_DUTY: Record<string, Duty> = {
  F: "build",
  M: "build",
  Bugfix: "build",
  Refactor: "build",
  Support: "support",
  Sales: "growth",
  Marketing: "growth",
  Run: "ops",
  SRE: "sre",
  Sec: "security",
};
/** [M83] On a product, a member of a team with duties spends their time only on what the team covers (re-weighted).
 * Someone whose role can't do any of it still does their own job: better than sitting idle. */
export function dutyBuckets(b: [string, number][], duties?: Duty[]): [string, number][] {
  if (!duties?.length) return b;
  // [#129] an SRE team does reliability work on every product it covers, whatever else is waiting
  if (duties.includes("sre") && !b.some(([k]) => k === "SRE")) b = [...b, ["SRE", 1]];
  if (duties.includes("security") && !b.some(([k]) => k === "Sec")) b = [...b, ["Sec", 1]];
  const ok = b.filter(([k]) => duties.includes(BUCKET_DUTY[k] ?? "build"));
  const tot = ok.reduce((a, [, w]) => a + w, 0);
  return ok.length && tot > 0 ? ok.map(([k, w]) => [k, w / tot]) : b;
}

/** [M118] A development team: everyone in it builds (or its duties are only building), so a frozen product gives it nothing to do. */
export function buildsOnly(s: GameState, t: Team): boolean {
  if (isBackOffice(t) || t.focus === "clients") return false;
  if (t.duties?.length) return t.duties.every((d) => d === "build");
  const ms = t.members.map((id) => s.people.find((p) => p.id === id)).filter((p): p is Person => !!p);
  return ms.length > 0 && ms.every((p) => p.founder || !FROZEN_KEEP.includes(roleOf(p.role).d));
}
/** [M118] Freezing a product takes it off development teams' lists. A team left with nothing picks the unfrozen product
 * with the fewest builders on it. Returns a sentence for the feed. */
export function releaseFrozen(s: GameState, p: Product): FeedMessage | "" {
  const out: FeedMessage[] = [];
  p.thawTeams = [];
  const builders = (pid: string) =>
    s.teams
      .filter((t) => t.alloc.some((a) => a.target.kind === "product" && a.target.id === pid))
      .reduce((n, t) => n + t.members.length, 0);
  for (const t of s.teams) {
    const i = t.alloc.findIndex((a) => a.target.kind === "product" && a.target.id === p.id);
    if (i < 0 || !buildsOnly(s, t)) continue;
    t.alloc.splice(i, 1);
    p.thawTeams.push(t.id);
    const tot = t.alloc.reduce((a, x) => a + x.share, 0);
    if (tot > 0) {
      for (const a of t.alloc) a.share /= tot;
      out.push(feedMsg("{{v0}} drops it", { v0: t.name }));
      continue;
    }
    const next = s.products.filter((x) => x.id !== p.id && x.frozen == null).sort((a, b) => builders(a.id) - builders(b.id))[0];
    if (next) {
      t.alloc = [{ target: { kind: "product", id: next.id }, share: 1 }];
      out.push(feedMsg("{{v0}} moves to {{v1}}", { v0: t.name, v1: next.name }));
    } else out.push(feedMsg("{{v0}} has nothing left to build", { v0: t.name }));
  }
  return out.length ? feedMsg(" {{all}}.", { all: out.reduce((a, b) => feedMsg("{{a}}; {{b}}", { a, b })) }) : "";
}
/** [M118] Resuming development: the teams that dropped it pick it up again (if they still exist). */
export function thawFrozen(s: GameState, p: Product): FeedMessage | "" {
  const back: string[] = [];
  for (const id of p.thawTeams ?? []) {
    const t = s.teams.find((x) => x.id === id);
    if (!t || t.alloc.some((a) => a.target.kind === "product" && a.target.id === p.id)) continue;
    addProductAlloc(t, { kind: "product", id: p.id });
    back.push(t.name);
  }
  p.thawTeams = undefined;
  return back.length ? feedMsg(" {{v0}} pick{{v1}} it up again.", { v0: back.join(", "), v1: back.length === 1 ? "s" : "" }) : "";
}

const isProj = (t: TargetRef) => t.kind === "product" || t.kind === "contract";
/** [M119] Who in a team works on which of its projects, when it has more than 2: an assignment problem solved with
 * the Hungarian algorithm (Kuhn 1955). Each person offers 2 slots; each project needs slots in proportion to its share
 * of the team's time (at least one). The fit of a person-slot to a project: staying where they were (continuity, so
 * nobody bounces around), knowing the product's tech, and a little more for builders on products than on client jobs.
 * Re-solved weekly, or at once when the team's people or projects change. Returns personId → target keys (1–2). */
/** [#321] Match the persisted v0.114.1 signature (target keys with an @share suffix) by ordered members and targets,
 *  so importing one keeps the remaining week instead of refreshing early when shares changed. */
function sameAssignSig(oldSig: string, members: string, targets: string[]): boolean {
  const sep = oldSig.indexOf("|");
  if (sep < 0 || oldSig.slice(0, sep) !== members) return false;
  const keys = oldSig.slice(sep + 1).split(",");
  if (keys.length !== targets.length) return false;
  return keys.every((k, i) => {
    if (k === targets[i]) return true;
    const at = k.lastIndexOf("@");
    return at > 0 && Number.isFinite(Number(k.slice(at + 1))) && k.slice(0, at) === targets[i];
  });
}
export function assignmentOf(s: GameState, t: Team): Record<string, string[]> {
  const proj = t.alloc.filter((a) => a.share > 0 && isProj(a.target) && targetValid(s, a.target));
  if (proj.length <= PER_PERSON) {
    t.assign = undefined;
    return {};
  }
  const byPerson = peopleById(s),
    ms = t.members.filter((id) => byPerson.has(id));
  // more projects than slots (a team that follows every product, too small for them): everyone juggles all, as before
  if (proj.length > PER_PERSON * ms.length) {
    t.assign = undefined;
    return {};
  }
  // Keep the legacy signature for this performance pass: weekly schedule and cached maps must match the parent
  // revision byte-for-byte. A save written by v0.114.1 keeps its remaining week too, even if shares changed meanwhile.
  const members = ms.join(","),
    targets = proj.map((a) => targetKey(a.target)),
    sig = `${members}|${targets.join(",")}`;
  if (t.assign && s.day - t.assign.day < 7 && sameAssignSig(t.assign.sig, members, targets)) return t.assign.map;
  const old = t.assign?.map ?? {};
  // capacities: 2 slots per person, split over projects by share (largest remainder), each at least 1
  const S = PER_PERSON * ms.length,
    tot = proj.reduce((q, a) => q + a.share, 0) || 1;
  const raw = proj.map((a) => Math.max(1, (a.share / tot) * S)),
    cap = raw.map((x) => Math.floor(x));
  let left = S - cap.reduce((q, x) => q + x, 0);
  const order = raw.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) cap[order[k][1]]++;
  while (left < 0) {
    const i = cap.indexOf(Math.max(...cap));
    if (cap[i] <= 1) break;
    cap[i]--;
    left++;
  }
  const cols: number[] = [];
  cap.forEach((c, j) => {
    for (let k = 0; k < c; k++) cols.push(j);
  });
  const rows: string[] = [];
  for (const id of ms) for (let k = 0; k < PER_PERSON; k++) rows.push(id);
  const fit = (id: string, j: number) => {
    const p = byPerson.get(id)!,
      tg = proj[j].target,
      key = targetKey(tg);
    let f = (old[id] ?? []).includes(key) ? 3 : 0;
    // builders can't work on a frozen product: keep them off it
    if (
      tg.kind === "product" &&
      s.products.find((x) => x.id === tg.id)?.frozen != null &&
      (p.founder || !FROZEN_KEEP.includes(roleOf(p.role).d))
    )
      f -= 10;
    if (tg.kind === "product") {
      const pr = s.products.find((x) => x.id === tg.id);
      const st = pr ? (Object.values(pr.stack).filter(Boolean) as string[]) : [];
      if (st.length) f += (1.5 * st.filter((x) => p.techs.includes(x)).length) / st.length;
    }
    return f;
  };
  const C = rows.map((id) => cols.map((j) => -fit(id, j)));
  // the optimal assignment (Hungarian, O(n³)) for teams up to ~40 people; past that, greedy by best fit (it's
  // within a few % of optimal here: fits are 0–4.5 and capacities are loose) so a huge team doesn't stall the day
  const pick = !C.length || !cols.length ? [] : rows.length <= 80 ? hungarian(C) : greedyAssign(C);
  const map: Record<string, string[]> = {};
  rows.forEach((id, r) => {
    const c = pick[r];
    if (c == null || c < 0 || c >= cols.length) return;
    (map[id] ??= []).push(targetKey(proj[cols[c]].target));
  });
  t.assign = { sig, day: s.day, map };
  return map;
}

/** Greedy assignment: every (row, column) pair by cost, cheapest first, each row and column used once. */
function greedyAssign(C: number[][]): number[] {
  const n = C.length,
    m = C[0].length,
    pairs: [number, number, number][] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < m; c++) pairs.push([C[r][c], r, c]);
  pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  const out = new Array<number>(n).fill(-1),
    used = new Uint8Array(m);
  for (const [, r, c] of pairs)
    if (out[r] < 0 && !used[c]) {
      out[r] = c;
      used[c] = 1;
    }
  return out;
}

/** [M119] Cognitive load (Skelton & Pais 2019, Team Topologies): a team does best owning one product area. A building
 * team is spread thin when it has more products than one per 3 people (at least 2 products, rounded up), or when it
 * grows past 9 people (the upper end of their 5–9 team size). Returns why, or null. */
export function spreadThin(s: GameState, t: Team): string | null {
  if (isBackOffice(t) || t.focus === "clients" || allProducts(t) || (t.duties?.length && !t.duties.includes("build"))) return null;
  const prods = t.alloc.filter((a) => a.target.kind === "product" && a.share > 0 && targetValid(s, a.target)).length,
    n = t.members.length;
  if (n >= 2 && prods >= 2 && prods > Math.max(1, Math.ceil(n / 3)))
    return tr(
      "{{prods}} products for {{n}} people: each product gets little attention and nobody owns one. Team Topologies: about one product area per team.",
      { prods, n },
    );
  if (n > 9 && prods >= 2) return tr("{{n}} people: past the 5–9 a team can coordinate. Split it by product.", { n });
  return null;
}
/** [M119] Split a team in two along its products: the new squad takes half the products (balanced by share) and the
 * people mostly assigned to them. */
export function splitTeam(s: GameState, id: string): string {
  const t = s.teams.find((x) => x.id === id);
  if (!t) return "";
  const proj = t.alloc.filter((a) => isProj(a.target) && targetValid(s, a.target)).sort((a, b) => b.share - a.share);
  if (proj.length < 2 || t.members.length < 2) return tr("A team needs at least 2 projects and 2 people to split.");
  // greedy balance (largest first into the lighter half)
  const A: typeof proj = [],
    B: typeof proj = [];
  let wa = 0,
    wb = 0;
  for (const a of proj) {
    if (wa <= wb) {
      A.push(a);
      wa += a.share;
    } else {
      B.push(a);
      wb += a.share;
    }
  }
  const bKeys = new Set(B.map((a) => targetKey(a.target)));
  const map = t.assign?.map ?? {};
  let movers = t.members.filter((m) => {
    const ks = map[m];
    if (!ks?.length) return false;
    const inB = ks.filter((k) => bKeys.has(k)).length;
    return inB * 2 > ks.length;
  });
  const keepers = () => t.members.filter((m) => !movers.includes(m));
  if (!movers.length || !keepers().length) {
    // no assignment yet: split people by count, founders stay
    const pool = t.members.filter((m) => !s.people.find((p) => p.id === m)?.founder);
    movers = pool.slice(0, Math.max(1, Math.round((t.members.length * wb) / (wa + wb))));
    if (!keepers().length) movers = movers.slice(1);
    if (!movers.length) return tr("Nobody can move: everyone would leave the team empty.");
  }
  const base = t.name.replace(/ squad \d+$/, ""),
    k = s.teams.filter((x) => x.name.startsWith(base)).length + 1;
  const nt: Team = {
    id: uid(s, "tm"),
    name: `${base} squad ${k}`,
    color: COLORS[s.teams.length % COLORS.length],
    members: movers,
    duties: t.duties ? [...t.duties] : undefined,
    alloc: B.map((a) => ({ ...a, share: a.share / (wb || 1) })),
    mobileOnly: t.mobileOnly,
    manual: t.manual,
    scope: t.scope,
    sub: t.sub,
  } as Team;
  t.members = keepers();
  t.alloc = [...t.alloc.filter((a) => !isProj(a.target)), ...A.map((a) => ({ ...a, share: a.share / (wa || 1) }))];
  t.assign = undefined;
  s.teams.push(nt);
  {
    const og = orgOf(s, t);
    if (og) {
      og.teams.push(nt.id);
      applyOrg(s, og);
    }
  } // [M120] same organization; it re-splits

  feed(
    s,
    "good",
    feedMsg("Team split into squads"),
    feedMsg("{{name}} takes {{v1}} with {{length}} {{v3}}; {{v4}} keeps {{v5}}.", {
      name: nt.name,
      v1: B.map((a) => targetNameOf(s, a.target)).join(", "),
      length: movers.length,
      v3: movers.length === 1 ? feedMsg("person") : feedMsg("people"),
      v4: t.name,
      v5: A.map((a) => targetNameOf(s, a.target)).join(", "),
    }),
  );
  return "";
}
const targetNameOf = (s: GameState, t: TargetRef) =>
  t.kind === "product"
    ? (s.products.find((p) => p.id === t.id)?.name ?? "?")
    : t.kind === "contract"
      ? `Client: ${s.contracts.find((c) => c.id === t.id)?.client ?? "?"}`
      : t.kind;

/** [M120] What leading a department practises: the department's own skills, at 60% of doing the work by hand
 * (deliberate practice, Ericsson et al. 1993: leaders practise judgement, not the craft itself). A CEO practises
 * business and operations, the skills their judgement is built on. */
export function leadPractice(p: Person): Sk {
  const w = p.role === "ceo" ? [0, 0.05, 0.45, 0.5] : roleOf(p.role).w;
  return w.map((x) => x * 0.6) as Sk;
}
/** [M139] The work-record buckets are saved in English and translated where they're shown; listed here so every language file has them. */
export const recLabels = () => [
  tr("Leading the team"),
  tr("Account management"),
  tr("Client delivery"),
  tr("Brand marketing"),
  tr("New business"),
  tr("Bug fixing"),
  tr("Customer support"),
  tr("Running servers"),
  tr("Sales"),
  tr("Marketing"),
  tr("Refactoring"),
  tr("Testing"),
  tr("Design"),
  tr("Feature work"),
  tr("Finance"),
];

// #173. Preview assignments on copies because sharesOf caches project slots and founder hours.
export function migrationStaff(s: GameState, pr: Product) {
  const open = pr.mig?.tasks.filter((t) => t.done < t.total) ?? [];
  const tasks = open.some((t) => t.kind !== "QA") ? open.filter((t) => t.kind !== "QA") : open;
  const teams = s.teams.filter(
    (t) => covers(t, "build") && t.alloc.some((a) => a.share > 0 && a.target.kind === "product" && a.target.id === pr.id),
  );
  const options = s.people.flatMap((p) => {
    if (isCLevel(p)) return [];
    const skills = tasks.filter(
      (t) => (paceOn(p, t.kind) > 0 || (t.db && p.role === "dba")) && (t.db ? (p.db ?? 0) : taskFit(p, t.kind, t.tech)) > 0,
    );
    if (!skills.length) return [];
    const from = teamOf(s, p.id);
    const preview = (team?: Team) =>
      sharesOf(
        { ...s, today: { ...s.today }, teams: team ? [{ ...team, members: team === from ? team.members : [...team.members, p.id] }] : [] },
        p,
      );
    const before = preview(from);
    return teams.flatMap((team) => {
      const after = team === from ? before : preview(team);
      const share = after.find((a) => a.target.kind === "product" && a.target.id === pr.id)?.share ?? 0;
      const mobile = p.role === "mobile" || team.mobileOnly;
      const buckets = productBuckets(pr, p, mobile);
      if (!(mobile ? buckets : dutyBuckets(buckets, team.duties)).some(([k, w]) => k === "M" && w * share > 0.001)) return [];
      return [{ p, skills: mobile ? skills.filter((t) => t.kind === "Mobile") : skills, from, team, before, after }];
    });
  });
  return { tasks, teams, options };
}
