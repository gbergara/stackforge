// [#352] How the quarter's plan hangs together: which goals answer which of the advisor's findings, what fits the focus
// and the money, and whether the live goals are on pace. Used by the executive meeting, the CEO and the Leadership screen.
import type { GameState } from "./types";
import { EXEC_PICK_MAX, scoreOf, type Okr, type OkrKind, type Strategy } from "./exec";
import { AREA_SEAT, type AdvisorFinding, type AdvisorReport } from "./advisor";
import { seenReport } from "./strategist";
import { dateOf, daysBetween } from "./core";
import { runway, SAFE_MONTHS } from "./runway";

/** What answers a finding: goal kinds by the start of the finding's id. Findings that aren't here are fixed step by
 * step, by the advisor's own goal. */
const ANSWERS: [string, OkrKind[]][] = [
  ["runway", ["runway", "profit", "raise"]],
  ["no-income", ["rev", "mrr", "clientRev", "launch"]],
  ["one-off-cliff", ["rev", "mrr"]],
  ["organic-stall", ["rev", "mrr", "users", "enter"]],
  ["cash-not-constraint", ["enter", "acquire"]],
  ["portfolio-ceiling", ["enter"]],
  ["no-new-product", ["enter", "launch"]],
  ["no-marketing", ["users"]],
  ["thin-growth", ["users"]],
  ["bugs-", ["bugs"]],
  ["servers-unwatched", ["cover"]],
  ["weak-security", ["security"]],
  ["build-overcapacity", ["enter"]],
  ["retention-risk", ["morale", "pay"]],
];
/** Does this goal work on that finding? */
export function goalSolves(o: Okr, finding: string, r: AdvisorReport): boolean {
  if (o.kind === "advisor") {
    const acts = new Set(r.actions.filter((a) => a.solves === finding).map((a) => `advisor:${a.id}`));
    return (o.steps ?? []).some((st) => acts.has(st.key));
  }
  const rule = ANSWERS.find(([k]) => (k.endsWith("-") ? finding.startsWith(k) : finding === k));
  if (!rule?.[1].includes(o.kind)) return false;
  return !rule[0].endsWith("-") || o.pid === finding.slice(rule[0].length); // a product's bugs need a goal on that product
}
/** Problems a plan should deal with: strengths and side notes don't count. */
export const problems = (r: AdvisorReport) => r.findings.filter((f) => f.severity === "critical" || f.severity === "warn");
/** The problems a set of goals works on, and the ones it leaves alone. */
export function planCoverage(goals: Okr[], r: AdvisorReport): { f: AdvisorFinding; by: Okr | null }[] {
  return problems(r).map((f) => ({ f, by: goals.find((o) => goalSolves(o, f.id, r)) ?? null }));
}

const SPENDS: OkrKind[] = ["heads", "desks", "acquire", "enter", "pms", "pay", "legalCov"];
/** A goal that costs money the company doesn't have: it adds spending with less than six months of runway. */
export const cantAfford = (s: GameState, o: Okr) => SPENDS.includes(o.kind) && runway(s) < SAFE_MONTHS;

/** Goals a quarter should carry: up to five; three when money is short or the last two plans didn't get done. */
export function planSize(s: GameState): number {
  const last = s.exec?.hist.slice(0, 2) ?? [],
    weak = last.length === 2 && (last[0].avg + last[1].avg) / 2 < 0.55;
  return weak || runway(s) < SAFE_MONTHS ? 3 : EXEC_PICK_MAX;
}
const TWINS: Partial<Record<OkrKind, OkrKind>> = { mrr: "rev", runway: "profit" }; // two readings of the same aim
const twin = (k: OkrKind) => TWINS[k] ?? k;

/** The plan to propose. Each goal is worth the problems it works on, how well it fits the focus, and giving its owner a
 * say; what another chosen goal already covers counts once. Goals are taken one by one, the most valuable first
 * (greedy maximum coverage: Nemhauser, Wolsey & Fisher 1978), and the plan stops when nothing left is worth a place. */
export function recommended(s: GameState, props: Okr[], st: Strategy | undefined = s.exec?.strategy, r = seenReport(s)): Okr[] {
  const list = problems(r),
    fit = new Map<string, number>();
  st?.kinds.forEach((k, i) => {
    fit.set(twin(k), Math.max(fit.get(twin(k)) ?? 0, i ? 1 : 2));
  });
  const pool = props
    .filter((o) => !cantAfford(s, o))
    .map((o) => {
      const worth = new Map<string, number>([[`say:${o.who}`, 1]]);
      if (fit.has(twin(o.kind))) worth.set(`fit:${twin(o.kind)}`, fit.get(twin(o.kind))!);
      for (const f of list) if (goalSolves(o, f.id, r)) worth.set(f.id, f.severity === "critical" ? 3 : 1);
      return { o, worth };
    });
  const out: Okr[] = [],
    have = new Set<string>(),
    gain = (x: (typeof pool)[number]) => [...x.worth].reduce((a, [k, v]) => a + (have.has(k) ? 0 : v), 0);
  while (out.length < planSize(s) && pool.length) {
    const best = pool.reduce((a, x) => (gain(x) > gain(a) ? x : a));
    if (gain(best) < 1 && out.length) break;
    out.push(best.o);
    for (const k of best.worth.keys()) have.add(k);
    pool.splice(pool.indexOf(best), 1);
  }
  return out;
}

/** Whether a live goal is on pace. 70% is a good score for a stretch goal, so on pace is 70% × the share of the quarter
 * that has gone by. */
export function goalPace(s: GameState, o: Okr): { score: number; due: number; daysLeft: number; k: "done" | "early" | "ok" | "behind" } {
  const d = dateOf(s),
    end = new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3 + 3, 1),
    daysLeft = Math.max(0, daysBetween(d, end)),
    start = o.start ?? s.exec?.day ?? s.day,
    gone = (s.day - start) / Math.max(1, s.day - start + daysLeft),
    score = scoreOf(s, o),
    due = 0.7 * gone;
  return { score, due, daysLeft, k: score >= 0.7 ? "done" : gone < 0.15 ? "early" : score >= due ? "ok" : "behind" };
}

const VOICE: [string, string][] = [
  ["no-marketing", "marketing"],
  ["thin-growth", "marketing"],
  ["low-price-", "marketing"],
  ["ad-rate-", "marketing"],
  ["overdue-invoices", "finance"],
  ["client-work-return", "sales"],
  ["weak-security", "security"],
  ["execution", "exec"],
  ["management-delegation", "exec"],
];
/** The seat that speaks up about a finding. */
export const findingSeat = (f: AdvisorFinding) =>
  VOICE.find(([k]) => (k.endsWith("-") ? f.id.startsWith(k) : f.id === k))?.[1] ?? AREA_SEAT[f.area];
/** Each seat's most pressing finding. */
export function seatWorries(r: AdvisorReport): Map<string, AdvisorFinding> {
  const m = new Map<string, AdvisorFinding>();
  for (const f of problems(r)) if (!m.has(findingSeat(f))) m.set(findingSeat(f), f);
  return m;
}
