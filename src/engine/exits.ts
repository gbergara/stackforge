// [M100] Exit interviews and the retention report. Every departure is recorded: why they went (their worst morale
// factors when they left, known only if someone in HR held an exit interview), pay against their local market,
// tenure, and where they went. Turnover rate = separations in a year ÷ average headcount (the BLS JOLTS
// definition); "regretted" = they were in the top third of their department's output (perfOf).

import { ask } from "./ask";
import { ROLES, TOP_IC, TOP_MGR } from "./data/people";
import type { GameState, Person } from "./types";

export interface ExitRec {
  d: number;
  id: string;
  name: string;
  role: string;
  level: number;
  days: number;
  kind: "resigned" | "poached" | "let go" | "probation" | "contract ended" | "sold";
  to?: string;
  reasons?: { k: string; v: number }[];
  pay: number;
  morale: number;
  regret?: boolean;
  hr?: string;
  /** for finding a replacement (older records lack them): role id, track, team, work mode, office, main technology, monthly salary, whether replaced */
  rid?: string;
  track?: string;
  team?: string;
  mode?: string;
  office?: string;
  tech?: string;
  salary?: number;
  replaced?: boolean /** their skill in the role  */;
  skill?: number;
  /** their record as it was on their last day (career log, pay, skills, technologies), for the former-employee card */
  /** the person as they left, with the name of their team */
  snap?: Person & { team?: string } /** [M107] when you last asked them back; the day they came back */;
  asked?: number;
  back?: number;
  /** [M120] a failed probation: who decided, why, and the numbers they had */ review?: ProbationReview;
}
/** [M120] The evidence behind a probation decision, kept so false positives can be spotted. */
export interface ProbationReview {
  by: string;
  why: string;
  pct?: number;
  peers?: number;
  days: number;
  expected: number;
  work: number;
  roleWork?: number;
  pay: number;
  morale: number;
  skill: number;
}

export interface LeaversPage {
  /** people who left in a year against how many worked for you on average */
  years: { y: number; left: number; quit: number; avg: number; rate: number }[];
  /** those who quit or were hired away: how many said why and what, where they went, and days they stayed on average */
  why: {
    quits: number;
    told: number;
    reasons: { k: string; n: number; avg: number }[];
    to: [string, number][];
    underpaid: number;
    regret: number;
    tenure: number;
  };
  /** people serving their notice, soonest first; then, newest first, which leavers of the last year haven't been replaced */
  soon: ExitRec[];
  open: number[];
}
export const leavers = (s: GameState) => ask<LeaversPage>(s, { q: "leavers" });
/** [M100] Who to replace, for the Hiring panel: people serving their notice (`d` = their last day), then recent leavers. */
export function toReplace(s: GameState): (ExitRec & { soon?: boolean })[] {
  const { soon, open } = leavers(s);
  return [...soon.map((e) => ({ ...e, soon: true })), ...open.map((i) => s.exits![i])];
}
/** The job-form profile to replace someone: same role, level, team, work mode, office and main technology. */
export function replacementOf(e: ExitRec) {
  const rid = e.rid ?? ROLES.find((r) => r.l === e.role)?.id ?? "backend",
    mgr = e.track === "mgr" && e.level >= 3;
  // skill range: about theirs (±10), so the recruiter looks for someone like them
  const sk = e.skill,
    range = sk != null ? { minSk: Math.max(0, sk - 10), maxSk: Math.min(100, sk + 10) } : {};
  return {
    ...range,
    role: rid,
    lvl: Math.max(1, Math.min(e.track === "mgr" ? TOP_MGR : TOP_IC, e.level || 1)),
    mgr,
    team: e.team,
    remote: e.mode ?? "hybrid",
    office: e.office,
    lang: e.tech,
    sal: e.salary,
    who: e.name,
    replaces: `${e.id}@${e.d}`,
  };
}

/** [M107] The chance a former employee says yes if you ask them back (dzygar/game/src/visits.rs), or nothing when they
 * can't come back. */
export const returnOdds = (s: GameState, e: ExitRec): number | undefined =>
  ask<Record<string, number>>(s, { q: "returns" })[`${e.id}@${e.d}`];
