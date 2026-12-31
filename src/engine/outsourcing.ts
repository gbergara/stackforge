// [#266] Outsourcing subsidiaries: real teams and people delivering client work through a separate company. What the
// screens show of them comes from Dzygar (group.ts).
import type { GameState } from "./types";
import type { Sub } from "./acquisitions";

export type OutsourceSub = Sub & { kind: "outsourcing" };
export const isOutsourcingSub = (x: Sub): x is OutsourceSub => x.kind === "outsourcing";
export const outsourcingSubs = (s: GameState) => (s.subs ?? []).filter(isOutsourcingSub);
/** Suggested legal name for the spun-out arm: the parent company + the team name, trimmed to the name limit. */
export const defaultOutsourcingName = (s: GameState, teamName: string) => `${s.company?.name ?? teamName} ${teamName}`.trim().slice(0, 40);
/** Extra group headcount from acquired subsidiaries; outsourcing teams are already in s.people. */
export const groupSubHeads = (s: GameState) => (s.subs ?? []).reduce((a, x) => a + (isOutsourcingSub(x) ? 0 : x.heads), 0);
