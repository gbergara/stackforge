import { tr } from "../i18n/core";
import { ownTitles } from "./people";
import type { GameState } from "./types";
/** [M131] A new game starts on the first Monday after Epiphany, 1996: the web is a year old in Spain (Infovía opened Dec 1995). */
export const START_YEAR = 1996;
/** What brings a saved game from one format to the next: the first goes from 1 to 2, and so on. Add to the end, with a
 * test that loads a save in the format before; never change or remove one. */
const CONVERSIONS: ((s: GameState) => void)[] = [
  // 2 [#405] an account's balance leaves out what isn't booked yet: before, it moved a little every day
  (s) => {
    const held = (all?: Record<string, number>) => Object.values(all ?? {}).reduce((a, v) => a + v, 0);
    if (s.stmtCarry) s.stmtAcc = { ...s.stmtAcc, other: (s.stmtAcc?.other ?? 0) + s.stmtCarry };
    delete s.stmtCarry;
    s.savings -= held(s.stmtAcc);
    for (const a of s.paccts ?? []) a.bal -= held(a.acc);
  },
];

/** The number of today's save format. Change what a save holds in a way older ones don't have, and it goes up by one. */
export const FORMAT = CONVERSIONS.length + 1;
/** A saved game, brought up to today's format. Refuses one it can't bring up: the caller keeps it as it is. */
export function upgrade(raw: unknown, conversions = CONVERSIONS): GameState {
  const s = raw as GameState;
  if (s?.v !== 2) throw new Error("Not a Stackforge v2 save");
  // [#400] games from v0.156 and v0.157 have no number yet: their last conversion left this mark
  const from = s.format ?? (s.mig?.cso ? 1 : 0);
  if (!from) throw new Error(tr("it's from before version 0.156, and this version can't open it"));
  for (const convert of conversions.slice(from - 1)) convert(s);
  s.format = Math.max(from, conversions.length + 1);
  ownTitles(s);
  return s;
}
export const serialize = (s: GameState) => JSON.stringify(s);
export const deserialize = (json: string) => upgrade(JSON.parse(json));
