// [#414] Launch night: what the screens ask about it. Dzygar plays it (dzygar/game/src/showtime.rs).
import { ask } from "./ask";
import type { FeedMessage } from "../i18n/messages";
import type { GameState, Product } from "./types";

export type Night = NonNullable<Product["night"]>;
export type Venue = Night["venue"];
export interface NightPlan {
  /** why it can't be held */
  why: FeedMessage | null;
  places: { k: Venue; seats: number; comes: number; cost: number; why: FeedMessage | null }[];
  /** finished features, the most wanted first */
  headlines: { name: string; votes: number }[];
  /** the chance that a live demo works, and that a restart saves one that didn't */
  odds: number;
  again: number;
  /** the market's price; none for a product paid by ads */
  usual: number | null;
  rival: string | null;
}
export const nightPlan = (s: GameState, p: Product) => ask<NightPlan | null>(s, { q: "night", id: p.id });
