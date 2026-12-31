// [M81] What letting someone go costs by the labour law of a country. Dzygar holds the laws
// (dzygar/game/src/severance.rs).
import { ask } from "./ask";
import { say, type FeedMessage } from "../i18n/messages";
import { fmt$ } from "./core";
import type { GameState } from "./types";

export interface Severance {
  amt: number;
  law: FeedMessage;
  parts: [what: FeedMessage, amount: number][];
}
/** For someone on a salary in a country, after some years there. */
export const severance = (s: GameState, cc: string, salary: number, years: number) =>
  ask<Severance>(s, { q: "severance", cc, salary, years });
export const severanceLines = (x: Severance) => x.parts.map(([l, v]) => `${say(l)}: ${fmt$(v)}`);
