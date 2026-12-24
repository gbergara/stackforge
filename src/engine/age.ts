// [#30] Your age: 17 when the game starts. Until 18 (the age of majority) some things need an adult:
//  - a lease, a property, a loan: a minor who isn't emancipated can't consent to a contract alone (Spain: Código Civil
//    arts. 315 and 1263);
//  - a car: the B driving licence starts at 18 (Spain: Reglamento General de Conductores, RD 818/2009, art. 4);
//  - a company's director: a minor who isn't emancipated can't be one (Spain: Ley de Sociedades de Capital art. 213;
//    the UK allows 16, Companies Act 2006 s.157; the game uses 18 elsewhere).
//  Freelance work is allowed from 16 with your parents' consent (Spain: Ley 20/2007 del Estatuto del Trabajo
//  Autónomo art. 9), so a sole-trader registration is open at 17.
import type { GameState } from "./types";
import { tr } from "../i18n/core";

export const START_AGE = 17;
export const ADULT = 18;
/** Your age in years today. */
export const ageOf = (s: GameState) => (s.age0 ?? START_AGE) + s.day / 365.25;
/** [Personal] Your birth date: day 0 minus your age then, in the same 365.25-day years as ageOf, so the two always agree. */
export const birthDate = (s: GameState) => new Date(new Date(s.start).getTime() - (s.age0 ?? START_AGE) * 365.25 * 864e5);
export const birthYear = (s: GameState) => birthDate(s).getFullYear();
export const isMinor = (s: GameState) => ageOf(s) < ADULT;
export type MinorAct = "lease" | "car" | "loan" | "director";
/** The reason an adult-only step is closed to you now, or "". */
export function minorBlock(s: GameState, k: MinorAct, cc?: string): string {
  const min = k === "director" && cc === "GB" ? 16 : ADULT;
  if (ageOf(s) >= min) return "";
  if (k === "lease") return tr("You're under 18: you can't sign a lease or buy a home on your own yet.");
  if (k === "car") return tr("You're under 18: you can't get a driving licence yet.");
  if (k === "loan") return tr("You're under 18: banks don't lend to minors.");
  return tr("You're under 18: you can't be a company's director yet. You can register as a sole trader with your parents' consent.");
}
