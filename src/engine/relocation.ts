// [M80] Moving people between offices, on Dzygar (dzygar/game/src/relocation.rs).
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { GameState } from "./types";

/** Where someone could move to: offices in another city with a desk for them (and the desks free), and those that are full. */
export const moves = (s: GameState, id: string) =>
  ask<{ home: string | null; to: [id: string, free: number][]; full: number }>(s, { q: "moves", id });
export interface MoveOffer {
  /** the pay that leaves them as they are against the market, and what their job pays there */
  fair: number;
  market: number;
  odds: number;
  cost: number;
  /** 1 when they go home, -1 when they leave it */
  tie: number;
  abroad: boolean;
  permit: FeedMessage | null;
}
export const moveOffer = (s: GameState, id: string, office: string, salary?: number) =>
  ask<MoveOffer>(s, { q: "moveOffer", id, office, salary });
/** Moving everyone at an office to another, before you do it. */
export const moveAll = (s: GameState, from: string, to: string) =>
  ask<{ desks: number; moves: number; founder: boolean; cost: number; raise: number; need: number; free: number } | null>(s, {
    q: "moveAll",
    from,
    to,
  });
