import { CATS } from "./data/categories";
import { TASK_SK, skillMix } from "./data/skills";
import { tr, kept } from "../i18n/core";

import { orgOf } from "./orgs";
import { employerHours } from "./people";
import { mgmtBoost, deptBoost, isCLevel } from "./exec";
import { FROZEN_KEEP } from "./products";
import type { Duty, Activity, GameState, Person, Product, Task, Team, TaskKind, TargetRef } from "./types";
import { peopleById, person, teamOf } from "./core";
import { channels, hungarian } from "./models";
import { roleOf, SIDE } from "./data/people";
import { TECH } from "./data/tech";
import { labor, leadShare, stressMult } from "./people";
import { gearOutput } from "./gear";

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
/** [M69] Weinberg (1992), Quality Software Management: time left for real work when juggling n projects
 * (1: 100%, 2: 80%, 3: 60%, 4: 40%, 5+: 25%). Go-to-market roles pool their queues and lose half as much; ops run one
 * platform (shared tooling, monitoring and one on-call rota) and lose a quarter. */
export const WEINBERG = [1, 1, 0.8, 0.6, 0.4, 0.25];
/** [M119] Each person looks after at most 2 of their team's products or client jobs (Weinberg: 2 projects keep 80%);
 * so a team can take 2 per member. */
export const PER_PERSON = 2;
/** teams that follow every product (support, marketing…) aren't capped: they take whatever you launch */
export const maxProducts = (t: Team) => (allProducts(t) ? Infinity : Math.max(PER_PERSON, PER_PERSON * t.members.length));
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

/** Who is working on a target today (for the UI). */
export function peopleOn(s: GameState, t: TargetRef): { p: Person; a: Activity }[] {
  const k = targetKey(t);
  const out: { p: Person; a: Activity }[] = [];
  for (const p of s.people) for (const a of p.activities) if (a.target && targetKey(a.target) === k) out.push({ p, a });
  return out;
}
/** [#220] The share a new client job gets on a team with fixed percentages (null: it has no setting yet). */
export function nextJobShare(t: Team): number | null {
  if (!t.manual || t.jobShare == null) return null;
  const jobs = t.alloc.filter((a) => a.target.kind === "contract"),
    used = jobs.reduce((x, a) => x + a.share, 0);
  return t.jobShare - used >= 0.05 ? t.jobShare - used : t.jobShare / (jobs.length + 1);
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
export const covers = (t: Team, d: Duty) => !t.duties?.length || t.duties.includes(d);
export const allProducts = (t: Team) =>
  !isBackOffice(t) &&
  (t.scope === "all" || (t.scope == null && !!t.duties?.length && !t.duties.includes("build") && !t.duties.includes("clients")));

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
