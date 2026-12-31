// [M120] The quarterly all-hands: what happened in a quarter, with the numbers against the quarter before. Dzygar tells
// it (dzygar/game/src/quarter.rs), for the page and the quarterly mail. The current quarter is shown "so far".
import type { FeedMessage, FeedText } from "../i18n/messages";
import { ask } from "./ask";
import type { MaRationale } from "./maHistory";
import type { GameState } from "./types";

export interface QReport {
  q: string;
  from: number;
  to: number;
  live: boolean;
  rev: number;
  cost: number;
  profit: number;
  monthly: { l: string; rev: number; cost: number }[];
  mrrStart: number;
  mrrEnd: number;
  users: number;
  usersStart: number;
  headsStart: number;
  headsEnd: number;
  hires: { id: string; name: string; day: number }[];
  promos: { id: string; name: string; to: string; day: number }[];
  leavers: { id: string; kind: string }[];
  launches: { name: string; what: "launched" | "beta" | "started" | "acquired"; day: number }[];
  shipped: { product: string; feature: string; day: number }[];
  gigs: { n: number; pay: number; late: number; biggest?: { client: string; pay: number } };
  rounds: { l: string; inv: number; pre: number; by: string; day: number }[];
  /** offices taken, bought, given up or sold, and subsidiaries registered, in the quarter */
  places: { what: "leased" | "bought" | "cowork" | "closed" | "sold" | "entity"; name: string; city?: string; cc?: string; day: number }[];
  /** [#264] company size-stage transitions in the quarter */
  stageTransitions: {
    day: number;
    from: number;
    to: number;
    heads: number;
    rev: number;
    users: number;
    mrr: number;
    countries: number;
    value: number;
    rank: number;
  }[];
  /** [#276] acquisitions, mergers, sales and closures in the quarter */
  acquisitions: {
    key: string;
    name: string;
    cc?: string;
    city?: string;
    founded?: number;
    what?: string;
    price?: number;
    heads?: number;
    products: string[];
    day: number;
    kind: "bought" | "merged" | "sold" | "closed";
    rationale?: MaRationale;
    teamName?: string;
  }[];
  rankStart?: number;
  rankEnd?: number;
  okrAvg?: number;
}

/** One of the leadership's goals: live, or as it ended. */
export interface GoalLine {
  title: FeedText;
  kind: string;
  whoId: string;
  /** null once they have left */
  who: string | null;
  seat: string;
  pct: number;
  base: number;
  now: number;
  target: number;
  /** done, of how many */
  steps: [number, number];
  done: boolean;
  /** what the number counts, when it isn't obvious */
  note: FeedMessage | null;
}
/** A word from a chief about their part of the quarter. */
export interface ExecNote {
  d: string;
  seat: string;
  who: string | null;
  you: boolean;
  lines: FeedMessage[];
}
export interface AllHandsPage {
  report: QReport;
  prev: QReport | null;
  /** the most important first */
  headlines: FeedMessage[];
  goals: { goals: GoalLine[]; avg: number | null; strategy: FeedText | null; why: FeedText | null; misread: FeedText | null };
  notes: ExecNote[];
  /** the best three of each organization: so far, or the medals the quarter closed with */
  stars: QStar[];
}
/** Quarters with any history, newest first (the current one included). */
export const quarters = (s: GameState) => ask<string[]>(s, { q: "quarters" });
export const allHands = (s: GameState, quarter: string) => ask<AllHandsPage>(s, { q: "allHands", quarter });

export interface QStar {
  id: string;
  name: string;
  role: string;
  group: string;
  pct: number;
  peers: number;
  why: string;
}
/** Medals rank people within their organization (top 3 each): the same words on the all-hands page and in the person's
 * history. The percentage (against their own department, company-wide) is the detail behind it. */
export const MEDAL = ["🥇", "🥈", "🥉"];
export const medalLabel = (i: number, group: string) => `Top ${i + 1} in ${group}`;
export const topPct = (x: QStar) => Math.max(1, Math.round((1 - x.pct) * 100));
