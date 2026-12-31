// The job market on Dzygar (dzygar/game/src/job_market.rs, payreview.rs): what jobs pay where, raises, and hiring.
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { GameState, JobPost } from "./types";

/** today's pay times this (or an amount), and the range it stays in four times in five */
export interface Outlook {
  mid: number;
  lo: number;
  hi: number;
}
export interface Heat {
  l: FeedMessage;
  k: "bad" | "warn" | "good" | "";
}
interface Place {
  cc: string;
  /** a year from now */
  next: Outlook;
  heat: Heat;
}
/** Someone's pay in the range their job pays. */
export interface Paid {
  id: string;
  med: number;
  /** share of the market they earn more than, from 0 to 1 */
  pc: number;
  /** 10th, 25th, 50th, 75th and 90th percentiles */
  band: [number, number, number, number, number];
  /** the raise that takes them to the median, in percent */
  need: number;
}
/** Everyone's pay against the market, and where the markets they work in are heading. */
export const pay = (s: GameState) => ask<{ rows: Paid[]; places: Place[] }>(s, { q: "pay" });

interface Range {
  median: number;
  p25: number;
  p75: number;
}
export interface Markets {
  countries: (Place & Range & { ago: number | null })[];
  /** every role in the first country shown */
  roles: (Range & { role: string })[];
  days: number[];
  /** the countries shown: the days above, and month by month for a year ahead */
  lines: { cc: string; past: number[]; next: Outlook[] }[];
}
export const markets = (s: GameState, role: string, level: number, from: number, shown: string[]) =>
  ask<Markets>(s, { q: "markets", role, level, from, shown });

export interface HireCost {
  cc: string;
  pay: number;
  /** the employer's social security, as a part of the pay */
  ss: number;
  total: number;
  how: FeedMessage;
  heat: Heat;
}
/** A month of someone new in every country, the cheapest first. */
export const hireCosts = (s: GameState, role: string, level: number) => ask<HireCost[]>(s, { q: "hireCosts", role, level });

/** The rows and columns of the merit matrix (WorldatWork practice), as the plan's grid has them. */
export const MERIT = {
  perf: ["Low", "Solid", "Strong", "Top"],
  comp: ["Under P25", "P25–P50", "P50–P75", "Over P75"],
};
export interface RaisePlan {
  /** the budget that keeps up with the market, in percent */
  suggested: number;
  payroll: number;
  cost: number;
  scale: number;
  across: number;
  grid: number[][];
  rows: { id: string; med: number; pc: number; perf: number; comp: number; red: boolean; pct: number; to: number; toPc: number }[];
}
/** The raises a yearly budget suggests, with your changes to some of them. */
export const raises = (s: GameState, budget: number, edits: Record<string, number> = {}) =>
  ask<RaisePlan>(s, { q: "raises", budget, edits });
/** What someone would earn after a raise. */
export const raiseTo = (s: GameState, id: string, pct: number) => ask<number>(s, { q: "raise", id, pct });

type Draft = Pick<JobPost, "lvl" | "remote"> & Partial<Pick<JobPost, "from" | "office" | "mgr">> & { role: string };
/** What a job post would pay at the market's median, the country it hires in and the skill it asks for. */
export const terms = (s: GameState, { role, lvl, remote, from, office, mgr }: Draft) =>
  ask<{ pay: number; cc: string; bar: number }>(s, { q: "terms", role, lvl, remote, from, office, mgr });
/** Whether you can hire (or why not), who decides on each post that isn't yours to decide, and how many write to you a weekday. */
export const hiring = (s: GameState) =>
  ask<{ onsite: FeedMessage | null; remote: FeedMessage | null; deciders: Record<string, string>; letters: [number, number] }>(s, {
    q: "hiring",
  });
/** What someone who applied or wrote to you says about working one way, for a salary or for what they ask. */
export const candidate = (s: GameState, id: string, mode: JobPost["remote"], salary?: number) =>
  ask<{ cc: string; ask: number; said: boolean; odds: number; permit: FeedMessage | null }>(s, { q: "candidate", id, mode, salary });

/** What a role earns against a back-end developer in a year. */
export const rolePay = (s: GameState, role: string, year: number) =>
  ask<[string, number][]>(s, { q: "rolePays", year }).find(([r]) => r === role)?.[1] ?? 1;
/** What someone's job paid on some days, at the level they had. */
export const pastPay = (s: GameState, id: string, at: [day: number, level: number][]) => ask<number[]>(s, { q: "pastPay", id, at });
/** Pay in a country today against Spain in 2024. */
export const payLevel = (s: GameState, cc: string) => ask<number>(s, { q: "payLevel", cc });
/** Pay in a city against where you live. */
export const cityPay = (s: GameState, city: string) => ask<number>(s, { q: "cityPay", city });
