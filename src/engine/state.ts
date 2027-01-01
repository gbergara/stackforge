import { tr } from "../i18n/core";
import { ownTitles } from "./people";
import type { GameState } from "./types";
/** [M131] A new game starts on the first Monday after Epiphany, 1996: the web is a year old in Spain (Infovía opened Dec 1995). */
export const START_YEAR = 1996;
/** The oldest format that still loads: games saved by v0.159.5 (2026-12-31) or later. */
const OLDEST = 2;
/** What brings a saved game from one format to the next: the first goes from `OLDEST` to the one after, and so on. Add to
 * the end, with a test that loads a save in the format before; never change or remove one that players may need. */
const CONVERSIONS: ((s: GameState) => void)[] = [];

/** The number of today's save format. Change what a save holds in a way older ones don't have, and it goes up by one. */
export const FORMAT = OLDEST + CONVERSIONS.length;
/** A saved game, brought up to today's format. Refuses one it can't bring up: the caller keeps it as it is. */
export function upgrade(raw: unknown, conversions = CONVERSIONS): GameState {
  const s = raw as GameState;
  if (s?.v !== 2) throw new Error("Not a Stackforge v2 save");
  const from = s.format ?? 1;
  if (from < OLDEST) throw new Error(tr("it's from before version 0.159.5, and this version can't open it"));
  for (const convert of conversions.slice(from - OLDEST)) convert(s);
  s.format = Math.max(from, OLDEST + conversions.length);
  ownTitles(s);
  return s;
}
export const serialize = (s: GameState) => JSON.stringify(s);
export const deserialize = (json: string) => upgrade(JSON.parse(json));
