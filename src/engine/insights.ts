// What the company needs right now: each alert names the cause and the fix. Dzygar works them out from the same numbers
// the game runs on (dzygar/game/src/alerts.rs).
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState } from "./types";

export interface Insight {
  level: "bad" | "warn" | "tip";
  title: FeedMessage;
  text: FeedMessage;
  /** the screen that fixes it */
  go: string;
  /** what stays the same from day to day: its title in English, without the numbers */
  key: string;
  /** you haven't seen it, or it came back or got worse since */
  fresh: boolean;
}
export const insights = (s: GameState) => ask<Insight[]>(s, { q: "alerts" });
/** Days until an alert you have seen comes back (`SEEN_FOR` in alerts.rs). */
export const ACK_DAYS = 30;
