// [M93] The yearly budget: Dzygar drafts it, tracks it and revises it (dzygar/game/src/budget.rs). Here, what the page
// shows and the names of its lines.
import { ask } from "./ask";
import { say, type FeedMessage } from "../i18n/messages";
import { teamMsg } from "./teamNames";
import { tr } from "../i18n/core";
import { year } from "./core";
import type { GameState } from "./types";

/** A line of the budget, in euros a month. */
export interface BudgetLine {
  k: string;
  budget: number;
  /** spent in the last closed month, so far this month, and in the year's closed months */
  last: number;
  now: number;
  year: number;
  /** a team's room for new pay, or what's left of the month */
  left: number;
  note: FeedMessage;
}
export interface BudgetPage {
  /** the best accountant, their skill from 0 to 1, how they work it out and how far off they usually are */
  who: string;
  skill: number;
  method: "copied" | "average" | "plan";
  how: FeedMessage;
  error: number;
  draft: { lines: Record<string, number>; who: string } | null;
  lines: BudgetLine[];
  /** each closed month of the year, all lines together */
  months: number[];
  /** equipment to buy this year: kits for the hires, and slow machines to replace */
  /** who could run it for you */
  lead: string | null;
  kits: { hires: number; kit: number; old: number; pc: number; total: number };
}
/** Null without anyone in finance. */
export const budgetPage = (s: GameState) => ask<BudgetPage | null>(s, { q: "budget" });
export const lineOf = (page: BudgetPage | null, k: string) => page?.lines.find((l) => l.k === k);

export function lineLabel(s: GameState, k: string): string {
  if (k === "unassigned") return tr("No team · salaries");
  if (k === "leadership") return tr("Leadership (C-levels) · salaries");
  if (!k.startsWith("team:")) return tr(k);
  const t = s.teams.find((t) => "team:" + t.id === k);
  return tr("{{v0}} · salaries", { v0: t ? say(teamMsg(t)) : tr("Old team") });
}
export const budgetTotal = (b: { lines: Record<string, number> }) => Object.values(b.lines).reduce((a, v) => a + v, 0);
/** This year's budget, if you set one. */
export const budgetNow = (s: GameState) => (s.budget && s.budget.y === year(s) ? s.budget : null);
