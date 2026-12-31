/** [M70] Venture funding, as the screens show it: the next round, its odds and the advice on it. The rules, with their
 *  sources, are in dzygar/game/src/funding.rs and on the Engine screen. */
import type { FeedMessage } from "../i18n/messages";
import { ask } from "./ask";
import { year } from "./core";
import { clamp } from "./models";
import type { GameState } from "./types";

/** What investors paid for a euro of yearly recurring revenue (Damodaran's revenue multiples; SaaS EV/Revenue indices). */
export const MULT: Record<number, number> = {
  1998: 8,
  1999: 15,
  2000: 20,
  2001: 3,
  2002: 2,
  2003: 3,
  2004: 4,
  2005: 5,
  2006: 5,
  2007: 6,
  2008: 4,
  2009: 3,
  2010: 4,
  2011: 5,
  2012: 4,
  2013: 5,
  2014: 7,
  2015: 8,
  2016: 6,
  2017: 7,
  2018: 8,
  2019: 9,
  2020: 12,
  2021: 18,
  2022: 7,
  2023: 6,
  2024: 6,
  2025: 6,
};
export const multiple = (s: GameState) => MULT[clamp(year(s), 1998, 2025)];

export interface Funding {
  /** how easy money is this year, 1 being 2018 */
  climate: number;
  /** what the strongest wave your live products ride adds to it */
  interest: number;
  mood: string;
  multiple: number;
  /** what investors would say the company is worth today */
  worth: number;
  /** null once the company is public */
  next: {
    k: string;
    l: string;
    /** what the round usually brings, and the recurring revenue a month it asks for */
    brings: number;
    asks: number;
    needs: { text: FeedMessage; ok: boolean }[];
    progress: { l: string; now: number; need: number; money: boolean }[];
    /** the chance a pitch ends in a term sheet today, what sets it and what would help */
    odds: { p: number; why: FeedMessage; hint: FeedMessage | null };
  } | null;
  /** [M120] from the CFO, or the CEO: null without either */
  advice: { raise: boolean; title: FeedMessage; text: FeedMessage } | null;
}
export const funding = (s: GameState) => ask<Funding>(s, { q: "funding" });
