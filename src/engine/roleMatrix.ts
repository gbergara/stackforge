// [#132] What each role can do, at what pace, and what limits it: generated from the engine's own tables (ROLES, SIDE,
// the starting-skill functions, rolePay) so the Roles diagram can't drift from the code. No formula of its own.
import { ROLES, SIDE, rolesIn, type Role } from "./data/people";
import { dbStart, relStart, secStart } from "./people";
import { rolePay } from "./wages";
import type { TaskKind } from "./types";

export const MATRIX_TASKS: TaskKind[] = ["Backend", "Frontend", "Mobile", "Design", "QA", "Bugfix", "Refactor", "Ops", "Run"];
/** work paced by a skill of its own: reliability (SRE), security, database */
export const MATRIX_SPEC = ["Reliability", "Security", "Database"] as const;
/** work that is a role's own job outside delivery tasks, by discipline */
export const MATRIX_OWN: [string, string[]][] = [
  ["Support", ["support"]],
  ["Sales", ["sales"]],
  ["Marketing", ["marketing"]],
  ["Product", ["product"]],
  ["Back office", ["finance", "people", "legal"]],
  ["Leadership", ["exec"]],
];
/** the smallest fit that takes a task: 4 for one's own work, 1 for side work (work.ts runTasks) */
export const MIN_FIT = { own: 4, side: 1 };
/** how a role does a kind of task: its own work (full pace), side work (a share of the pace), an orphan task
 * (engineers only, at half pace, when nobody hired for it is there) or not at all */
export type Cell = { pace: number; how: "own" | "side" | "orphan" | "skill" | "share" | "idle" | "none"; skill?: number };
export interface MatrixRow {
  id: string;
  l: string;
  d: string;
  from?: number;
  pay: number;
  tasks: Record<string, Cell>;
  /** skill-paced work (Reliability, Security, Database) and own-work columns */
  more: Record<string, Cell>;
  /** starting specialist skills at level 2 (Regular) with typical skills for the role, and the pace they give
   * relative to a specialist: rate ∝ 0.3 + skill/100 */
  spec: { rel: number; sec: number; db: number };
}
const typical = (r: Role) => r.w.map((w) => Math.round(30 + 40 * w)); // a Regular's skills: 30 + 40 × the role's weight
/** roles that keep a product running when there's nothing to build (work.ts productBuckets: engineers, QA, design) */
const IDLE_HELPERS = ["eng", "qa", "design"];
export function cellFor(r: Role, k: TaskKind): Cell {
  if (r.id === "founder" || r.tasks.includes(k)) return { pace: 1, how: "own" };
  // keeping it running: anyone who can do Ops work, when you give them a share of operations (at their own fit); the
  // rest of the engineers, QA and designers only when they have nothing to build
  if (k === "Run") {
    if (r.tasks.includes("Ops") || SIDE[r.id]?.Ops) return { pace: 1, how: "share" };
    if (IDLE_HELPERS.includes(r.d)) return { pace: 1, how: "idle" };
  }
  const side = SIDE[r.id]?.[k];
  if (side) return { pace: side, how: "side" };
  if (r.d === "eng") return { pace: 0.5, how: "orphan" };
  return { pace: 0, how: "none" };
}
export function roleMatrix(y: number): MatrixRow[] {
  return rolesIn(
    ROLES.filter((r) => r.id !== "founder"),
    y,
  ).map((r) => {
    const sk = typical(r);
    return {
      id: r.id,
      l: r.l,
      d: r.d,
      from: r.from,
      pay: rolePay(r.id, y),
      tasks: Object.fromEntries(MATRIX_TASKS.map((k) => [k, cellFor(r, k)])),
      more: Object.fromEntries([
        ...MATRIX_SPEC.map((k, i) => {
          const v = [relStart(r.id, 2, sk[2]), secStart(r.id, 2, sk[0], sk[2]), dbStart(r.id, 2, sk[0], sk[2])][i];
          const mine =
            (i === 0 && r.id === "sre") || (i === 1 && r.d === "security") || (i === 2 && r.id === "dba") || (i === 0 && r.d === "ops");
          const pace = v ? specPace(v) * (i === 2 && r.id !== "dba" ? 0.5 : 1) : 0;
          return [k, { pace, how: v ? (mine ? "own" : "skill") : "none", skill: v } as Cell];
        }),
        ...MATRIX_OWN.map(([k, ds]) => {
          if (ds.includes(r.d)) return [k, { pace: 1, how: "own" } as Cell];
          // nothing to build: engineers, QA and designers answer tickets; designers also help marketing
          const idle = (k === "Support" && IDLE_HELPERS.includes(r.d)) || (k === "Marketing" && r.d === "design");
          return [k, (idle ? { pace: 1, how: "idle" } : { pace: 0, how: "none" }) as Cell];
        }),
      ]),
      spec: { rel: relStart(r.id, 2, sk[2]), sec: secStart(r.id, 2, sk[0], sk[2]), db: dbStart(r.id, 2, sk[0], sk[2]) },
    };
  });
}
/** pace of skill-paced work (SRE, security, database) relative to a skill of 100 */
export const specPace = (skill: number) => (0.3 + skill / 100) / 1.3;
