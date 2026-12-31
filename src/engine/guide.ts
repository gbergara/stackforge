import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { GameState } from "./types";

export type Goal = "computer" | "learn" | "gig" | "register" | "product" | "hire";
export interface GuideState {
  hidden?: boolean;
  skipped?: Goal[];
}
interface Step {
  id: Goal;
  title: FeedMessage;
  detail: FeedMessage;
  button: FeedMessage;
  screen: string;
  tab: string | null;
}
/** The first-hour guide: how many goals are done, and the next one that isn't done or skipped. */
export const firstSteps = (s: GameState) =>
  ask<{ total: number; completed: number; next: Step | null; hidden: boolean }>(s, { q: "firstSteps" });
