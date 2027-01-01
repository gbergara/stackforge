// [#132] What each role can do, at what pace, and what limits it, by the rules that hand out the work
// (dzygar/game/src/role_page.rs).
import { ask } from "./ask";
import { roleOf } from "./data/people";
import type { GameState, RoleId, TaskKind } from "./types";

export const MATRIX_TASKS: TaskKind[] = ["Backend", "Frontend", "Mobile", "Design", "QA", "Bugfix", "Refactor", "Ops", "Run"];
/** work paced by a skill of its own: reliability (SRE), security, database */
export const MATRIX_SPEC = ["Reliability", "Security", "Database"] as const;
/** work that is a role's own job outside delivery tasks */
export const MATRIX_OWN = ["Support", "Sales", "Marketing", "Product", "Back office", "Leadership"] as const;
/** how a role does a kind of task: its own work (full pace), side work (a share of the pace), an orphan task
 * (engineers only, at half pace, when nobody hired for it is there) or not at all */
export type Cell = { pace: number; how: "own" | "side" | "orphan" | "skill" | "share" | "idle" | "none"; skill?: number };
interface Row {
  id: RoleId;
  /** pay against a developer's */
  pay: number;
  tasks: Record<string, Cell>;
  /** skill-paced work and work outside delivery */
  more: Record<string, Cell>;
}
export const rolePage = (s: GameState) =>
  ask<{
    rows: Row[];
    /** the smallest fit that takes a task */
    fits: [own: number, side: number];
    /** part of the day each level of management spends leading */
    leading: number[];
    /** output a team of 8 loses to coordination: alone, and with a lead whose leadership is 70 */
    lost: [alone: number, led: number];
  }>(s, { q: "roleMap" });
export const roleMatrix = (s: GameState) =>
  rolePage(s).rows.map((r) => {
    const { l, d, from } = roleOf(r.id);
    return { ...r, l, d, from };
  });
export type MatrixRow = ReturnType<typeof roleMatrix>[number];
