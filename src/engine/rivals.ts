// [M102] Rivals: every product category is a market shared with competitors (dzygar/game/src/rivals.rs, market.rs).
import type { CategoryId, Model } from "./data/categories";
import type { GameState } from "./types";

export interface Rival {
  id: string;
  name: string;
  cat: CategoryId;
  model: Model;
  since: number;
  users: number;
  rating: number;
  price: number;
  brand: number;
  gone?: number;
  fate?: string;
  hist?: [number, number][] /** [M112] owned by a megacorp (data/megacorps) */;
  parent?: string;
  /** [#26] who runs it and their strategy; the day of its last price war; the day it sued you */
  founder?: import("./founders").Founder;
  war?: number;
  sued?: number;
}
export const rivalsIn = (s: GameState, cat: CategoryId) => (s.rivals ?? []).filter((x) => x.cat === cat && x.gone == null);
