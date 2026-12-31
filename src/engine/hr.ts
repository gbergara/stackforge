// What People, Finance and Legal do for the whole company: who may leave, who does best, recruiting and what each
// department can take on. Dzygar works it out (dzygar/game/src/people_page.rs, hr.rs).
import { ask } from "./ask";
import type { Action } from "./actions";
import { person } from "./core";
import type { FeedMessage } from "../i18n/messages";
import type { GameState } from "./types";

/** Something that would keep someone: an action, or a place to go. */
export interface Fix {
  kind: "raise" | "promote" | "hybrid" | "perks" | "card";
  l: FeedMessage;
  act: Action | null;
}
/** The percentage of a raise that would fix it. */
export const raiseIn = (fixes: Fix[]) => {
  const act = fixes.find((f) => f.kind === "raise")?.act;
  return act?.t === "raise" ? act.pct : undefined;
};
/** [M120] The retention report. */
export interface Care {
  /** the head of People, who signs it */
  by: string | null;
  items: { id: string; risk: number; why: FeedMessage[]; fixes: Fix[] }[];
  /** how many are expected to leave in a year, and what replacing them would cost */
  leavers: number;
  cost: number;
  morale: number;
}
export const peopleCare = (s: GameState) => {
  const all = ask<Care>(s, { q: "care" });
  return { ...all, items: all.items.map((x) => ({ ...x, p: person(s, x.id)! })) };
};

/** [M120] Someone in the top fifth of their department by work done per day. */
export interface Star {
  id: string;
  pct: number;
  peers: number;
  /** pay against the market */
  pay: number;
  risk: number;
  promo: boolean;
  why: FeedMessage;
  /** what would lose them, and what fixes it */
  flags: FeedMessage[];
  fixes: Fix[];
}
export const topPerformers = (s: GameState) => ask<Star[]>(s, { q: "stars" }).map((x) => ({ ...x, p: person(s, x.id)! }));

interface Desk {
  /** in good full-timers */
  cap: number;
  /** skill of the best of them, from 0 to 1, and their first name */
  best: number;
  who: string;
}
export interface BackOffice {
  people: Desk;
  finance: Desk;
  legal: Desk;
  recruiting: {
    openings: number;
    recruiters: number;
    /** share of the open posts they can run, from 0 to 1 */
    coverage: number;
    /** they are falling behind */
    short: boolean;
    /** who would take a new post, and who runs each open one */
    next: string | null;
    posts: [id: string, who: string | null][];
  };
  /** share of the staff HR can look after, and what it leaves of the chance of quitting */
  hr: number;
  keeps: number;
  /** how much of the legal work is covered, and how well, from 0 to 1 */
  cover: number;
  /** how far off finance is about a price */
  error: number;
  /** who leads People and Finance */
  leads: [people: string | null, finance: string | null];
}
export const backOffice = (s: GameState) => ask<BackOffice>(s, { q: "backOffice" });
/** [M92] The rent finance would ask for an office; null without anyone in finance. */
export const asking = (s: GameState, id: string) => ask<{ ask: number; who: string } | null>(s, { q: "asking", id });
