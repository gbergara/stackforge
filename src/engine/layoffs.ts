// [#355] Staff cuts: a plan with its real price. Who goes, what the law asks for, how much longer the money lasts, and
// what it does to the people who stay. Dzygar works it out (dzygar/game/src/layoffs.rs); you decide.
import { ask } from "./ask";
import type { GameState } from "./types";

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
export interface LayoffPlan {
  /** who put it together: finance or the CEO, if you have them */
  by: string | null;
  /** everyone who could go, from the least costly to lose; `only`: nobody else does their job */
  order: { id: string; saves: number; cost: number; only: boolean }[];
  ids: string[];
  /** saved a month by the people, and by cuts that cost nobody their job */
  saves: number;
  other: number;
  /** paid once */
  cost: number;
  /** months the money lasts, before and after; null: it doesn't run out */
  now: number | null;
  after: number | null;
  /** morale points everyone who stays loses */
  hit: number;
  /** more people expected to quit within six months */
  quits: number;
  /** what those who stay get done, against today (1 = the same) */
  output: number;
  /** the consultation the law asks for first */
  rule: { cc: string; n: number; staff: number; days: number } | null;
}
/** A plan for the people chosen, or for those it would suggest itself. */
export const layoffPlan = (s: GameState, ids?: string[], care = false) => ask<LayoffPlan>(s, { q: "cutPlan", ids, care });
/** Whether to talk about cuts, what past ones do to morale, and the points back if announced ones are called off. */
export const cutsDue = (s: GameState) => ask<{ due: boolean; mood: number; back: number }>(s, { q: "cutsDue" });
