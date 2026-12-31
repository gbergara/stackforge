// [#20] Data protection, as the screens show it. The rules, with their sources, are in dzygar/game/src/privacy.rs and on the
// Engine screen.
import { ask } from "./ask";
import type { GameState } from "./types";

export interface Privacy {
  /** the law that applies to the company today */
  law: "none" | "lopd" | "lopd2011" | "gdpr";
  /** what a breach would be fined today */
  fine: number;
  /** chance of a breach in a month, with 10,000 users or more */
  chance: number;
  /** share of a breach's cost that mature security saves */
  saves: number;
}
export const privacy = (s: GameState) => ask<Privacy>(s, { q: "privacy" });
