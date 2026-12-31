// [#352] How the quarter's plan hangs together: which goals work on the advisor's findings, what the company can pay
// for and whether the live goals are on pace. Dzygar works it out (dzygar/game/src/planning.rs).
import { advisor, type AdvisorFinding } from "./advisor";
import { goalNow, type Okr, progress } from "./exec";
import type { GameState } from "./types";

/** Problems a plan should deal with: strengths and side notes don't count. */
export const problems = (s: GameState) => advisor(s).report.findings.filter((f) => f.severity === "critical" || f.severity === "warn");
/** The problems a goal works on. */
export const solvedBy = (s: GameState, o: Okr) => {
  const ids = goalNow(s, o).solves;
  return problems(s).filter((f) => ids.includes(f.id));
};
/** Each problem, and which of these goals works on it. */
export const planCoverage = (s: GameState, goals: Okr[]) =>
  problems(s).map((f) => ({ f, by: goals.find((o) => goalNow(s, o).solves.includes(f.id)) ?? null }));
/** A goal that costs money the company doesn't have. */
export const cantAfford = (s: GameState, o: Okr) => goalNow(s, o).tooDear;
/** Goals a quarter should carry today. */
export const planSize = (s: GameState) => progress(s).size;
/** Whether a live goal is on pace, and the grade it should have by now. */
export const goalPace = (s: GameState, o: Okr) => ({ score: goalNow(s, o).score, ...goalNow(s, o).pace });
/** Each seat's most pressing finding. */
export const seatWorries = (s: GameState) =>
  new Map<string, AdvisorFinding>(progress(s).worries.map(([seat, id]) => [seat, problems(s).find((f) => f.id === id)!]));
