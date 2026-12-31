// [M106] Reliability, as the screens show it: uptime, outages, error budgets, on-call, SRE and security work. The rules,
// with their sources, are in dzygar/game/src/reliability.rs and on the Engine screen.
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState, Product } from "./types";

export interface Incident {
  d: number;
  h: number;
  users: number;
  cause: string;
  credit?: number;
  /** [#36] outside working hours: who was woken up */
  night?: string;
}
/** the promises on uptime a product can make; the first is none */
export const SLOS = [0, 0.99, 0.995, 0.999, 0.9995] as const;
export const sloL = (v: number) => (v ? `${+(v * 100).toFixed(2)}%` : "none");
export const fmtH = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${+h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
/** Google SRE (Beyer et al. 2016, ch. 11): one-week shifts, at most a quarter of the time on call, so a single-site rota
 *  needs at least eight people; with fewer, each is on call more often. */
export const ROTA_MIN = 8;

export interface Reliability {
  id: string;
  /** the uptime it promises, 0 for none */
  promise: number;
  /** uptime in the last 30 days and 12 months (0–1), and hours down in the year */
  month: number;
  year: number;
  down: number;
  /** hours a month it may be down and still keep its promise */
  budget: { hours: number; used: number; left: number } | null;
  /** days between outages */
  between: number | null;
  /** typical hours to restore it now */
  restore: number;
  /** outages expected a month, where it is and on each host */
  risk: number;
  hosts: [string, number][];
  /** effort from operations, what it needs, and how much of it that covers (0–1) */
  effort: number;
  needed: number;
  cover: number;
  /** why it needs more people on operations */
  need: FeedMessage | null;
  /** [#129] reliability work against what it needs (0–1), and the share of releases that cause trouble */
  sre: number;
  fails: number;
  /** who is on call, by id, and their pages at night in 30 days */
  rota: string[];
  nights: [string, number][];
  /** [#130] security work against what it needs (0–1), and days to find and contain a breach */
  security: number;
  contain: number;
}
const reports = (s: GameState) => ask<Reliability[]>(s, { q: "reliability" });
export const reliability = (s: GameState, p: Product) => reports(s).find((r) => r.id === p.id)!;
/** The product out in the world with the least of something, from 0 to 1; 1 with none. */
export const lowest = (s: GameState, what: "cover" | "security") =>
  Math.min(1, ...reports(s).flatMap((r, i) => (s.products[i].stage === "dev" ? [] : r[what])));
