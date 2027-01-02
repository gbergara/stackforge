// [#415] The all-hands held live: what the screens ask about it. Dzygar plays it (dzygar/game/src/meeting.rs).
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState, StaffNews, StaffWinner } from "./types";

export interface MeetingPlan {
  /** the quarter it's about */
  quarter: string;
  /** why it can't be held */
  why: FeedMessage | null;
  n: number;
  /** coffee, pizza or a party: what each costs */
  food: { cost: number; why: FeedMessage | null }[];
  /** the news you'd rather not tell */
  news: StaffNews | null;
  /** who would go up on stage: the medals, or people who never get one */
  top: StaffWinner[];
  quiet: StaffWinner[];
  /** what dinner for everybody would cost at the end */
  dinner: number;
  /** how much they trust you as they come in, out of 100 */
  trust: number;
}
export const meetingPlan = (s: GameState) => ask<MeetingPlan>(s, { q: "meeting" });
/** Promises made at an all-hands: the ones to keep, and how the last ones ended. Newest first. */
export const promises = (s: GameState) => ask<{ id: string; said: FeedMessage; due: number; kept: boolean | null }[]>(s, { q: "promises" });
