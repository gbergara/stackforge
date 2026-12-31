// Equipment and office perks, on Dzygar (dzygar/game/src/equipment_page.rs, equipment.rs, crew.rs): how fast machines are as
// years pass, what screens and comfort do, second-hand prices and the standard kit. Here is what the screens ask.
import { tr } from "../i18n/core";
import { ask } from "./ask";
import { gearById, type GearCat } from "./data/gear";
import type { GameState } from "./types";

/** Someone's equipment: the computer's speed next to this year's standard one, what it and the screens make of a day's
 * work, all of it with the summer's heat, and points of comfort. */
export interface Desk {
  speed: number;
  pc: number;
  screen: number;
  output: number;
  comfort: number;
}
export interface EquipmentPage {
  people: Record<string, Desk>;
  /** computers by their speed, and screens: what one makes of a day's work, and what two do */
  items: Record<string, { speed: number; output: [number, number] }>;
  /** second-hand computers, cheapest first */
  used: { id: string; price: number; age: number }[];
  /** what everything in the store sells for */
  resale: Record<string, number>;
  /** what new people get */
  kit: Record<GearCat, string>;
  /** morale from what the office has, and what it costs a month */
  morale: number;
  monthly: number;
}
export const equipment = (s: GameState) => ask<EquipmentPage>(s, { q: "equipment" });
export const deskOf = (s: GameState, p: { id: string }) => equipment(s).people[p.id];
export const usedPCs = (s: GameState) => equipment(s).used.map(({ id, price, age }) => ({ g: gearById(id), price, age }));

export const LAYOUT_ORDER = { home: 0, cowork: 1, office: 2 } as const;
export const spareLabels = () => [tr("Equipment sale")];
