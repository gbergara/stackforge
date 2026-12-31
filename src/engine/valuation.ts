// [M99] What a property is worth today, on Dzygar (dzygar/game/src/property.rs, homes.rs): the market price of its size and
// area, and what changes it.
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import type { GameState } from "./types";

export interface Estimate {
  value: number;
  base: number;
  parts: { l: FeedMessage; f: number; why: FeedMessage }[];
}
/** One of the homes you let, or your own. */
export const homeWorth = (s: GameState, id?: string) => ask<Estimate | null>(s, { q: "homeWorth", id });
